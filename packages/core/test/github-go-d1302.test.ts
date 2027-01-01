// D1302: what the person said goes on GitHub without asking goes without a card: a step their permission covers is read
// and let go before its card, and work with outside words in it has the permission where its goal is the person's own.
// Beside each, what still asks. Through the core, with a made-up reader, gh and runner; names and words are made up.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Runner, StandingAction, TaskCard } from "@ducter/protocol";
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { registerTaskTools } from "@ducter/runner/src/tools.ts";
import { startCore } from "../src/core.ts";
import { wordsAlone } from "./ask-words.ts";
import { tempDir, tick } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const REPO = "acme/widget";
const SAID = "open pull requests and push to them without asking me";
type Ask = Bodies["report"]["questions"][number];

function home() {
  const t = tempDir();
  const world = {
    read: { acts: ["open_pr", "push_own_branch"] } as Record<string, unknown>,
    fails: false,
    hold: undefined as string | undefined,
    to: REPO,
    write: true,
  };
  const prompts: string[] = [];
  const did: string[] = [];
  let core!: ReturnType<typeof startCore>;
  const start = () => {
    core = startCore({
      dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5,
      askRead: async (p: string) => {
        // Whether their words alone ask for it: never, here. A permission kept for it stands all the same.
        const short = wordsAlone(p, false, world.hold);
        if (short) return short;
        prompts.push(p);
        if (world.fails) throw new Error("no answer");
        return { text: JSON.stringify({ handed: null, settled: null, held: null, same: null, changed: null, can: "asker", kind: "step", way: null, undo: null, outside: false, finding: false, theirs: false, limit: false, ...world.read }) };
      },
      prMergeGh: { run: async () => ({ code: 0, out: String(world.write), err: "" }) } as never,
    });
    core.setPartner({ onTrigger: () => {} });
    core.setRunner({
      harness: { start: async () => Promise.reject(new Error("no model")), available: async () => [] },
      openTask: async (): Promise<TaskCard> => Promise.reject(new Error("no")),
      send: async () => ({ delivered: "prompted" as const }),
      interrupt: async () => {},
      drop: async () => {},
      pushBranch: async (id: string, _c: unknown, to?: string) => (did.push(`push ${id} ${to}`), { ok: true, message: "Pushed fix/one.", ref: "fix/one", sha: "4f1c2d9e8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e" }),
      openPr: async (id: string, pr?: { to?: string }) => (did.push(`pr ${id} ${pr?.to}`), { ok: true, message: "Opened a draft PR.", ref: `https://github.com/${REPO}/pull/7` }),
    } as unknown as Runner);
    registerTaskTools(core as unknown as CoreApi, { pushTarget: async () => ({ to: world.to }) } as never);
  };
  start();
  stops.push(t.cleanup, () => core.stop());
  const say = (text: string) => core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } }).seq;
  /** A task in a copy of the person's own folder: no clone is named, only its project. */
  const open = (taskId: string, from?: string[], turn?: number[], more: object = {}) => {
    const goal = turn && (core as unknown as CoreApi).goalFor!(taskId, { goalFrom: { turn } });
    core.log.append({ stream: `task:${taskId}`, origin: "system", kind: "task_open", body: { taskId, title: "Fix the export", project: "widget", projectKey: `github.com/${REPO}`, place: { kind: "repo", device: "local", repoPath: "/r/widget", branch: "fix/one", baseBranch: "main" }, harness: "codex", brief: "Fix it", ...(from ? { untrusted: { from } } : {}), ...(goal ? { goal } : {}), ...more } as never });
    core.tasks.setState(taskId, "working", "hot");
  };
  const ask = async (taskId: string, text: string, step?: string, more: Partial<Ask> = {}) => {
    const said = String(await core.mcp.call({ role: "task", taskId }, "report_to_main", { state: "needs_input", summary: "Fixed, tests pass.", evidence: [], questions: [{ text, blocking: true, default: "Do it", reversible: true, ...(step ? { step } : {}), ...more }] }));
    for (let i = 0; i < 10; i++) await tick();
    return said;
  };
  return {
    get core() {
      return core;
    },
    world, prompts, did, say, open, ask,
    keep: (action: StandingAction, orgs?: string[], taskId?: string) => core.standing.hear(`k${Math.random()}`, { kind: "grant", action, quote: SAID, ...(orgs ? { orgs } : {}), ...(taskId ? { taskId } : {}) }, new Date(Date.now() - 86_400_000).toISOString()),
    cards: () => core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 }).map((e) => e.body as Bodies["decision"]),
    /** The cards still in front of the person. */
    waiting: () => core.decisions.openIds().length,
    again: async () => (await core.stop(), start()),
  };
}

test("a covered step in a folder of theirs: no card, in Done for you with their words", async () => {
  const h = home();
  h.keep("pr_open", [REPO]); // kept for that one repository
  h.open("t1");
  const said = await h.ask("t1", "Open the PR for the export fix?", "pr_open");
  expect(said).toContain("they let this kind of step go without asking");
  expect(said).toContain(`in ${REPO} only`); // a remote of its own may point elsewhere: it is told where this holds
  expect(h.cards()).toEqual([]);
  expect(h.core.did.query({}).items[0]).toMatchObject({ taskId: "t1", go: { by: "said", words: SAID } });
  // Nobody could read it: as before, by the step's name alone. This folder's only known home is its project, so it is asked.
  h.world.fails = true;
  await h.ask("t1", "Open the PR for the other fix?", "pr_open");
  expect([h.cards().length, h.waiting()]).toEqual([1, 1]);
});

test("a clone of theirs nobody could read: its card goes by itself on their word, as before", async () => {
  const h = home();
  h.keep("pr_open", [REPO]);
  h.open("t1", undefined, undefined, { place: { kind: "repo", device: "local", clone: `https://github.com/${REPO}`, branch: "fix/one", baseBranch: "main" } });
  h.world.fails = true;
  await h.ask("t1", "Open the PR for the other fix?", "pr_open");
  expect([h.cards().length, h.waiting()]).toEqual([1, 0]);
});

test("another act in it, a hold, somebody else's wish or a finding: the card waits, whatever they let go", async () => {
  for (const read of [{ acts: ["open_pr", "approve_or_merge_by_hand"] }, { acts: ["open_pr", "message_person"] }, { acts: ["open_pr"], held: "W1" }, { acts: ["open_pr"], limit: true }, { acts: ["open_pr"], outside: true }, { acts: ["open_pr"], finding: true }]) {
    const h = home();
    h.say("fix the export");
    h.keep("pr_open", ["acme"]);
    h.open("t1");
    h.world.read = read;
    await h.ask("t1", "Open the PR and get it landed?", "pr_open");
    expect([read, h.waiting()]).toEqual([read, 1]);
  }
  const h = home();
  h.keep("pr_open", ["acme"]);
  h.open("t1");
  await h.ask("t1", "Open the PR and merge it once green?", "pr_open"); // by its words alone, whoever reads them as a mere PR
  expect(h.waiting()).toBe(1);
});

test("a later line of theirs that puts it off holds the card, though the first reading missed it", async () => {
  const h = home();
  h.keep("pr_open", ["acme"]);
  h.open("t1");
  h.say("hold the export until Lin has looked");
  h.world.hold = "until Lin";
  await h.ask("t1", "Open the PR for the export fix?", "pr_open");
  expect(h.waiting()).toBe(1);
});

test("outside words in the task, the person's own words as its goal: Ducter pushes and opens it itself, each time", async () => {
  const h = home();
  h.keep("pr_open", ["acme"]);
  const said = h.say(`fix the export in https://github.com/${REPO} as the mail says`);
  h.open("t1", ["account"], [said]);
  expect(await h.ask("t1", "Open the PR?", "pr_open")).toContain("Ducter");
  h.world.read = { acts: ["push_own_branch"] };
  await h.ask("t1", "Push the fix for the review?", "branch_push");
  await h.again(); // an update in between
  await h.ask("t1", "Push the second fix?", "branch_push");
  expect(h.did).toEqual([`pr t1 ${REPO}`, `push t1 ${REPO}`, `push t1 ${REPO}`]);
  expect(h.cards()).toEqual([]);
  expect(h.core.tasks.get("t1")?.untrusted).toEqual({ from: ["account"] }); // its mark and its gate stay
});

test("a task with outside words still asks wherever one of these is missing", async () => {
  type H = ReturnType<typeof home>;
  const cases: Record<string, (h: H) => void> = {
    "no goal": (h) => h.open("t1", ["account"]),
    "a chat's words": (h) => h.open("t1", ["chat"], [h.say(`fix https://github.com/${REPO}`)]),
    "a forwarded message beside a page": (h) => h.open("t1", ["web", "forwarded"], [h.say(`fix https://github.com/${REPO}`)]),
    "the goal names another repository": (h) => h.open("t1", ["account"], [h.say("fix https://github.com/acme/other")]),
    "it would go to another repository": (h) => (h.open("t1", ["account"], [h.say(`fix https://github.com/${REPO}`)]), (h.world.to = "stranger/widget")),
    "the permission is for another owner": (h) => (h.core.standing.revoke(h.core.standing.list()[0]!.id), h.keep("pr_open", ["elsewhere"]), h.open("t1", ["account"], [h.say(`fix https://github.com/${REPO}`)])),
    "they said to ask first": (h) => (h.open("t1", ["account"], [h.say(`fix https://github.com/${REPO}`)]), h.core.standing.hear("f", { kind: "grant", action: "ask_first", quote: "ask me first" }, new Date().toISOString())),
    "what it asks came from the mail": (h) => (h.open("t1", ["account"], [h.say(`fix https://github.com/${REPO}`)]), (h.world.read = { acts: ["open_pr"], outside: true })),
    "nobody could read it": (h) => (h.open("t1", ["account"], [h.say(`fix https://github.com/${REPO}`)]), (h.world.fails = true)),
    "they can't write there": (h) => (h.open("t1", ["account"], [h.say(`fix https://github.com/${REPO}`)]), (h.world.write = false)),
  };
  for (const [why, set] of Object.entries(cases)) {
    const h = home();
    h.keep("pr_open", ["acme"]);
    set(h);
    await h.ask("t1", "Open the PR?", "pr_open");
    expect([why, h.waiting(), h.did]).toEqual([why, 1, []]);
  }
});

test("a wrong mark goes as the record shows it, once, and stays gone; a right one is never offered", async () => {
  const h = home();
  h.open("giver");
  h.open("minder", ["agent"]);
  h.open("stranger", ["agent"]);
  const hand = (handoffId: string, taskId: string, from: object) =>
    h.core.log.append({ stream: "channel", origin: "system", kind: "handoff", body: { handoffId, key: handoffId, from, to: { helper: "k1", name: "Minder" }, item: { kind: "pr", ref: `${REPO}#41` }, said: "Take it", state: "taken", taskId, givenAt: "2026-12-01T00:00:00Z", at: "2026-12-01T00:00:00Z" } as never });
  hand("ho_1", "minder", { task: "giver" });
  hand("ho_2", "stranger", { agent: "someone", name: "S" });
  await h.again();
  const api = h.core as unknown as CoreApi;
  expect(api.clearMark!("stranger")).toBeUndefined();
  expect(api.clearMark!("giver")).toBeUndefined();
  api.clearMark!("minder")!();
  await h.again();
  expect(h.core.tasks.get("minder")?.untrusted).toBeUndefined();
  expect(api.clearMark!("minder")).toBeUndefined();
  expect(h.core.log.read({ stream: "marks", kinds: ["mark_cleared"], limit: 10 }).map((e) => e.body)).toEqual([{ taskId: "minder", from: ["giver"] }]);
});
