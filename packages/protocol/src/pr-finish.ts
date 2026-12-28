// D1222: finishing a reviewed pull request on a permission the person kept: GitHub's facts about it, and
// whether they allow it. Pure rules over present facts; the reading is one query, and the step itself is a
// merge at a pinned commit (pr-merge.ts) or the repository's own approving command.
//
// What it never does: pass by a review, a check or a rule, touch a draft, a fork's or another person's
// pull request, or guess how a repository merges.
import type { GhRun } from "./git-login.ts";
import { ghRunEnv, realGhRun } from "./git-login.ts";

export type { PrFinishedBody } from "./ask-read.ts";

export interface FinishFacts {
  pr: string;
  title: string;
  url: string;
  state: string;
  draft: boolean;
  head: string;
  branch: string;
  base: string;
  /** Who opened it, and who Ducter acts as. */
  author: string;
  me: string;
  /** From another repository than the one it goes into. */
  fork: boolean;
  permission: string;
  labels: string[];
  review?: string;
  /** Anyone whose latest review asks for changes. */
  wantsChanges: string[];
  /** Named people or teams still asked to review. */
  awaiting: string[];
  openThreads: number;
  mergeable: string;
  /** GitHub's mergeStateStatus. */
  status: string;
  checks: { name: string; state: "ok" | "bad" | "pending"; by?: string; says?: string }[];
  /** More checks or threads than were read. */
  more: boolean;
  /** Its latest comments, oldest first. */
  comments: { id: string; by: string; at: string; text: string }[];
}

/** How this repository's pull requests get merged, from what it did with the last ones. */
export type MergeWay = { how: "hand" } | { how: "bot"; bot: string };

const QUERY = `query($o:String!,$n:String!,$p:Int!){viewer{login} repository(owner:$o,name:$n){viewerPermission pullRequest(number:$p){title url state isDraft headRefOid headRefName baseRefName isCrossRepository mergeable mergeStateStatus reviewDecision author{login} labels(first:50){nodes{name}} latestOpinionatedReviews(first:50){nodes{state author{login}}} reviewRequests(first:20){nodes{requestedReviewer{__typename ... on User{login} ... on Bot{login} ... on Mannequin{login} ... on Team{slug}}}} reviewThreads(first:100){totalCount nodes{isResolved}} comments(last:20){nodes{id author{login} createdAt body}} commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){totalCount nodes{__typename ... on CheckRun{name status conclusion startedAt checkSuite{workflowRun{workflow{name}}}} ... on StatusContext{context state description creator{login}}}}}}}}}}}`;
const WAY = `query($o:String!,$n:String!){repository(owner:$o,name:$n){mergeQueue{id} pullRequests(last:15,states:MERGED,orderBy:{field:UPDATED_AT,direction:ASC}){nodes{mergedBy{login __typename} comments(last:50){nodes{body}} timelineItems(last:50,itemTypes:LABELED_EVENT){nodes{... on LabeledEvent{label{name} actor{login}}}}}}}}`;
const REF = /^([\w.-]+)\/([\w.-]+)#(\d+)$/;

/** The command that approves where a bot merges (Prow's own word, the same in every repository that has one). */
export const APPROVE = "/lgtm";
const approves = (text: string) => text.split("\n").some((l) => l.trim().toLowerCase() === APPROVE);

const gh = (run: GhRun | undefined) => (args: string[]) => (run ?? realGhRun)(args, { env: ghRunEnv(undefined, true), timeoutMs: 60_000 });

/** The pull request as GitHub has it now; undefined when any of it can't be read. */
export async function finishFacts(pr: string, run?: GhRun): Promise<FinishFacts | undefined> {
  const m = REF.exec(pr);
  if (!m) return undefined;
  const r = await gh(run)(["api", "graphql", "-f", `query=${QUERY}`, "-f", `o=${m[1]}`, "-f", `n=${m[2]}`, "-F", `p=${m[3]}`]);
  if (r.code !== 0) return undefined;
  try {
    const d = JSON.parse(r.out).data;
    const p = d.repository.pullRequest;
    const ctx = p.commits.nodes[0].commit.statusCheckRollup?.contexts ?? { totalCount: 0, nodes: [] };
    const last = new Map<string, FinishFacts["checks"][number] & { at: string }>();
    for (const c of ctx.nodes) {
      const run_ = c.__typename === "CheckRun";
      const name: string = run_ ? c.name : c.context;
      const key = run_ ? `r:${c.checkSuite?.workflowRun?.workflow?.name ?? ""}/${name}` : `s:${name}`;
      const at = c.startedAt ?? "";
      if ((last.get(key)?.at ?? "") > at) continue;
      const state = run_
        ? c.status !== "COMPLETED" ? "pending" : ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(c.conclusion) ? "ok" : "bad"
        : c.state === "SUCCESS" ? "ok" : c.state === "PENDING" || c.state === "EXPECTED" ? "pending" : "bad";
      last.set(key, { name, state, at, ...(c.creator?.login ? { by: c.creator.login } : {}), ...(c.description ? { says: c.description } : {}) });
    }
    return {
      pr, title: String(p.title), url: String(p.url), state: p.state, draft: p.isDraft !== false, head: p.headRefOid, branch: p.headRefName, base: p.baseRefName,
      author: p.author?.login ?? "", me: d.viewer.login, fork: p.isCrossRepository !== false, permission: d.repository.viewerPermission ?? "",
      labels: p.labels.nodes.map((l: { name: string }) => l.name),
      ...(p.reviewDecision ? { review: p.reviewDecision } : {}),
      wantsChanges: p.latestOpinionatedReviews.nodes.filter((x: { state: string }) => x.state === "CHANGES_REQUESTED").map((x: { author?: { login?: string } }) => x.author?.login ?? "?"),
      awaiting: p.reviewRequests.nodes.map((x: { requestedReviewer?: { login?: string; slug?: string } }) => x.requestedReviewer?.login ?? x.requestedReviewer?.slug ?? "?"),
      openThreads: p.reviewThreads.nodes.filter((t: { isResolved: boolean }) => !t.isResolved).length,
      mergeable: p.mergeable,
      status: p.mergeStateStatus,
      checks: [...last.values()].map(({ at: _, ...c }) => c),
      more: ctx.totalCount > ctx.nodes.length || p.reviewThreads.totalCount > p.reviewThreads.nodes.length,
      comments: p.comments.nodes.map((c: { id: string; author?: { login?: string }; createdAt: string; body: string }) => ({ id: c.id, by: c.author?.login ?? "?", at: c.createdAt, text: c.body })),
    };
  } catch {
    return undefined;
  }
}

/** Read from the repository's last merges; undefined when they don't tell one way plainly. */
export async function mergeWay(repo: string, run?: GhRun): Promise<MergeWay | undefined> {
  const [o, n] = repo.split("/");
  const r = await gh(run)(["api", "graphql", "-f", `query=${WAY}`, "-f", `o=${o}`, "-f", `n=${n}`]);
  if (r.code !== 0) return undefined;
  try {
    const d = JSON.parse(r.out).data.repository;
    return wayOf(d.pullRequests.nodes, !!d.mergeQueue);
  } catch {
    return undefined;
  }
}

interface MergedPr { mergedBy?: { login: string; __typename: string } | null; comments: { nodes: { body: string }[] }; timelineItems: { nodes: { label?: { name: string }; actor?: { login: string } }[] } }
/** A bot merges when one bot merged at least four in five of the last ones and answered the approving command with
 *  its own label on two or more of them. By hand when people merged every one. Anything between tells nothing. */
export function wayOf(prs: readonly MergedPr[], queue = false): MergeWay | undefined {
  if (prs.length < 3) return undefined;
  const bots = prs.filter((p) => p.mergedBy?.__typename === "Bot").map((p) => p.mergedBy!.login);
  if (!bots.length) return prs.every((p) => p.mergedBy?.__typename === "User") ? { how: "hand" } : undefined;
  const bot = [...new Set(bots)].sort((a, b) => bots.filter((x) => x === b).length - bots.filter((x) => x === a).length)[0]!;
  if (queue || bots.filter((x) => x === bot).length < prs.length * 0.8) return undefined;
  const answered = prs.filter((p) => p.comments.nodes.some((c) => approves(c.body)) && p.timelineItems.nodes.some((l) => l.actor?.login === bot && /^(lgtm|approved)$/i.test(l.label?.name ?? "")));
  return answered.length >= 2 ? { how: "bot", bot } : undefined;
}

/** The merging bot's own line that waits for nothing but the approval ("Not mergeable. Needs approved label."):
 *  its status stays pending until the command is given, so it is no check still running. */
const onlyApproval = (c: FinishFacts["checks"][number], way: MergeWay) =>
  way.how === "bot" && c.state === "pending" && c.by === way.bot && /^Not mergeable\. Needs (?:(?:approved|lgtm)(?:, | and )?)+ labels?\.?$/.test(c.says ?? "");

/** Why it isn't finished: `wait` may pass by itself; `ask` is the person's. Undefined: every fact allows it. */
export type FinishNo = { do: "wait" | "ask"; why: "unread" | "over" | "draft" | "author" | "fork" | "access" | "hold" | "changes" | "awaiting" | "threads" | "failing" | "checks" | "conflict" | "review_required" | "way" | "nothing_checked" | "behind" | "blocked" };

export function finishNo(f: FinishFacts, way: MergeWay | undefined, isHold: (label: string) => boolean): FinishNo | undefined {
  const ask = (why: FinishNo["why"]): FinishNo => ({ do: "ask", why });
  const wait = (why: FinishNo["why"]): FinishNo => ({ do: "wait", why });
  if (f.state !== "OPEN") return ask("over");
  if (f.draft) return ask("draft");
  if (!f.author || f.author !== f.me) return ask("author");
  if (f.fork) return ask("fork");
  if (!["WRITE", "MAINTAIN", "ADMIN"].includes(f.permission)) return ask("access");
  if (f.labels.some(isHold)) return ask("hold");
  if (f.wantsChanges.length || f.review === "CHANGES_REQUESTED") return ask("changes");
  if (f.awaiting.length) return ask("awaiting");
  if (f.openThreads) return ask("threads");
  if (f.review === "REVIEW_REQUIRED") return ask("review_required");
  if (f.more) return ask("unread");
  if (!way) return ask("way");
  if (f.mergeable === "CONFLICTING") return ask("conflict");
  if (f.checks.some((c) => c.state === "bad")) return ask("failing");
  if (f.checks.some((c) => c.state === "pending" && !onlyApproval(c, way))) return wait("checks");
  // A pull request nothing ran on yet is not one whose checks are green.
  if (!f.checks.some((c) => c.state === "ok")) return wait("nothing_checked");
  if (f.mergeable !== "MERGEABLE") return wait("checks");
  // Merged by hand, GitHub's own word on it stands: behind its base it would need a commit nobody reviewed.
  // Where a bot merges, it is blocked exactly until the command is given.
  if (way.how === "hand" && f.status === "BEHIND") return ask("behind");
  if (way.how === "hand" && !["CLEAN", "HAS_HOOKS", "UNSTABLE"].includes(f.status)) return ask("blocked");
  return undefined;
}

/** The approving command, once, read back from GitHub. */
export async function approvePr(pr: string, run?: GhRun): Promise<string | undefined> {
  const m = REF.exec(pr);
  if (!m) return undefined;
  const r = await gh(run)(["api", `repos/${m[1]}/${m[2]}/issues/${m[3]}/comments`, "-f", `body=${APPROVE}`, "--jq", ".html_url"]);
  const url = r.out.trim();
  return r.code === 0 && /^https:\/\/\S+#issuecomment-\d+$/.test(url) ? url : undefined;
}
/** Given already on this pull request, since that time. */
export const approvedSince = (f: FinishFacts, since: string): boolean => f.comments.some((c) => c.by === f.me && c.at > since && approves(c.text));
