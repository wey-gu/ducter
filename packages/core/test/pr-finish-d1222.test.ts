// D1222: finishing a reviewed pull request on a permission the person kept. One test per condition: each
// lets the pull request through without its check. GitHub is a fake `gh` that answers the real queries.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { APPROVE, approvePr, finishFacts, mergeWay, wayOf } from "@ducter/protocol/src/pr-finish.ts";
import type { GhRun } from "@ducter/protocol/src/git-login.ts";
import { openLog } from "../src/log.ts";
import { createPrFinish, type FinishPacket, type FinishRead } from "../src/pr-finish.ts";
import { openStanding } from "../src/standing.ts";
import { tempDir } from "./helpers.ts";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});
const HEAD = "6e40aaca4c0000000000000000000000000000aa";
const NEXT = "7f51bbdb5d0000000000000000000000000000bb";
const PR = "acme/board#41";
type Pull = Record<string, unknown>;
const ok = (name: string) => ({ __typename: "CheckRun", name, status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-05-04T10:00:00Z", checkSuite: { workflowRun: { workflow: { name: "ci" } } } });
const checks = (...nodes: unknown[]) => ({ commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { totalCount: nodes.length, nodes } } } }] } });
const PULL: Pull = {
  title: "Fix the export", url: "https://github.com/acme/board/pull/41", state: "OPEN", isDraft: false, headRefOid: HEAD, headRefName: "fix/a", baseRefName: "main", isCrossRepository: false,
  mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: null, author: { login: "me" }, labels: { nodes: [] }, latestOpinionatedReviews: { nodes: [] }, reviewRequests: { nodes: [] },
  reviewThreads: { totalCount: 0, nodes: [] }, comments: { nodes: [] }, ...checks(ok("test")),
};
const BY_HAND = Array.from({ length: 5 }, () => ({ mergedBy: { login: "me", __typename: "User" }, comments: { nodes: [] }, timelineItems: { nodes: [] } }));
const BY_BOT = Array.from({ length: 5 }, () => ({ mergedBy: { login: "tidy-bot", __typename: "Bot" }, comments: { nodes: [{ body: APPROVE }] }, timelineItems: { nodes: [{ label: { name: "approved" }, actor: { login: "tidy-bot" } }] } }));
const GO = ["acme"];

function boot(over: { pull?: Pull; later?: Pull; after?: Pull; permission?: string; merged?: unknown[]; orgs?: string[]; judge?: Partial<FinishRead> | "fails"; rules?: string | undefined; own?: string[]; from?: string[]; reviewed?: [string, string][] } = {}) {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "d.db"), persona: "default" });
  const standing = openStanding({ dataDir: t.dir });
  if (over.orgs?.length !== 0) standing.hear("s1", { kind: "grant", action: "pr_finish", orgs: over.orgs ?? GO, quote: "acme 里我自己的 PR，复审通过就合并" }, "2026-05-04T01:00:00Z");
  const wrote: string[] = [];
  let looks = 0;
  const run: GhRun = async (args) => {
    const line = args.join(" ");
    const out = (x: unknown) => ({ code: 0, out: typeof x === "string" ? x : JSON.stringify(x), err: "" });
    if (line.includes("states:MERGED")) return out({ data: { repository: { mergeQueue: null, pullRequests: { nodes: over.merged ?? BY_HAND } } } });
    if (line.includes("isCrossRepository")) {
      const last = looks++ === 0 ? over.pull : wrote.length ? { ...over.pull, ...over.later, ...over.after } : { ...over.pull, ...over.later };
      return out({ data: { viewer: { login: "me" }, repository: { viewerPermission: over.permission ?? "WRITE", pullRequest: { ...PULL, ...last } } } });
    }
    if (line.includes("/comments")) return wrote.push(line), out("https://github.com/acme/board/pull/41#issuecomment-9");
    return { code: 1, out: "", err: "unexpected" };
  };
  const packets: FinishPacket[] = [];
  const f = createPrFinish({
    log,
    handoffs: () => [],
    branchOf: (id) => (id === "t1" ? "fix/a" : undefined),
    from: () => over.from ?? [],
    goFor: (pr) => standing.allows("pr_finish", pr),
    facts: (pr) => finishFacts(pr, run),
    way: (repo) => mergeWay(repo, run),
    rules: async () => ("rules" in over ? over.rules : "No rules."),
    own: () => (over.own ?? []).map((text) => ({ at: "2026-05-04T09:00:00Z", text })),
    judge: () => async (p) => {
      packets.push(p);
      if (over.judge === "fails") throw new Error("no answer");
      return { passed: true, held: false, asks: false, named: false, ...over.judge };
    },
    approve: (pr) => approvePr(pr, run),
    merge: async (a) => (wrote.push(`merge ${a.pr} ${a.head} into ${a.base}`), { ok: true, ref: "abc1234" } as never),
    open: () => [{ pr: PR, head: HEAD }],
  });
  cleanups.push(t.cleanup, () => log.close(), () => f.stop());
  for (const [id, summary] of over.reviewed ?? [["t1", "Opened #41 at 6e40aac."], ["rev", "Reviewed #41 at 6e40aac: passes, nothing left."]])
    log.append({ stream: `task:${id}`, origin: "task", kind: "report", body: { taskId: id, state: "progress", summary, evidence: [], questions: [] } });
  return { f, log, standing, wrote, packets, done: () => log.read({ stream: "asks", kinds: ["pr_finished"], limit: 10 }).map((e) => e.body as { how: string; review: string; late?: string }) };
}

test("reviewed, green, nobody waiting: merged at the reviewed commit, on the record with its review", async () => {
  const b = boot();
  expect(await b.f.take(PR)).toMatchObject({ done: { how: "merged", head: HEAD, review: "rev" } });
  expect(b.wrote).toEqual([`merge ${PR} ${HEAD} into main`]);
  expect(b.done()).toHaveLength(1);
});

test("where a bot merges, the repository's approving command, once", async () => {
  const waiting = { __typename: "StatusContext", context: "tide", state: "PENDING", description: "Not mergeable. Needs approved label.", creator: { login: "tidy-bot" } };
  const b = boot({ merged: BY_BOT, pull: { ...checks(ok("test"), waiting), mergeStateStatus: "BLOCKED" } });
  expect(await b.f.take(PR)).toMatchObject({ done: { how: "approved" } });
  expect(b.wrote).toHaveLength(1);
  expect(b.wrote[0]).toContain(`body=${APPROVE}`);
  // The bot waiting for anything else is a check still running.
  const c = boot({ merged: BY_BOT, pull: checks(ok("test"), { ...waiting, description: "Not mergeable. Needs approved label. Job e2e has not succeeded." }) });
  expect(await c.f.take(PR)).toMatchObject({ no: "wait" });
  expect(c.wrote).toEqual([]);
});

const refused: [string, Parameters<typeof boot>[0], string][] = [
  ["another organisation", { orgs: ["other"] }, ""],
  ["another repository than the ones named", { orgs: ["acme/site"] }, ""],
  ["a draft", { pull: { isDraft: true } }, "draft"],
  ["another person's pull request", { pull: { author: { login: "rin" } } }, "author"],
  ["a fork's pull request", { pull: { isCrossRepository: true } }, "fork"],
  ["a repository they can't write to", { permission: "READ" }, "access"],
  ["a hold label", { pull: { labels: { nodes: [{ name: "do-not-merge/hold" }] } } }, "hold"],
  ["changes requested", { pull: { latestOpinionatedReviews: { nodes: [{ state: "CHANGES_REQUESTED", author: { login: "rin" } }] } } }, "changes"],
  ["a named person still asked to review", { pull: { reviewRequests: { nodes: [{ requestedReviewer: { login: "rin" } }] } } }, "awaiting"],
  ["an open review thread", { pull: { reviewThreads: { totalCount: 1, nodes: [{ isResolved: false }] } } }, "threads"],
  ["a review GitHub itself requires", { pull: { reviewDecision: "REVIEW_REQUIRED" } }, "review_required"],
  ["a failing check", { pull: checks(ok("test"), { ...ok("e2e"), conclusion: "FAILURE" }) }, "failing"],
  ["a check still running", { pull: checks(ok("test"), { ...ok("e2e"), status: "IN_PROGRESS", conclusion: null }) }, "checks"],
  ["nothing ran on it", { pull: checks() }, "nothing_checked"],
  ["a conflict", { pull: { mergeable: "CONFLICTING" } }, "conflict"],
  ["closed already", { pull: { state: "CLOSED" } }, "over"],
  ["more threads than were read", { pull: { reviewThreads: { totalCount: 60, nodes: [] } } }, "unread"],
  ["GitHub hasn't said it can be merged", { pull: { mergeable: "UNKNOWN" } }, "checks"],
  ["behind its base", { pull: { mergeStateStatus: "BEHIND" } }, "behind"],
  ["held back by GitHub's own rules", { pull: { mergeStateStatus: "BLOCKED" } }, "blocked"],
  ["no plain way it merges", { merged: [...BY_HAND.slice(0, 3), ...BY_BOT.slice(0, 2)] }, "way"],
  ["the writer reviewed itself", { reviewed: [["t1", "Opened #41 at 6e40aac."], ["t1", "Reviewed #41 at 6e40aac myself: passes."]] }, "not_reviewed"],
  ["a review of an older commit", { reviewed: [["t1", "Opened #41."], ["rev", "Reviewed #41 at 1111111: passes."]] }, "not_reviewed"],
  ["the review came with outside words", { from: ["mail"] }, "not_reviewed"],
  ["the review didn't pass", { judge: { passed: false } }, "not_reviewed"],
  ["their own later words hold it", { judge: { held: true } }, "held"],
  ["a comment asks to wait", { judge: { asks: true } }, "asks"],
  ["the repository asks a named person", { judge: { named: true } }, "named"],
  ["its rules can't be read", { rules: undefined }, "unread"],
  ["no answer from the read", { judge: "fails" }, "failed"],
  ["a new commit while it was read", { later: { headRefOid: NEXT } }, "not_reviewed"],
  ["a hold put on while it was read", { later: { labels: { nodes: [{ name: "hold" }] } } }, "hold"],
  ["a comment while it was read", { later: { comments: { nodes: [{ id: "c1", author: { login: "rin" }, createdAt: "2026-05-04T11:00:00Z", body: "wait" }] } } }, "asks"],
];
for (const [what, over, why] of refused)
  test(`not finished: ${what}`, async () => {
    const b = boot(over);
    const r = await b.f.take(PR);
    if (why) expect(r).toMatchObject({ why });
    else expect(r).toBeUndefined();
    expect(b.wrote).toEqual([]);
    expect(b.done()).toEqual([]);
  });

test("ask me first stops it at once, and taking it back does too", async () => {
  const b = boot();
  b.standing.hear("s2", { kind: "grant", action: "ask_first", quote: "先都问我" }, "2026-05-04T02:00:00Z");
  expect(await b.f.take(PR)).toBeUndefined();
  b.standing.hear("s3", { kind: "revoke", action: "ask_first", quote: "不用了" }, "2026-05-04T03:00:00Z");
  expect(await b.f.take(PR)).toMatchObject({ done: {} });
  const c = boot();
  c.standing.hear("s4", { kind: "revoke", action: "pr_finish", quote: "收回" }, "2026-05-04T03:00:00Z");
  expect(await c.f.take(PR)).toBeUndefined();
});

test("taken back while it was being read: not finished", async () => {
  let b: ReturnType<typeof boot>;
  const during = { get passed() { b.standing.hear("s9", { kind: "revoke", action: "pr_finish", quote: "收回" }, "2026-05-04T03:00:00Z"); return true; } };
  b = boot({ judge: during });
  expect(await b.f.take(PR)).toMatchObject({ no: "ask" });
  expect(b.wrote).toEqual([]);
});

test("approved already: not said a second time", async () => {
  const b = boot({ merged: BY_BOT, pull: { comments: { nodes: [{ id: "c1", author: { login: "me" }, createdAt: "2099-01-01T00:00:00Z", body: APPROVE }] } } });
  expect(await b.f.take(PR)).toMatchObject({ no: "wait" });
  expect(b.wrote).toEqual([]);
});

test("the permission never holds everywhere, or for one task", () => {
  const b = boot({ orgs: [] });
  b.standing.hear("a", { kind: "grant", action: "pr_finish", quote: "x" }, "2026-05-04T03:00:00Z");
  b.standing.hear("b", { kind: "grant", action: "pr_finish", quote: "x", orgs: ["acme"], taskId: "t1" }, "2026-05-04T03:00:00Z");
  expect(b.standing.list()).toEqual([]);
});

test("a commit or a comment that came as it went is said", async () => {
  const b = boot({ after: { headRefOid: NEXT } });
  await b.f.take(PR);
  expect(b.done()[0]!.late).toBe("commit");
  const c = boot({ after: { comments: { nodes: [{ id: "c1", author: { login: "rin" }, createdAt: "2099-01-01T00:00:00Z", body: "hm" }] } } });
  await c.f.take(PR);
  expect(c.done()[0]!.late).toBe("comment");
});

test("looked at by itself: a reviewed one is finished with nobody asking; read once until something changes", async () => {
  const b = boot();
  await b.f.look();
  expect(b.done()).toHaveLength(1);
  const c = boot({ judge: { held: true } });
  await c.f.look();
  await c.f.look();
  expect(c.packets).toHaveLength(1);
});

test("how a repository merges is read from its own last merges", () => {
  expect(wayOf(BY_BOT as never)).toEqual({ how: "bot", bot: "tidy-bot" });
  expect(wayOf(BY_HAND as never)).toEqual({ how: "hand" });
  expect(wayOf(BY_HAND.slice(0, 2) as never)).toBeUndefined();
  expect(wayOf(BY_BOT as never, true)).toBeUndefined();
  // A bot that merges but never answered the command: some other machine.
  expect(wayOf(BY_BOT.map((p) => ({ ...p, comments: { nodes: [] } })) as never)).toBeUndefined();
});
