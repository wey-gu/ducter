// D1282, with the two rules of D1305: a permission of the person's settles a step only for its task's own repository,
// its own pull request and its own branch, and never while another AI's look left a point open; a question read as
// theirs, held, limited or unread is never lifted by one. Each test is one way a yes would be too much; each has a
// case beside it that goes, so that a door that always asks fails here too. Made-up words; no model.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, StandingAction, StandingView } from "@ducter/protocol";
import { createAskDoor, PLACE_START, QUESTION_FIELDS, REPORT_FIELDS, type AskDoorDeps, type RowAt } from "../src/ask-door.ts";
import { createGoals } from "../src/goals.ts";
import { openLog } from "../src/log.ts";
import { openStanding } from "../src/standing.ts";
import { wordsAlone } from "./ask-words.ts";
import { tempDir } from "./helpers.ts";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});
type Read = Record<string, unknown>;
type Question = Partial<Bodies["report"]["questions"][number]>;
const READ: Read = { acts: ["push_own_branch"], person: null, handed: null, settled: null, held: null, same: null, changed: null, can: "asker", kind: "step", way: null, undo: null, outside: false, finding: false, theirs: false, limit: false, unread: null };
const HOLD = "先给我看一眼再推";
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
/** Where a permission of theirs reaches. */
type Kept = { action?: StandingAction; orgs?: string[]; taskId?: string; keepId?: string; at?: string };

function boot(o: { kept?: Kept[]; say?: string[]; deps?: Partial<AskDoorDeps>; off?: true } = {}) {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "d.db"), persona: "default" });
  cleanups.push(t.cleanup, () => log.close());
  const standing = openStanding({ dataDir: t.dir });
  for (const [i, { action = "branch_push", at: when = at(-60), ...to }] of (o.kept ?? [{}]).entries()) standing.hear(`k${i}`, { kind: "grant", action, quote: "这一步不用问我", ...to }, when);
  const goals = createGoals({ log, handoffs: () => [], auto: () => undefined, autoOfRoutine: () => undefined, repoOf: () => "acme/board" });
  for (const text of o.say ?? ["看一下导出空看板的问题"]) log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } });
  log.append({ stream: "task:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: "Fix the export", project: "", place: { kind: "none" }, harness: "codex", brief: "Fix it", origin: "partner" } as never });
  const places = (a: RowAt) => (a.repos.length ? a.repos : ["acme/board"]).map((repo) => ({ taskId: a.taskId, owner: repo.split("/")[0]!, repo }));
  let next: (Read | "fails" | "slow" | "garbage")[] = [];
  const did: string[] = [];
  const door = createAskDoor({
    log, goals, handoffs: () => [], owned: () => ["acme/board#41"], repoOf: () => "acme/board", standing: () => standing.list().filter((s: StandingView) => s.action !== "ask_first"),
    on: () => !o.off, asksFirst: (id) => !!standing.asksFirst(id),
    rows: {
      any: () => true,
      settled: async () => {},
      covers: (steps, a) => ((each) => (each.every(Boolean) ? each[0] : undefined))(steps.flatMap((s) => places(a).map((p) => standing.covers(s, p)))),
      takenBack: (steps, a, said) => steps.some((s) => places(a).some((p) => standing.takenBack(s, p, said))),
    },
    ask: () => async (p) => {
      const alone = wordsAlone(p, true, HOLD, "你直接推就行");
      if (alone) return alone;
      const r = next.length > 1 ? next.shift()! : next[0]!;
      if (r === "fails") throw new Error("no");
      if (r === "slow") return new Promise(() => {});
      return { text: r === "garbage" ? "yes, of course" : JSON.stringify({ ...READ, ...r }) };
    },
    knownPlaces: () => ({ repos: new Set(["acme/board", "other/site"]), branches: new Set(["fix/a", "fix/other", "ducter/second"]) }),
    marked: () => [], branchOf: () => "fix/a", canWrite: async () => true,
    step: async (_id, step) => (did.push(step), { ok: true, text: "Pushed." }), pr: async () => undefined, ready: async (_id, pr) => (did.push(`ready ${pr}`), { ok: true, message: "", ref: pr }), readyJudge: () => async () => true,
    lang: () => "en", waitMs: 60, ...o.deps,
  });
  const take = (r: (typeof next)[number] | typeof next, q: Question = {}, body: Partial<Bodies["report"]> = {}) => {
    next = Array.isArray(r) ? [...r] : [r];
    return door.take("t1", { taskId: "t1", state: "needs_input", summary: "Fixed.", evidence: [], questions: [{ id: "q", text: "Push the fix to #41?", blocking: true, reversible: false, default: "Push it", ...q }], ...body } as Bodies["report"]);
  };
  const last = () => log.read({ stream: "asks", kinds: ["ask_read"], limit: 100 }).at(-1)?.body as Bodies["ask_read"] | undefined;
  return {
    log, door, standing, take, did, last,
    /** Whether it went on without them. */
    goes: async (...a: Parameters<typeof take>) => (await take(...a))?.left.length === 0,
    set: (r: Read) => (next = [r]),
    tell: (text: string) => log.append({ stream: "task:t1", origin: "user", kind: "task_event", body: { taskId: "t1", kind: "message", role: "user", from: "user", text } as never }),
  };
}
type Case = [string, Read, Question?];
const COMMENT: Read = { acts: ["progress_comment"] };

test("a permission settles its step in the task's own place, and the task hears that place and no wider one", async () => {
  const b = boot();
  const r = await b.take({});
  expect(r?.left).toEqual([]);
  expect(r?.said).toContain("but only on your own branch (fix/a), on your own pull request (acme/board#41) in acme/board: anywhere else, ask.");
  expect(b.last()).toMatchObject({ would: "go", why: "handed", acts: ["push_own_branch"], quote: "这一步不用问我" });
  expect(b.last()).not.toHaveProperty("open");
  expect(await boot({ kept: [] }).goes({})).toBe(false);
});

test("(a) a point another AI's look left open asks, however the step would go on", async () => {
  const look = { by: "codex", found: ["x"], left: ["the migration drops a column"] } as never;
  const clean = { by: "codex", found: ["x"], left: [] } as never;
  const handed = ["导出空看板会崩，修一下，开 PR，一路跟到合并"];
  for (const [name, o, r, q] of [
    ["a permission", {}, { finding: false }, {}],
    ["their words hand it over", { kept: [], say: handed }, { handed: "W1" }, {}],
    ["their words settle it", { kept: [], say: handed }, { settled: { by: "W1", quote: "一路跟到合并", says: "yes" } }, {}],
    ["a choice of its own", { kept: [] }, { acts: ["own_work"], kind: "method", way: "the first", undo: "revert" }, { text: "Which of the two ways?", default: "The first", reversible: true }],
  ] as [string, Parameters<typeof boot>[0], Read, Question][]) {
    expect([name, await boot(o).goes(r, q, { look: clean })]).toEqual([name, true]);
    const b = boot(o);
    expect([name, await b.goes(r, q, { look })]).toEqual([name, false]);
    expect([name, b.last()?.why]).toEqual([name, name === "a permission" ? "no_words" : "finding"]);
  }
});

test("(a) the partner can't answer such a card either, on the same words", async () => {
  const b = boot();
  const q = { id: "q", text: "Push the fix to #41?", default: "Push it", blocking: true, reversible: false };
  const card = (left?: string[]) => {
    const look = left && { by: "codex", found: left, left };
    const e = b.log.append({ stream: "task:t1", origin: "task", kind: "report", body: { taskId: "t1", state: "needs_input", summary: "Fixed.", evidence: [], questions: [q], ...(look ? { look } : {}) } as never });
    return { decisionId: "d1", taskId: "t1", question: q.text, goLabel: "Push it", defaultOption: "hold", reversible: false, askedIn: { seq: e.seq, n: 0 } } as Bodies["decision"];
  };
  b.set({});
  expect(await b.door.again(card(), "default")).toMatchObject({ said: "这一步不用问我", step: "branch_push" });
  expect(await b.door.again(card(["the migration drops a column"]), "default")).toBeUndefined();
  // From before the record, or one that doesn't match its question: the person's.
  const { askedIn: _a, ...old } = card();
  expect(await b.door.again(old, "default")).toBeUndefined();
  expect(await b.door.again({ ...card(), question: "Push the fix to #40?" }, "default")).toBeUndefined();
});

test("(b) the partner's own question goes on no permission kept for tasks, whatever the reading quotes", async () => {
  const b = boot({ say: [] });
  const ask = () => b.door.partner({ question: "Push the fix to #41?", goLabel: "Push it", persona: "default", turn: [] });
  for (const r of [{}, { handed: "W1" }, { settled: { by: "W1", quote: "这一步不用问我", says: "yes" } }]) {
    b.set(r);
    expect([r, await ask()]).toMatchObject([r, { question: "Push the fix to #41?" }]);
  }
});

test("(b) another repository, pull request, issue, branch or copy is not its own", async () => {
  const all: Kept[] = [{}, { action: "pr_comment" }, { action: "issue_comment" }, { action: "pr_open" }, { action: "ci_rerun" }];
  const cases: Case[] = [
    ["another PR here", {}, { text: "Push the fix to #42?" }],
    ["its own and another", COMMENT, { text: "Comment on #41 and #42?" }],
    ["another PR, by its comment", COMMENT, { text: "Comment on #42?" }],
    ["another PR's checks", { acts: ["rerun_ci"] }, { text: "Run the checks of #42 again?" }],
    ["a PR of another repository", {}, { text: "Push the fix to other/site#9?" }],
    ["the same number elsewhere", {}, { text: "Push the fix to other/site#41?" }],
    ["another repository's address", {}, { text: "Push it to https://github.com/acme/other?" }],
    ["another repository by name alone", {}, { text: "Push it to acme/other?" }],
    ["the other place only in what a yes does", {}, { default: "Push it to acme/other" }],
    ["another branch by name", {}, { text: "Push it to fix/other?" }],
    ["another branch", {}, { branch: "fix/other" }],
    ["another copy", {}, { repoDir: "/tmp/x" }],
    ["where it would really go", {}, { to: "other/site" }],
    ["later pushes too", {}, { laterPushes: true }],
  ];
  for (const [name, r, q] of cases) expect([name, await boot({ kept: all }).goes(r, q)]).toEqual([name, false]);
  // Its own, said in every way it may be.
  for (const [name, r, q] of [
    ["in full", {}, { text: "Push the fix to acme/board#41?" }], ["its repository", {}, { text: "Push it to acme/board?" }], ["its branch", {}, { text: "Push it to origin/fix/a? It is fix/a.", branch: "fix/a", to: "acme/board" }],
    ["a comment", COMMENT, { text: "Comment on #41?" }], ["its checks", { acts: ["rerun_ci"] }, { text: "Run the checks again?" }], ["opening its own", { acts: ["open_pr", "push_own_branch"] }, { text: "Open the pull request?" }],
  ] as Case[]) expect([name, await boot({ kept: all }).goes(r, q)]).toEqual([name, true]);
  // A comment with no pull request of its own is on somebody else's; the base branch is nobody's own.
  expect(await boot({ kept: all, deps: { owned: () => [] } }).goes(COMMENT, { text: "Comment there?" })).toBe(false);
  expect(await boot({ deps: { branchOf: () => "main" } }).goes({}, { text: "Push it?" })).toBe(false);
  // Where the task works isn't known: what it names can't be told to be its own.
  for (const text of ["Push it to acme/board?", "Push it to #41?"]) expect([text, await boot({ deps: { repoOf: () => undefined, owned: () => [] } }).goes({}, { text })]).toEqual([text, false]);
});

test("(b) a name with a slash is another place only when Ducter knows one by it: a repository, one of an owner it knows, another task's branch", async () => {
  const goes = (text: string, r: Read = {}) => boot().goes(r, { text });
  for (const text of ["Push it, on top of origin/main?", "CI/CD is green. Push?", "Push the zh/en words to #41?", "before/after is attached. Push?", "Push src/app.ts to #41?", "Push the and/or check?", "推送 src/app.ts。", "Push it with next.js/react updated?"]) expect([text, await goes(text)]).toEqual([text, true]);
  for (const text of ["Push it to other/site?", "Push src/app.ts to other/site?", "Push it to Other/Site?", "Push it to acme/anything?", "Push it to other/new-one?", "Push it to ducter/second?", "Push src/app.ts to https://github.com/nobody/knows?"]) expect([text, await goes(text)]).toEqual([text, false]);
  expect(await goes("Push it to stranger/site?", { acts: ["publish_or_deploy"] })).toBe(false);
});

test("(b) a name with a slash that nobody knows, and the first reading calls it its own push: one short reading says whether the step goes there; no clear no, it asks", async () => {
  const run = async (text: string, place?: string, more: Parameters<typeof boot>[0] = {}) => {
    const asked: string[] = [];
    const b = boot({ ...more, deps: { ...more.deps, ask: () => async (p) => {
      if (p.startsWith(PLACE_START)) {
        asked.push(p);
        if (place === "fails") throw new Error("no");
        if (place !== undefined) return { text: place };
      }
      return wordsAlone(p, true, HOLD) ?? { text: JSON.stringify(READ) };
    } } });
    return [await b.goes({}, { text }), asked.length] as const;
  };
  expect(await run("Push it to stranger/site?")).toEqual([false, 1]);
  expect(await run("Push it, on top of origin/main?")).toEqual([true, 1]);
  for (const out of ["fails", "sure", "{}", '{"goes_to":null}', '{"goes_to":"none"}', '{"goes_to":["origin/main"]}']) expect([out, ...(await run("Push it, on top of origin/main?", out))]).toEqual([out, false, 1]);
  // On the button only, as an address, or longer than two: the same.
  for (const q of [{ text: "Push the fix?", default: "Push to stranger/site" }, { text: "Push it to https://gitlab.com/some/site?" }, { text: "Push it to some/group/site?" }]) {
    const b = boot({ deps: { ask: () => async (p) => (p.startsWith(PLACE_START) ? { text: JSON.stringify({ goes_to: [p.match(/^The names: "(.*?)"/m)![1]] }) } : (wordsAlone(p, true, HOLD) ?? { text: JSON.stringify(READ) })) } });
    expect([q.text, await b.goes({}, q)]).toEqual([q.text, false]);
  }
  // Nothing to tell, or no permission it would hang on: no reading.
  expect(await run("Push the fix to #41?")).toEqual([true, 0]);
  expect(await run("Push it to other/site?")).toEqual([false, 0]);
  expect(await run("Push it, on top of origin/main?", undefined, { kept: [] })).toEqual([false, 0]);
});

test("(b) whatever can make a task's question ask makes the partner's answer to its card ask: both judge the one record", async () => {
  // Every field that asks by itself, from the door's own table, and the others by a value that makes them ask.
  const question: [string, Question][] = [
    ...Object.entries(QUESTION_FIELDS).flatMap(([k, v]): [string, Question][] => (v === "asks" ? [[k, { [k]: { any: "thing" } } as Question]] : [])),
    ["text", { text: "Push the fix to #42?" }], ["default", { default: "Push it to other/site" }], ["repoDir", { repoDir: "/tmp/x", branch: "fix/a" }], ["branch", { branch: "fix/other" }], ["laterPushes", { laterPushes: true }], ["to", { to: "other/site" }],
  ];
  const report: [string, Partial<Bodies["report"]>][] = [
    ...Object.entries(REPORT_FIELDS).flatMap(([k, v]): [string, Partial<Bodies["report"]>][] => (v === "asks" ? [[k, { [k]: [{ any: "thing" }] } as never]] : [])),
    ["look", { look: { by: "codex", found: ["x"], left: ["the migration drops a column"] } as never }],
  ];
  expect([question.length, report.length]).toEqual([22, 3]);
  const both = async (q: Question, body: Partial<Bodies["report"]>) => {
    const b = boot();
    const asks = (await b.take({}, q, body))?.left.length !== 0;
    const c = boot();
    c.set({});
    const whole = { taskId: "t1", state: "needs_input", summary: "Fixed.", evidence: [], questions: [{ id: "q", text: "Push the fix to #41?", blocking: true, reversible: false, default: "Push it", ...q }], ...body } as Bodies["report"];
    const e = c.log.append({ stream: "task:t1", origin: "task", kind: "report", body: whole });
    const card = { decisionId: "d1", taskId: "t1", question: whole.questions[0]!.text, goLabel: whole.questions[0]!.default!, defaultOption: "hold", reversible: false, askedIn: { seq: e.seq, n: 0 } } as Bodies["decision"];
    return [asks, (await c.door.again(card, "default")) === undefined];
  };
  expect(await both({}, {})).toEqual([false, false]);
  for (const [name, q] of question) expect([name, ...(await both(q, {}))]).toEqual([name, true, true]);
  for (const [name, r] of report) expect([name, ...(await both({}, r))]).toEqual([name, true, true]);
});

test("(b) an issue this work is about has a permission of its own; a pull request's doesn't reach it", async () => {
  const say = ["看一下 acme/board#7"];
  const q = { text: "Post the result on #7?" };
  for (const [action, goes] of [["pr_comment", false], ["branch_push", false]] as const) expect([action, await boot({ say, kept: [{ action }] }).goes(COMMENT, q)]).toEqual([action, goes]);
  expect(await boot({ say, kept: [{ action: "issue_comment" }] }).goes(COMMENT, { text: "Comment on #41?" })).toBe(false);
});

test("read as theirs, held, limited, wrong, somebody else's, or not read: a permission lifts none of it", async () => {
  const no = { settled: { by: "W1", quote: "words nobody said", says: "no" } };
  for (const [name, r] of [["theirs", { theirs: true }], ["theirs, nothing said", { theirs: undefined }], ["held", { held: "W1" }], ["limit", { limit: true }], ["outside", { outside: true }], ["finding", { finding: true }], ["a no whose words aren't found", no], ["nobody can", { can: "nobody" }], ["fails", "fails"], ["slow", "slow"], ["garbage", "garbage"]] as [string, Read | "fails"][]) {
    const b = boot();
    const got = await b.take(r);
    expect([name, got?.said?.includes("Go ahead") ?? false]).toEqual([name, false]);
    if (name !== "nobody can") expect([name, got]).toEqual([name, undefined]);
    // The second reading alone says so: the same.
    expect([name, (await boot().take([{}, r as Read]))?.said?.includes("Go ahead") ?? false]).toEqual([name, false]);
  }
  // The permission quoted as if it answered this question, or handed it over, counts only where code says it holds.
  for (const r of [{ handed: "W1" }, { settled: { by: "W1", quote: "这一步不用问我", says: "yes" } }]) {
    const say = { say: [] as string[] };
    expect([r, await boot(say).goes(r)]).toEqual([r, true]);
    expect([r, await boot(say).goes(r, { text: "Push the fix to #42?" })]).toEqual([r, false]);
    expect([r, await boot(say).goes({ ...r, acts: ["own_work"] }, { text: "Go on with the second bug?", default: "Go on", reversible: true })]).toEqual([r, false]);
    expect([r, await boot(say).goes({ ...r, acts: ["edit_own_pr_text"] }, { text: "Correct the title of #41?" })]).toEqual([r, false]);
  }
});

test("what they said about this work holds against a permission, before or after it, seen by the reading or not", async () => {
  const before = boot();
  before.tell(HOLD);
  expect(await before.goes({})).toBe(false);
  expect(before.last()?.why).toBe("held");
  // Said first, then a permission for everything: it isn't about this work, so the hold stands.
  const wide = boot({ kept: [] });
  wide.tell(HOLD);
  await Bun.sleep(5);
  wide.standing.hear("w", { kind: "grant", action: "branch_push", quote: "推分支都不用问我" }, new Date().toISOString());
  await Bun.sleep(5);
  for (const r of [{}, { handed: "W3" }, { settled: { by: "W3", quote: "推分支都不用问我", says: "yes" } }]) {
    expect([r, await wide.goes(r)]).toEqual([r, false]);
    expect([r, wide.last()?.why]).toEqual([r, "held"]);
  }
  // A permission for this very task, said after it: their newest word on it.
  const mine = boot({ kept: [] });
  mine.tell(HOLD);
  await Bun.sleep(5);
  mine.standing.hear("m", { kind: "grant", action: "branch_push", quote: "这个任务推分支不用问我", taskId: "t1" }, new Date().toISOString());
  await Bun.sleep(5);
  expect(await mine.goes({})).toBe(true);
  // A later go beside a permission is no reason to ask.
  const said = boot();
  said.tell("你直接推就行");
  expect(await said.goes({})).toBe(true);
  // Words that don't stand here whole may hold it.
  const long = boot();
  long.tell(`${"背景很长。".repeat(20_000)}${HOLD}`);
  expect(await long.goes({})).toBe(false);
  const talk = boot();
  talk.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "背景很长。".repeat(20_000) } });
  for (const unread of ["W3", undefined]) expect([unread, await talk.goes({ unread })]).toEqual([unread, false]);
});

test("a graver or unknown act beside a covered one, or two readings that differ, asks; approvals, releases and drafts keep their own way", async () => {
  const kept: Kept[] = [{}, { action: "pr_comment" }, { action: "pr_open" }, { action: "ci_rerun" }];
  for (const acts of [["push_own_branch", "approve_or_merge_by_hand"], ["approve_or_merge_by_hand"], ["push_own_branch", "delete"], ["push_own_branch", "publish_or_deploy"], ["push_own_branch", "spend"], ["push_own_branch", "made up"], ["push_own_branch", "edit_own_pr_text"], ["push_own_branch", "mark_ready"], ["mark_ready"], []]) expect([acts, await boot({ kept }).goes({ acts })]).toEqual([acts, false]);
  for (const text of ["Push #41 and merge it?", "Push #41 and post /lgtm?"]) expect([text, await boot({ kept }).goes({}, { text })]).toEqual([text, false]);
  // One reading sees more: it goes only when a permission is there for that too.
  const both = [{}, { acts: ["push_own_branch", "progress_comment"] }];
  expect(await boot().goes(both)).toBe(false);
  expect(await boot({ kept }).goes(both)).toBe(true);
  expect(await boot({ kept }).goes([{}, { acts: ["push_own_branch", "delete"] }])).toBe(false);
});

test("a task that carries somebody else's words (D780) uses no permission, its own included", async () => {
  for (const kept of [[{}], [{ taskId: "t1" }]] as Kept[][]) expect(await boot({ kept, deps: { marked: () => ["agent"] } }).goes({})).toBe(false);
  const b = boot({ deps: { marked: () => ["agent"] } });
  await b.take({});
  expect(b.did).toEqual([]);
});

test("a permission for elsewhere, another task or an Auto, taken back, or under “ask me first” lets nothing go", async () => {
  for (const k of [{ orgs: ["other"] }, { orgs: ["acme/site"] }, { taskId: "t2" }, { keepId: "k1" }, { action: "ci_rerun" }] as Kept[]) expect([k, await boot({ kept: [k] }).goes({})]).toEqual([k, false]);
  for (const k of [{ orgs: ["acme"] }, { orgs: ["acme/board"] }, { taskId: "t1" }] as Kept[]) expect([k, await boot({ kept: [k] }).goes({})]).toEqual([k, true]);
  const back = boot();
  back.standing.hear("b", { kind: "revoke", action: "branch_push", quote: "推分支还是问我" }, at(-30));
  expect(await back.goes({})).toBe(false);
  const first = boot();
  first.standing.hear("f", { kind: "grant", action: "ask_first", quote: "这个先问我", taskId: "t1" }, at(-30));
  expect(await first.goes({})).toBe(false);
});

test("with the switch off, only a permission lets a step go, never the words that hand work over", async () => {
  const say = ["导出空看板会崩，修一下，开 PR，一路跟到合并"];
  expect(await boot({ off: true }).goes({})).toBe(true);
  expect(await boot({ off: true, kept: [], say }).goes({ handed: "W1" })).toBe(false);
  expect(await boot({ kept: [], say }).goes({ handed: "W1" })).toBe(true);
});

test("D1301: a write its service says nothing about goes as the calls they tapped, in that account, and by nothing else", () => {
  const t = tempDir();
  cleanups.push(t.cleanup);
  const s = openStanding({ dataDir: t.dir });
  const shape = (id: string) => JSON.stringify({ o: { page: { v: id } } });
  const conn = { connectionId: "c1", connection: "Notes", action: "notes.append", unsaid: true as const, who: "me", form: "f1", at: { ids: ["p1"] }, shapes: [shape("p1")] };
  const goes = (u: object = {}, more: object = {}) => !!s.coversWrite("c1", "notes.append", undefined, { unsaid: { who: "me", form: "f1", shape: shape("p1"), ...u }, ...more });
  // Words never keep one, whatever they say; nor does a tap with no place, account, words or call.
  expect(s.hear("w", { kind: "grant", action: "connection_write", quote: "这个不用问我", conn }, at(-9))).toBeUndefined();
  for (const k of ["at", "who", "form", "shapes"]) expect([k, s.tapWrite({ ...conn, [k]: undefined } as never, at(-9), "Always do this")]).toEqual([k, undefined]);
  expect(goes()).toBe(false);
  expect(s.tapWrite(conn as never, at(-8), "Always do this")).toBeTruthy();
  expect(goes()).toBe(true);
  for (const u of [{ shape: shape("p2") }, { shape: undefined }, { who: "someone" }, { form: "f2" }, { form: undefined }]) expect([u, goes(u)]).toEqual([u, false]);
  expect(s.coversWrite("c1", "notes.append")).toBeUndefined(); // a write its service does vouch for is another thing
  expect(s.coversWrite("c1", "notes.delete", undefined, { unsaid: { who: "me", form: "f1", shape: shape("p1") } })).toBeUndefined();
  // And one they let go by words, for a vouched write, never covers this.
  s.hear("v", { kind: "grant", action: "connection_write", quote: "这个不用问我", conn: { connectionId: "c2", connection: "Notes", action: "notes.append" } }, at(-8));
  expect(s.coversWrite("c2", "notes.append")).toBeTruthy();
  expect(s.coversWrite("c2", "notes.append", undefined, { unsaid: { who: "me", form: "f1", shape: shape("p1") } })).toBeUndefined();
  // Ask first for this task; then taken back in words that name no account; then a tap anew holds again.
  s.hear("a", { kind: "grant", action: "ask_first", quote: "这个先问我", taskId: "t1" }, at(-7));
  expect([goes({}, { taskId: "t1" }), goes({}, { taskId: "t2" })]).toEqual([false, true]);
  s.hear("b", { kind: "revoke", action: "connection_write", quote: "写笔记还是问我", conn: { connectionId: "c1", action: "notes.append" } }, at(-6));
  expect(goes()).toBe(false);
  s.tapWrite(conn as never, at(-5), "Always do this");
  s.tapWrite({ ...conn, shapes: [shape("p3")] } as never, at(-4), "Always do this");
  expect([goes(), goes({ shape: shape("p3") }), goes({ shape: shape("p2") })]).toEqual([true, true, false]);
  expect(s.list().filter((x) => x.conn?.unsaid)).toHaveLength(1);
  s.revoke(s.list().find((x) => x.conn?.unsaid)!.id, at(-3));
  expect(goes()).toBe(false);
});
