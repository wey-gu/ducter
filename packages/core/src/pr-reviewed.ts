// D1120, D1222: was this pull request reviewed? By record: another task than the one that wrote it says,
// in its own words, that it reviewed the commit the pull request has now. Whether that review passed is
// meaning, so a model reads it (ready-go.ts's readyJudge). One answer for the places that rest on
// it: an Auto's reviewed pull requests leaving draft (D1120) and a covered step (ask-door.ts).
// Finishing one (D1227, pr-finish.ts) can't be undone, so it asks more of the reviewer: `independentReview`.
import type { Bodies, HandoffBody, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { prIdentity } from "@ducter/protocol/src/owned.ts";
import { prNumbersIn } from "./decisions.ts";
import { handsOver, mayMean, mayNamePr, namesPr } from "./hands-over.ts";
import type { Kept } from "./kept.ts";
import { grown, inPieces, pauses, seqAt } from "./log-pieces.ts";

/** Someone put it on hold: theirs to lift, so the person is asked. */
export const HOLD = /(^|\/)hold$/i;

const sayReport = (b: Bodies["report"]) => [b.summary, ...b.questions.map((q) => q.text), ...(b.evidence ?? []).map((e) => `${e.label} ${e.ref}`), ...(b.ui ?? []).map((u) => JSON.stringify(u))].join("\n");
const say = (e: LogEvent) => (e.kind === "report" ? sayReport(e.body as Bodies["report"]) : (e.body as Bodies["checkpoint"]).text);
const taskOf = (e: LogEvent) => e.stream.slice("task:".length);

/** What a task said about pull request n, latest six. */
export function wordsOnPr(o: { log: LogStore; handoffs: () => HandoffBody[] }, taskId: string, n: string, now?: Bodies["report"]): string[] {
  const past = o.log.read({ stream: `task:${taskId}`, fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: ["report", "checkpoint"] }).map(say);
  // A task that was handed only this PR needn't name it each time.
  const only = o.handoffs().filter((h) => h.taskId === taskId).every((h) => h.item.ref.endsWith(`#${n}`));
  return [...past, ...(now ? [sayReport(now)] : [])].filter((x) => only || prNumbersIn(x).includes(n)).slice(-6);
}

export interface Reviewed {
  /** The task whose review it is. */
  by: string;
  reviews: string[];
}

/**
 * The latest review of `pr` at `head` by a task that didn't write it: a task that names the pull request
 * and that commit, and is neither the first to have spoken of the pull request nor the one whose branch
 * it is. Undefined: none by record. `now`: the report being sent, not in the Log yet.
 */
export function reviewOf(o: { log: LogStore; handoffs: () => HandoffBody[]; branchOf: (taskId: string) => string | undefined }, pr: string, head: string, branch: string | undefined, now?: Bodies["report"]): Reviewed | undefined {
  const m = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(pr);
  if (!m || !/^[0-9a-f]{40}$/.test(head)) return undefined;
  const n = m[3]!;
  const spoke = o.log.read({ kinds: ["report", "checkpoint"], text: n, limit: 5000 }).filter((e) => prNumbersIn(say(e)).includes(n));
  const first = spoke[0] ? taskOf(spoke[0]) : undefined;
  const named = [...new Set([...spoke.filter((e) => say(e).toLowerCase().includes(head.slice(0, 7))).map(taskOf), ...(now && sayReport(now).toLowerCase().includes(head.slice(0, 7)) ? [now.taskId] : [])])];
  const by = named.filter((id) => id !== first && !(branch && o.branchOf(id) === branch)).at(-1);
  if (!by) return undefined;
  const reviews = wordsOnPr(o, by, n, now?.taskId === by ? now : undefined);
  return reviews.length ? { by, reviews } : undefined;
}

export interface ReviewDeps {
  log: LogStore;
  handoffs: () => HandoffBody[];
  branchOf: (taskId: string) => string | undefined;
  /** The repository a task's own bare numbers are about; undefined: not known. */
  repoOf?: (taskId: string) => string | undefined;
  /** The tasks that haven't ended: words said to one may have given it the pull request too. */
  going?: () => string[];
  titleOf?: (taskId: string) => string | undefined;
  /** The repositories Ducter knows, "owner/name" in small letters. */
  repos?: () => ReadonlySet<string>;
  /** Where one task's own words are kept between two looks (D1318). */
  kept?: Kept;
}

/** One line of a task's own, a report or a note of where it stands. `old`: from before the present commit was written. */
export interface Said { at: string; text: string; old?: true }
/** Another task than the reviewer with a part in it, and every word of it since it took that up. */
export interface TaskWords {
  taskId: string;
  title: string;
  part: "wrote it, or looks after it" | "was given it" | "spoke of it";
  words: Said[];
  /** The repository it works in, when that is another one. */
  worksIn?: string;
  /** It hasn't ended. */
  live: boolean;
  /** When it was last given it. */
  askedAt?: string;
  /** It was given it, and hasn't said a word since: still at work, or it ended without one. `asked`: what it was given. */
  quiet?: "going" | "ended";
  asked?: string;
}
export interface Independent {
  /** The task whose review it is, how it was given the pull request, and all it said since. */
  by: string;
  handed: string;
  reviews: Said[];
  others: TaskWords[];
  /** That its reviewer made none of it isn't shown: the tasks whose copies could still say. */
  unproven?: string[];
}

// D1318: what is asked at each look of each open pull request is known once and grown by what is new. Read anew each time it was half of
// all that a busy home did, with nothing new in it.
/** Who made which commit, who opened which pull request, and the heads each was seen at: of every pull request, as each asks for its own. */
interface Makers {
  heads: Map<string, Set<string>>;
  made: Map<string, Set<string>>;
  /** By the repository's own name ("": not known), each task's last. */
  last: Map<string, Map<string, { at: string; seq: number }>>;
  opened: Map<string, Set<string>>;
}
const into = <K, V>(m: Map<K, Set<V>>, k: K, v: V) => void (m.get(k) ?? m.set(k, new Set()).get(k)!).add(v);
function maker(m: Makers, e: LogEvent): void {
  if (e.kind === "owned_news") {
    const b = e.body as Bodies["owned_news"];
    if (b.seen.head) into(m.heads, b.pr.toLowerCase(), b.seen.head);
  } else if (e.kind === "commits_made") {
    const b = e.body as Bodies["commits_made"];
    const name = b.repo ? b.repo.split("/").pop()!.toLowerCase() : "";
    if (b.commits.length) (m.last.get(name) ?? m.last.set(name, new Map()).get(name)!).set(taskOf(e), { at: e.ts, seq: e.seq });
    for (const c of b.commits) into(m.made, c, taskOf(e));
  } else {
    const b = e.body as Bodies["job_status"];
    const ref = b.act === "open_pr" && b.taskId ? /\/([^/]+\/[^/]+\/pull\/\d+)$/.exec((b.ref ?? "").toLowerCase()) : null;
    if (ref) into(m.opened, ref[1]!, b.taskId!);
  }
}
/** What was said that may mean one pull request, by the names it goes by now. */
interface Spoken {
  /** Never the words themselves: two hundred pull requests' worth would stay. `head`: it says the present commit; `names`: it may name this one. */
  spoke: { id: string; at: string; seq: number; head: boolean; names: boolean }[];
  given: string[];
  owns: Set<string>;
}
/** One task's own, by its own stream. */
interface OfTask {
  opens(id: string): { at: string; seq: number; b: Bodies["task_open"] }[];
  said(id: string): { at: string; text: string }[];
  told(id: string): { at: string; seq: number; text: string }[];
}
interface Known { makers: (pause?: () => Promise<void>) => Promise<Makers>; spoken: Map<string, { key: string; of: (pause?: () => Promise<void>) => Promise<Spoken> }>; of: OfTask }
const SPOKEN_MOST = 200;
const known = new WeakMap<LogStore, Known>();
const makersOf = (log: LogStore) => grown(log, { kinds: ["commits_made", "job_status", "owned_news"] }, (): Makers => ({ heads: new Map(), made: new Map(), last: new Map(), opened: new Map() }), maker);
function knownOf(o: ReviewDeps): Known {
  const { log } = o;
  let k = known.get(log);
  if (k) return k;
  const read = (id: string, kinds: LogEvent["kind"][], text?: string) => log.read({ stream: `task:${id}`, kinds, ...(text ? { text, limit: Number.MAX_SAFE_INTEGER } : { fromSeq: 0, limit: Number.MAX_SAFE_INTEGER }) });
  const keep = <V>(name: string, make: (id: string) => V) => (o.kept ? o.kept.view(name, make) : make);
  k = {
    makers: makersOf(log),
    spoken: new Map(),
    of: {
      opens: keep("a review: how a task was opened", (id) => read(id, ["task_open"]).map((e) => ({ at: e.ts, seq: e.seq, b: e.body as Bodies["task_open"] }))),
      said: keep("a review: what a task said", (id) => read(id, ["report", "checkpoint"]).map((e) => ({ at: e.ts, text: say(e) }))),
      told: keep("a review: what a task was told", (id) =>
        read(id, ["task_event"], '"role":"user"').flatMap((e) => {
          const b = e.body as Bodies["task_event"];
          return (b.from === "user" || b.conversation || b.once) && !(b.raw as { answer?: boolean } | undefined)?.answer ? [{ at: e.ts, seq: e.seq, text: b.text ?? "" }] : [];
        }),
      ),
    },
  };
  known.set(log, k);
  return k;
}

/** Memory is low: read again when it is asked for (D524). What a task said is the kept views' own, within their bound. */
export function forgetReviews(log: LogStore): void {
  const k = known.get(log);
  if (k) k.spoken.clear(), (k.makers = makersOf(log));
}

/** The pull request as GitHub has it: what it may be called by, its commits and those its earlier heads held, when it was opened and its head was written. */
export interface AskedOf { earlier?: readonly string[]; pr: string; head: string; branch: string; title?: string; commits?: readonly string[]; created?: string; written?: string }
/**
 * The latest review of `pr` at `head` by another task than those behind it, by record. It was given this very pull request
 * (a hand-off, or the brief it was opened with, naming it with its repository) and hadn't spoken of it before; it doesn't look
 * after it, didn't open it, has work on its record, and neither goes on from a task behind it nor was gone on from by one.
 * That it is independent is proven or not said: every commit has a known maker (`commits_made`: git's own word, noted where each
 * task works), those of its earlier heads too (a rebase writes a reviewer's commit anew, by the writer's hand), the reviewer and the
 * tasks opened from it made none of them, nor any other in that repository, or a fork of it, since it was given it, and each of its
 * turns since was looked at as it ended. Whether that was a review, and whether it passed, are words. Every word goes along, the
 * reviewer's and that of every other task with a part in it, since each took it up; code picks the tasks, never the words.
 * It reads the Log in pieces, so everything else goes on meanwhile, and each piece once.
 */
export async function independentReview(o: ReviewDeps, a: AskedOf, now?: Bodies["report"]): Promise<Independent | undefined> {
  const { pr, head, branch, written } = a;
  const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(pr);
  if (!m || !/^[0-9a-f]{40}$/.test(head) || !branch) return undefined;
  const [, repo, n] = m as unknown as [string, string, string];
  const { log } = o;
  const ALL = Number.MAX_SAFE_INTEGER;
  const pause = pauses();
  const memo = <T>(f: (id: string) => T) => ((had) => (id: string): T => (had.has(id) ? had.get(id)! : (had.set(id, f(id)), had.get(id)!)))(new Map<string, T>());
  const its = knownOf(o);
  const { opens } = its.of;
  const title = (id: string) => o.titleOf?.(id) ?? opens(id)[0]?.b.title ?? id;
  const commits = a.commits ?? [head];
  const others = o.repos?.();
  const means = mayMean({ ...a, commits, ...(others ? { others } : {}) });
  const has = (text: string) => text.toLowerCase().includes(head.slice(0, 7));

  // Everything any task said since it was opened that may be about it, and what makes a task one behind it.
  const hands = o.handoffs().filter((h) => handsOver(h, repo, n) || means([h.said, ...(h.adds ?? []).map((x) => x.text)].join("\n")));
  const m0 = await its.makers(pause);
  const key = JSON.stringify([head, branch, a.title, commits, a.created, [...(others ?? [])]]);
  let here = its.spoken.get(pr);
  if (here?.key !== key) {
    // Nobody can have spoken of it before it was there (GitHub's clock may be a little ahead).
    const from = a.created ? seqAt(log, new Date(Date.parse(a.created) - 300_000).toISOString()) : 0;
    here = {
      key,
      of: grown(log, { kinds: ["report", "checkpoint", "task_open"], from }, (): Spoken => ({ spoke: [], given: [], owns: new Set() }), (to, e) => {
        const id = taskOf(e);
        if (e.kind === "task_open") {
          if (((b) => means(`${b.title}\n${b.brief}`))(e.body as Bodies["task_open"])) to.given.push(id);
          return;
        }
        if ((e.body as Bodies["checkpoint"]).owns?.some((x) => prIdentity(x)?.toLowerCase() === pr.toLowerCase())) to.owns.add(id);
        const text = say(e);
        if (means(text)) to.spoke.push({ id, at: e.ts, seq: e.seq, head: has(text), names: mayNamePr(text, repo, n) });
      }),
    };
  }
  its.spoken.delete(pr), its.spoken.set(pr, here);
  if (its.spoken.size > SPOKEN_MOST) its.spoken.delete(its.spoken.keys().next().value!);
  const s0 = await here.of(pause);
  const spoke = [...s0.spoke];
  const opened = [...s0.given];
  const { made } = m0;
  const every = new Set([...commits, ...(a.earlier ?? []), ...(m0.heads.get(pr.toLowerCase()) ?? [])]);
  /** When each task last made a commit in this repository, a fork of it, or one that isn't known. */
  const makers = new Map<string, string>();
  const [here1, there] = [m0.last.get(repo.split("/")[1]!.toLowerCase()), m0.last.get("")];
  for (const id of new Set([...(here1?.keys() ?? []), ...(there?.keys() ?? [])])) makers.set(id, [here1?.get(id), there?.get(id)].filter((x) => !!x).sort((x, y) => y!.seq - x!.seq)[0]!.at);
  const behind = new Set<string>([...commits.flatMap((c) => [...(made.get(c) ?? [])]), ...(m0.opened.get(`${repo.toLowerCase()}/pull/${n}`) ?? []), ...s0.owns]);
  if (now && means(sayReport(now))) spoke.push({ id: now.taskId, at: "now", seq: ALL, head: has(sayReport(now)), names: mayNamePr(sayReport(now), repo, n) });
  for (const id of [...spoke.map((x) => x.id), ...hands.flatMap((h) => [h.taskId, h.from.task])]) if (id && o.branchOf(id) === branch) behind.add(id);
  const wrote = (id: string) => behind.has(id) || o.branchOf(id) === branch;

  /** Each time it may have been given this pull request, whatever for, oldest first: its brief, a hand-off, words said to it. */
  const asked = memo((id): { at: string; text: string; seq?: number; to?: true }[] => [
    ...opens(id).slice(0, 1).map(({ at, seq, b }) => ({ at, seq, text: `${b.title}\n${b.brief}`, ...(namesPr(b.brief, repo, n) ? { to: true as const } : {}) })).filter((x) => means(x.text)),
    ...hands.filter((h) => h.taskId === id && !["returned", "declined", "withdrawn", "unclaimed"].includes(h.state)).map((h) => ({ at: h.givenAt, text: [h.said, h.ask, ...(h.adds ?? []).map((x) => x.text)].filter(Boolean).join("\n"), ...(h.from.task && h.from.task !== id && !h.outside?.length && handsOver(h, repo, n) ? { to: true as const } : {}) })),
    ...its.of.told(id).filter((x) => means(x.text)),
  ].sort((x, y) => x.at.localeCompare(y.at)));
  /** The tasks it goes on from, near and far, and the session it was taken over from. */
  const line = memo((id) => {
    const seen = new Set([id]);
    for (const x of seen) for (const { b } of opens(x)) for (const y of [b.from, b.replaces, b.outside && `session:${b.outside.sessionId}`]) if (y) seen.add(y);
    return seen;
  });
  const kin = (id: string) => [...behind].some((w) => [...line(id)].some((x) => line(w).has(x) && (x === w || x === id || x.startsWith("session:"))));
  const ended = (id: string) => ((e) => ({ at: e?.ts ?? "", is: (e?.body as Bodies["task_state"] | undefined)?.attention ?? "working" }))(log.read({ stream: `task:${id}`, kinds: ["task_state"], limit: 1 })[0]);
  /** Every word of it since it took this up, a hand-off's outcome in its taker's words too; of one with no part in it, those that may mean it. */
  const words = memo((id): Said[] => {
    const first = [asked(id)[0]?.at, spoke.find((x) => x.id === id)?.at].filter((x): x is string => !!x).sort()[0] ?? opens(id)[0]?.at ?? "";
    const all = [
      ...its.of.said(id),
      ...hands.filter((h) => h.taskId === id).flatMap((h) => ((t) => (t ? [{ at: h.at, text: t }] : []))(h.state === "done" ? h.outcome : h.state === "returned" || h.state === "declined" ? h.why : undefined)),
    ].filter((x) => x.at >= first && x.text.trim() && (asked(id).length || wrote(id) || means(x.text))).sort((x, y) => x.at.localeCompare(y.at));
    // Before or after the head: by GitHub's time; one that names the commit, and all after it, came after.
    const from = all.findIndex((x) => has(x.text));
    return [...all.map((x, i) => ({ ...x, ...((from < 0 || i < from) && written && x.at < written ? { old: true as const } : {}) })), ...(now?.taskId === id ? [{ at: "now", text: sayReport(now) }] : [])];
  });
  /** Shown to have made none of it. `given`: when it was given it. */
  const independent = async (by: string, given: string): Promise<boolean> => {
    const from1 = (id: string) => line(id).has(by);
    if (![...every].every((c) => made.has(c) && ![...made.get(c)!].some(from1))) return false;
    for (const [id, at] of makers) if (at >= given && (await pause(), from1(id))) return false;
    const notes = log.read({ stream: `task:${by}`, kinds: ["commits_made"], fromSeq: 0, limit: ALL }).filter((e) => e.ts >= given);
    const turns: LogEvent[] = [];
    const from = log.read({ stream: `task:${by}`, fromSeq: 0, limit: 1 })[0]?.seq ?? 0;
    for await (const e of inPieces(log, { stream: `task:${by}`, kinds: ["task_event"], text: '"turnEnd":true', from }, pause)) if (e.ts >= given) turns.push(e);
    // Looked at as each of its turns ended, and once more after what it said of this commit.
    const said = spoke.findLast((x) => x.id === by && x.head && x.seq < ALL)?.seq ?? 0;
    const looks = notes.map((e) => ({ at: Date.parse(e.ts), from: (e.body as Bodies["commits_made"]).from ?? e.seq }));
    return looks.some((l) => l.from > said) && turns.every((t, i) => looks.some((l) => l.from >= t.seq && (l.at - Date.parse(t.ts) < 60_000 || l.from < (turns[i + 1]?.seq ?? ALL))));
  };

  let unsure: Independent | undefined;
  for (const by of [...new Set(spoke.filter((x) => x.head).map((x) => x.id))].reverse()) {
    const h = asked(by).find((x) => x.to);
    const before = (x: (typeof spoke)[number]) => x.id === by && (h!.seq === undefined ? x.at < h!.at : x.seq < h!.seq) && x.names;
    if (!h || wrote(by) || kin(by) || !log.read({ stream: `task:${by}`, kinds: ["task_event"], text: '"tool"', limit: 1 }).length || spoke.some(before)) continue;
    const ids = new Set([...spoke.map((x) => x.id), ...behind, ...opened, ...hands.flatMap((x) => [x.taskId, x.from.task]), ...(o.going?.() ?? [])].filter((x): x is string => !!x));
    const others: TaskWords[] = [];
    for (const id of ids) {
      await pause();
      const last = asked(id).at(-1);
      if (!last && !wrote(id) && !spoke.some((x) => x.id === id)) continue; // no part in it
      const s = ended(id);
      const over = ["done", "done_claimed", "failed"].includes(s.is);
      const off = s.is === "dropped" || s.is === "superseded"; // taken off it: nobody waits for that
      const quiet = last && !wrote(id) && !off && !words(id).some((x) => x.at === "now" || x.at >= last.at) && !(over && h.at > s.at) ? (over ? "ended" : "going") : undefined;
      if (id === by ? !quiet : !quiet && !words(id).length) continue;
      const where = o.repoOf?.(id);
      others.push({ taskId: id, title: title(id), part: wrote(id) ? "wrote it, or looks after it" : last ? "was given it" : "spoke of it", words: words(id), live: !over && !off, ...(where && where.toLowerCase() !== repo.toLowerCase() ? { worksIn: where } : {}), ...(last ? { askedAt: last.at } : {}), ...(quiet ? { quiet, asked: last!.text } : {}) });
    }
    // Given to one of the person's helpers, and no task of it has taken it yet.
    for (const x of hands)
      if (!x.taskId && (x.state === "given" || (x.state === "unclaimed" && h.at <= x.at)))
        others.push({ taskId: x.handoffId, title: x.to?.name ?? "", part: "was given it", words: [], live: x.state === "given", askedAt: x.givenAt, quiet: x.state === "given" ? "going" : "ended", asked: [x.said, x.ask].filter(Boolean).join("\n") });
    const it: Independent = { by, handed: h.text, reviews: words(by), others };
    if (await independent(by, h.at)) return it;
    unsure ??= { ...it, unproven: [...new Set([...others.filter((t) => t.part !== "spoke of it").map((t) => t.taskId), by])] };
  }
  return unsure;
}
