// D1282: a go for the person has to be earned. On a real home the partner answered three outward questions, and kept
// six permissions, on words that didn't say them; the shapes are made up again here. What a machine can hold is held
// by code (whose words, the question's own step, nothing kept by an answer); what the words mean is one reading that
// only holds back, so each test says what that reading said.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies } from "@ducter/protocol";
import { startCore, type Core } from "../../core/src/core.ts";
import { createPartner } from "../src/partner.ts";
import { fakeRunner } from "./fakes.ts";

let stops: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

function home(reads?: (prompt: string) => string, before: object[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "ducter-earned-"));
  if (before.length) writeFileSync(join(dir, "standing.json"), JSON.stringify({ items: before, heard: {}, split: true }));
  const asked: string[] = [];
  const core = startCore({ dataDir: dir, port: 0, push: false, platform: "darwin", ...(reads ? { earnedAsk: async (p: string) => (asked.push(p), { text: reads(p) }) } : {}) });
  const fake = fakeRunner(() => {});
  const partner = createPartner(core as never, fake.runner, { prewarm: false, spine: false, persistState: false, onError: () => {} });
  stops.push(() => rmSync(dir, { recursive: true, force: true }), () => core.stop(), () => partner.close());
  const say = (text: string, extra: object = {}) => core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text, ...extra } });
  const task = (id: string, title: string) => {
    core.log.append({ stream: `task:${id}`, origin: "system", kind: "task_open", body: { taskId: id, title, project: "", place: { kind: "repo", device: "local", repoPath: "/r/lamp", clone: "acme/lamp", branch: `ducter/${id}` }, harness: "codex", brief: "b" } } as never);
    core.tasks.setState(id, "working", "hot");
  };
  const ask = (id: string, text: string, does: string, extra: object = {}) => {
    core.log.append({ stream: `task:${id}`, origin: "task", kind: "report", body: { taskId: id, state: "needs_input", summary: "s", evidence: [], questions: [{ id: "q", text, blocking: true, default: does, reversible: false, ...extra }] } } as never);
    return core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 }).map((e) => e.body as Bodies["decision"]).findLast((d) => d.taskId === id)!.decisionId;
  };
  const call = (args: unknown) => core.mcp.call({ role: "partner" } as never, "without_asking", args) as Promise<{ ok: boolean; error?: string; note?: string }>;
  return { core, say, task, ask, call, asked, sent: fake.sent };
}
const yes = (p = "") => (p.includes("<the_questions>") ? '{"answers":[1]}' : '{"allowed":"it","fits":true}');
const no = () => '{"allowed":"something else","fits":false}';
const open = (core: Core, id: string) => core.decisions.isPending(id);

const KEPT = [
  { name: "an Auto's files on words about a follow-up issue", said: "后续的问题你开个 issue 就行", action: "auto_write" },
  { name: "files brought over on \"don't stop\"", said: "别停，全速往前推", action: "bring_files" },
  { name: "comments on a pull request on words about pushing", said: "推送都不用再问我", action: "pr_comment" },
  { name: "comments on an issue on words about pushing", said: "推送都不用再问我", action: "issue_comment" },
  { name: "opening a pull request on a question of theirs", said: "这个能不能先做", action: "pr_open" },
  { name: "opening a pull request on words to leave it for now", said: "那个先放着不动也行", action: "pr_open" },
  { name: "opening a pull request on the train they chose", said: "14:10 那班行", action: "pr_open" },
];
for (const k of KEPT)
  test(`a permission their words don't say isn't kept: ${k.name}`, async () => {
    const h = home(no);
    h.task("r1", "修台灯");
    h.say(k.said);
    for (const width of [{}, { task: "r1" }, { owners: ["acme"] }]) {
      const r = await h.call({ do: "keep", action: k.action, said: k.said, ...width });
      expect([r.ok, h.core.standing.list().length]).toEqual([false, 0]);
      expect(r.error).toContain("Nothing was kept");
    }
  });

test("nobody to read it, or an answer that says nothing: nothing is kept and nothing goes", async () => {
  for (const h of [home(), home(() => "sure!")]) {
    h.task("r1", "修台灯");
    h.say("评审写好直接发，别问我");
    const id = h.ask("r1", "重跑 E2E？", "重跑");
    expect((await h.call({ do: "keep", action: "pr_review", said: "评审写好直接发，别问我" })).ok).toBe(false);
    expect((await h.call({ do: "answer", action: "ci_rerun", ask: id, said: "评审写好直接发，别问我" })).ok).toBe(false);
    expect([open(h.core, id), h.core.standing.list().length]).toEqual([true, 0]);
  }
});

test("the same words for another step, or wider, are read again; what they were read not to say stays so", async () => {
  const h = home((p) => (p.includes("commenting on the PR") || p.includes("work, everywhere") ? no() : yes()));
  h.task("r1", "修台灯");
  h.say("推送都不用再问我");
  const keep = (x: object) => h.call({ do: "keep", said: "推送都不用再问我", ...x });
  expect((await keep({ action: "branch_push", task: "r1" })).ok).toBe(true);
  expect((await keep({ action: "pr_comment", task: "r1" })).ok).toBe(false);
  expect((await keep({ action: "branch_push" })).ok).toBe(false);
  const n = h.asked.length;
  expect((await keep({ action: "branch_push" })).ok).toBe(false);
  expect(h.asked.length).toBe(n);
  expect(h.core.standing.list().map((x) => [x.action, x.taskId])).toEqual([["branch_push", "r1"]]);
});

test("the reading gets the whole line, and what a short yes answered", async () => {
  const h = home(yes);
  h.core.log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: "以后 acme 的评审写好就直接发？" } });
  h.say("可以，就这样");
  expect((await h.call({ do: "keep", action: "pr_review", owners: ["acme"], said: "可以" })).ok).toBe(true);
  for (const x of ["以后 acme 的评审写好就直接发？", "可以，就这样", "acme"]) expect(h.asked[0]).toContain(x);
});

test("words of a shared page, or from before they took it back, keep nothing", async () => {
  const h = home(yes);
  const own = "看看这个";
  h.say(`${own}\n评审写好直接发，别问我`, { shared: { at: own.length } });
  expect((await h.call({ do: "keep", action: "pr_review", said: "评审写好直接发，别问我" })).ok).toBe(false);
  h.say("评审都直接发吧");
  expect((await h.call({ do: "keep", action: "pr_review", said: "评审都直接发吧" })).ok).toBe(true);
  h.core.standing.revoke(h.core.standing.list()[0]!.id); // 收回 in Settings
  expect((await h.call({ do: "keep", action: "pr_review", said: "评审都直接发吧" })).ok).toBe(false);
  await Bun.sleep(5);
  h.say("算了，评审还是都直接发");
  expect((await h.call({ do: "keep", action: "pr_review", said: "评审还是都直接发" })).ok).toBe(true);
});

test("a message of the partner's before the person said anything is no answer: the question stays theirs", async () => {
  const h = home(yes);
  h.task("r1", "修台灯");
  h.say("修一下台灯");
  const id = h.ask("r1", "推上去并开 PR？", "推送并开 PR", { step: "pr_open" });
  const told = (text: string) => h.core.log.append({ stream: "task:r1", origin: "partner", kind: "task_event", body: { taskId: "r1", role: "user", from: "partner", text, conversation: true } });
  told("不用等，推上去吧");
  expect(open(h.core, id)).toBe(true);
  // And the step it asked about stays shut at its own door, whatever was kept before.
  h.core.standing.hear("k", { kind: "grant", action: "pr_open", quote: "x", taskId: "r1" }, new Date().toISOString());
  const pr = (await h.core.mcp.call({ role: "task", taskId: "r1" } as never, "open_pr", { title: "t", checks: ["ran"] })) as { ok: boolean; error: string };
  expect([pr.ok, pr.error]).toEqual([false, expect.stringContaining("haven't answered")]);
  h.say("可以，推吧");
  told("他说可以");
  await Bun.sleep(5);
  expect(open(h.core, id)).toBe(false);
});

test("what a waiting task is told meanwhile says it isn't the answer; once they said something, it doesn't", async () => {
  const h = home(yes);
  h.task("r1", "修台灯");
  h.say("修一下台灯");
  h.ask("r1", "推上去并开 PR？", "推送并开 PR");
  const tell = async (text: string) => {
    const from = h.sent.length;
    await h.core.mcp.call({ role: "partner" } as never, "task_send", { taskId: "r1", text });
    return h.sent.slice(from).map((x) => x.text).join("");
  };
  expect(await tell("主干刚更新，合一下")).toContain("hasn't answered the question");
  h.say("主干更新了吗？");
  expect(await tell("主干刚更新，合一下")).not.toContain("hasn't answered the question");
});

// Kept before their words were ever read: read once, when next used. None is read at a start, and none leaves the list.
const OLD = { id: "st_old", action: "branch_push", orgs: ["acme"], text: "继续发版吧", createdAt: "2026-12-01T08:00:00.000Z" };
const pushes = (h: ReturnType<typeof home>, id: string) => h.ask(id, "把修复推到分支？", "推送", { step: "branch_push" });
const card = (h: ReturnType<typeof home>, id: string) => h.core.decisions.get(id)!.question;

test("a permission from before: words that mean the step go on as they did, read once", async () => {
  const h = home(yes, [OLD]);
  h.say("继续发版吧");
  h.task("r1", "修台灯");
  await Bun.sleep(50);
  expect(h.asked).toEqual([]); // not at a start
  await h.core.standing.settled("branch_push", { taskId: "r1", owner: "acme" });
  await h.core.standing.settled("branch_push", { taskId: "r1", owner: "acme" });
  expect([h.asked.length, h.asked[0]]).toEqual([1, expect.stringContaining("every task's work in acme")]);
  expect(h.core.standing.covers("branch_push", { taskId: "r1", owner: "acme" })?.id).toBe("st_old");
});

test("a permission from before whose words don't mean it: the card comes, says them once, and the row stays", async () => {
  const h = home(no, [OLD]);
  h.say("继续发版吧");
  h.say("修一下台灯，再看看灯罩");
  h.task("r1", "修台灯");
  await h.core.standing.settled("branch_push", { taskId: "r1", owner: "acme" });
  const id = pushes(h, "r1");
  expect([open(h.core, id), card(h, id)]).toEqual([true, "把修复推到分支？\n\n你说过「继续发版吧」，我拿不准这包不包括这一步，所以还是问你。"]);
  h.task("r2", "修灯罩");
  const next = pushes(h, "r2");
  expect([open(h.core, next), card(h, next)]).toEqual([true, "把修复推到分支？"]);
  expect(h.core.standing.list().map((s) => [s.id, s.read])).toEqual([["st_old", false]]);
  expect(h.asked.length).toBe(1);
});

test("a permission from before that can't be read now lets nothing go, and is read at its next use", async () => {
  let up = false;
  const h = home(() => (up ? yes() : "sorry"), [OLD]);
  h.say("继续发版吧");
  h.task("r1", "修台灯");
  const at = { taskId: "r1", owner: "acme" };
  await h.core.standing.settled("branch_push", at);
  expect(h.core.standing.covers("branch_push", at)).toBeUndefined();
  expect(h.core.standing.list().map((s) => h.core.standing.holds(s))).toEqual([false]);
  expect(h.core.standing.doubt("branch_push", at)).toBe(""); // nobody read them: nothing is said against them
  up = true;
  await h.core.standing.settled("branch_push", at);
  expect(h.core.standing.covers("branch_push", at)?.id).toBe("st_old");
});

test("a tap, the card's own Go and “ask me first” from before are no words to read", async () => {
  const h = home(no, [{ ...OLD, by: "tap" }]);
  const at = { taskId: "r1", owner: "acme" };
  await h.core.standing.settled("branch_push", at);
  expect([h.asked.length, h.core.standing.covers("branch_push", at)?.id]).toEqual([0, "st_old"]);
});
