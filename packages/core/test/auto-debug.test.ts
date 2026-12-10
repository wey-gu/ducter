// D946 (design/auto-debug.md): debug an Auto from where it stopped. Fakes only: the fake GitHub
// world, a fake runner, the channel rig (fake Slack); never the network, never the real Mem.
//   Phase 1: a run that stops or asks names WHICH gate or rule, code's own gates by code, a rule the
//            task named with a link code built (only for a path that exists at the applied commit).
//   Phase 2: a rule change is one pull request through Ducter's own writer, its card showing the edit;
//            the owner's words in the thread count only when the thread marks them as theirs.
//   Phase 4: the applied file or a policy document it names changes while a run is live: the run is
//            told once (the commit, what changed, read at that commit), its thread hears one line.
import { afterEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bodies, Helper, KeepBody, LogEvent, TaskCard } from "@ducter/protocol";
import { autoStopLine, changedSections, quoteLine, rulePathCandidates, type AutoStop } from "@ducter/protocol/src/auto-stop.ts";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import type { HandoffBody } from "@ducter/protocol/src/handoff.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";
import { createAutoGit } from "../src/auto-git.ts";
import { ghSpecReader } from "../src/keep-specs.ts";
import { ownerSaidInThread, refMatches } from "../src/auto-stop.ts";
import { createChannelBind, type ChannelBind } from "../src/channel-bind.ts";
import { createChannelDoor, type ChannelDoor } from "../src/channel-door.ts";
import { createHandoffs, type Handoffs } from "../src/handoffs.ts";
import { autoRunBrief } from "../../runner/src/brief.ts";
import { normalizeReport } from "../../runner/src/tools.ts";
import { channelRig, waitFor } from "./channels-rig.ts";
import { fakeGitHubWorld } from "./fixtures/fake-github.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const REPO = "acme/flow";
const PATH = "auto/mem-release.md";
const POLICY = "release/policy.md";
const START = Date.parse("2026-12-09T09:00:00Z");
const BRANCH = "nowledge-co/mem refs/heads/release/*";
const TAGS = "nowledge-co/mem refs/tags/v*-rc*";

const fileWith = (push: string[], words = "Each request in #release is one release: plan it in the thread, and cut it once an approver says ok.") => `---
auto: 1
title: Mem release
owner: wey-gu
task: each-item
runs-on: wey-gu
inbox: mem-release
policy: ${POLICY}
ducter:
  agent: codex
  push:
${push.map((p) => `    - ${p}`).join("\n")}
---

${words}
`;
const POLICY_TEXT = `# Release policy

## Approvals

Only cut a GA after an approver says ok in the thread.

## Tags

Never retag a version that already shipped.
`;

function boot(dir: string, github: ReturnType<typeof fakeGitHubWorld>, clock: FakeClock, sends: { taskId: string; text: string; mode?: string; from?: string }[]) {
  writeFileSync(join(dir, "device-name"), "hel");
  const specGit = createAutoGit({ gh: github.gh, clock });
  const core = startCore({
    dataDir: dir,
    port: 0,
    batchMs: 5,
    clock,
    keeps: { endAsk: async () => ({ none: true }), specRead: ghSpecReader(github.gh), specGit, specEveryMs: 3_600_000 },
    deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [{ harness: "codex", installed: true, loggedIn: true }], kind: async () => "laptop" },
  });
  core.setPartner({ onTrigger: () => {} });
  core.setRunner({
    harness: { start: async () => ({}) as never, available: async () => [] },
    async openTask(input: Parameters<Runner["openTask"]>[0]): Promise<TaskCard> {
      const taskId = "other";
      core.log.append({ stream: `task:${taskId}`, origin: "system", kind: "task_open", body: { taskId, title: input.title, project: "", place: { kind: "none", device: "local" }, harness: input.harness ?? "codex", brief: input.brief } });
      return core.tasks.get(taskId)!;
    },
    send: async (taskId: string, text: string, mode?: string, from?: string) => (sends.push({ taskId, text, mode, from }), { delivered: "steered" as const }),
    interrupt: async () => {},
    drop: async () => {},
  } as unknown as Runner);
  return core;
}

type C = ReturnType<typeof boot>;
const flush = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};
const decisions = (core: C) => core.log.read({ stream: "channel", kinds: ["decision"], limit: 500 }).map((e) => e.body as Bodies["decision"]);
const answer = (core: C, decisionId: string, option: "go" | "hold") => core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId, option, by: "user" } } as never);
const report = (over: Partial<Bodies["report"]>): Bodies["report"] => ({ taskId: "item1", state: "needs_input", summary: "", questions: [], evidence: [], ...over });

async function started() {
  const t = tempDir();
  stops.push(t.cleanup);
  const clock = new FakeClock(START);
  const github = fakeGitHubWorld({ repo: REPO, now: () => clock.now() });
  const sends: { taskId: string; text: string; mode?: string; from?: string }[] = [];
  const core = boot(t.dir, github, clock, sends);
  stops.push(() => core.stop());
  core.standing.tap("auto_write", [REPO], new Date(START).toISOString(), "Allow", { quiet: true });
  github.write(POLICY, POLICY_TEXT, "wey-gu");
  github.write(PATH, fileWith([BRANCH]), "wey-gu");
  const r = await core.keepSpecs!.apply(REPO, { go: true, head: github.head(), terminal: true });
  expect(r.ok).toBe(true);
  answer(core, decisions(core).find((d) => d.question.startsWith("Start"))!.decisionId, "go");
  await flush();
  const k = core.keeps!.all().find((x) => x.title === "Mem release") as KeepBody;
  // The Auto's own run is "item1", live; every other task is not its.
  const keeps = core.keeps!;
  const ofTask = keeps.ofTask.bind(keeps);
  keeps.ofTask = (taskId: string) => (taskId === "item1" ? { id: k.keepId, name: k.title } : ofTask(taskId));
  core.log.append({ stream: "task:item1", origin: "system", kind: "task_open", body: { taskId: "item1", title: "发个 rc", project: "", place: { kind: "none", device: "local" }, harness: "codex", brief: "x" } });
  core.tasks.setState("item1", "working", "hot");
  return { core, github, k, sends, clock };
}

// ---------- the words and paths (protocol) ----------

test("the stop's line is one sentence a person reads, in both languages: no stacked labels, line numbers or field syntax", () => {
  const base = { keepId: "k", title: "Mem release" };
  expect(autoStopLine({ ...base, kind: "push_gate", ref: "refs/heads/hotfix/0.10.133-mac" }, "zh")).toBe("卡在 Ducter 的推送关卡：Auto 文件的 push 里没有 hotfix/0.10.133-mac");
  expect(autoStopLine({ ...base, kind: "push_gate", ref: "refs/heads/hotfix/0.10.133-mac" }, "en")).toBe("Stopped at Ducter's push gate: hotfix/0.10.133-mac isn't in the Auto file's push list");
  expect(autoStopLine({ ...base, kind: "widening", commit: "abcdef1234", owner: "wey-gu" }, "en")).toBe("Stopped at a change not yet in effect: the Auto file added this at abcdef1, still waiting for wey-gu to say yes");
  const rule = { ...base, kind: "rule" as const, file: POLICY, section: "§Approvals", line: 5, quote: "Only cut a GA after an approver says ok" };
  expect(autoStopLine(rule, "zh")).toBe(`卡在 ${POLICY} 的 Approvals 一节：「Only cut a GA after an approver says ok」`);
  expect(autoStopLine(rule, "en")).toBe(`Stopped at ${POLICY}, Approvals: “Only cut a GA after an approver says ok”`);
  expect(autoStopLine({ ...base, kind: "rule", file: POLICY, quote: "x" }, "en")).toBe(`Stopped at ${POLICY}: “x”`);
  expect(autoStopLine({ ...base, kind: "check", check: "mobile_promotion" }, "en")).toBe("Stopped at an outside check: mobile_promotion refused");
  for (const lang of ["zh", "en"]) for (const s of [rule, { ...base, kind: "push_gate" as const }]) expect(autoStopLine(s, lang)).not.toMatch(/§|L5|ducter: push|：.*：|: .*: /);
});

test("a path the file names resolves from its folder first, then the root; never above the root", () => {
  expect(rulePathCandidates("auto/mem-release.md", "release/policy.md")).toEqual(["auto/release/policy.md", "release/policy.md"]);
  expect(rulePathCandidates("auto/mem-release.md", "../release/policy.md")).toEqual(["release/policy.md"]);
  expect(rulePathCandidates("auto/mem-release.md", "/release/policy.md")).toEqual(["release/policy.md"]);
  expect(rulePathCandidates("x.md", "../../etc/passwd")).toEqual([]);
  expect(quoteLine(POLICY_TEXT, "only cut a GA  after an approver")).toBe(5);
  expect(quoteLine(POLICY_TEXT, "nothing like this")).toBeUndefined();
});

test("the sections a change touched come from the diff, by their headings", () => {
  expect(changedSections(POLICY_TEXT, POLICY_TEXT.replace("approver says ok", "approver and QA say ok"))).toEqual(["Approvals"]);
  expect(changedSections(POLICY_TEXT, `${POLICY_TEXT}\n## Hotfixes\n\nA hotfix branch may be pushed.\n`)).toEqual(["Hotfixes"]);
  expect(changedSections(POLICY_TEXT, POLICY_TEXT)).toEqual([]);
  expect(refMatches("refs/heads/release/*", "refs/heads/release/0.10")).toBe(true);
  expect(refMatches("refs/heads/release/*", "refs/heads/release/a/b")).toBe(false);
});

test("the task's own word on a rule or check is bounded, and a check's link is https only", () => {
  const r = normalizeReport("t", { state: "blocked", summary: "x", rule: { file: POLICY, quote: "q".repeat(400), line: 5 }, check: { name: "mobile_promotion", url: "http://ci.example/run/1" }, stop: { kind: "push_gate" } });
  expect(r.rule!.quote.length).toBe(160);
  expect(r.check).toEqual({ name: "mobile_promotion" });
  // The stop is Ducter's alone: a task can't set it.
  expect(r.stop).toBeUndefined();
});

test("an Auto's run's brief: its rules read at the applied commit, and how it names what stops it", () => {
  const b = autoRunBrief({ title: "Mem release", repo: REPO, files: [PATH, POLICY], commit: "c0ffee" });
  expect(b).toContain("at commit `c0ffee`");
  expect(b).toContain(`gh api "repos/${REPO}/contents/${PATH}?ref=c0ffee"`);
  expect(b).toContain("never from a working copy");
  expect(b).toContain("pass `rule` in report_to_main");
  expect(b).toContain("`rule_change`");
  // D957: a rule change is whole, and what it stops is stopped where it lives.
  expect(b).toContain("goes in `also`");
  expect(b).toContain("stopped where it lives");
});

// ---------- phase 1: why it stopped ----------

test("Ducter's push gate is named by code, with the Auto's file at the applied commit", async () => {
  const { core, k } = await started();
  const b = core.keeps!.get(k.keepId)!.spec!;
  const s = (await core.autoStop!("item1", report({ questions: [{ id: "p", text: "推送 hotfix？", blocking: true, reversible: false, step: "branch_push" }] })))!;
  expect(s).toMatchObject({ kind: "push_gate", keepId: k.keepId, repo: REPO, file: PATH, commit: b.commit, owner: "wey-gu" });
  const line = fileWith([BRANCH]).split("\n").findIndex((l) => l.includes("push:")) + 1;
  expect(s.link).toBe(`https://github.com/${REPO}/blob/${b.commit}/${PATH}#L${line}`);
  // A task that isn't an Auto's run has no stop.
  expect(await core.autoStop!("other", report({ taskId: "other", questions: [{ id: "p", text: "x", blocking: true, reversible: false, step: "branch_push" }] }))).toBeUndefined();
  // The PR gate is its own.
  expect((await core.autoStop!("item1", report({ questions: [{ id: "p", text: "开 PR？", blocking: true, reversible: false, step: "pr_open" }] })))!.kind).toBe("pr_gate");
});

test("a push the file adds in a commit still waiting for the owner's Go is named as that widening", async () => {
  const { core, github, k } = await started();
  const waiting = github.write(PATH, fileWith([BRANCH, TAGS]), "wey-gu");
  expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("asked");
  const s = (await core.autoStop!("item1", report({ questions: [{ id: "p", text: "推 tag？", blocking: true, reversible: false, step: "branch_push" }] })))!;
  expect(s).toMatchObject({ kind: "widening", quote: TAGS, commit: waiting, owner: "wey-gu" });
  expect(s.link).toStartWith(`https://github.com/${REPO}/blob/${waiting}/${PATH}#L`);
});

test("a rule the task names gets a link only when that path exists at the applied commit; the line comes from its quote", async () => {
  const { core, k } = await started();
  const b = core.keeps!.get(k.keepId)!.spec!;
  const s = (await core.autoStop!("item1", report({ state: "blocked", rule: { file: POLICY, section: "Approvals", quote: "Only cut a GA after an approver says ok" } })))!;
  expect(s).toMatchObject({ kind: "rule", file: POLICY, line: 5, commit: b.commit, link: `https://github.com/${REPO}/blob/${b.commit}/${POLICY}#L5` });
  // A path that isn't there: the task's words stand, no link (never a model-made URL).
  const gone = (await core.autoStop!("item1", report({ state: "blocked", rule: { file: "release/nope.md", quote: "whatever it said" } })))!;
  expect(gone).toMatchObject({ kind: "rule", file: "release/nope.md" });
  expect(gone.link).toBeUndefined();
  // An outside check keeps its run's page.
  expect(await core.autoStop!("item1", report({ state: "blocked", check: { name: "mobile_promotion", url: "https://ci.example/run/7" } }))).toMatchObject({ kind: "check", check: "mobile_promotion", link: "https://ci.example/run/7" });
});

test("the stop rides on the question's card", async () => {
  const { core, k } = await started();
  const stop: AutoStop = { kind: "rule", keepId: k.keepId, title: k.title, file: POLICY, quote: "Only cut a GA" };
  core.log.append({ stream: "task:item1", origin: "task", kind: "report", body: report({ summary: "等批准", questions: [{ id: "q", text: "可以发 GA 吗？", blocking: true, reversible: false }], stop }) } as never);
  await flush();
  expect(decisions(core).find((d) => d.taskId === "item1")?.stop).toEqual(stop);
});

// ---------- phase 2: change this rule ----------

test("a rule change opens one pull request through Ducter's own writer, with its card; Close closes it", async () => {
  const { core, github, k } = await started();
  const mainBefore = github.head();
  const r = await core.keepSpecs!.proposeRule(k.keepId, { file: POLICY, find: "an approver says ok", replace: "an approver and QA say ok", said: "以后 GA 要审批人和 QA 都点头" });
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.file).toBe(POLICY);
  // Never the default branch: main is untouched; the change is on Ducter's own branch.
  expect(github.head()).toBe(mainBefore);
  expect(github.fileAt(POLICY, "auto/mem-release-rule")).toContain("an approver and QA say ok");
  const pr = github.pulls.get(r.pr)!;
  expect(pr).toMatchObject({ branch: "auto/mem-release-rule", state: "open" });
  const card = decisions(core).find((d) => d.decisionId === r.decisionId)!;
  expect(card.rulePr).toMatchObject({ file: POLICY, find: "an approver says ok", replace: "an approver and QA say ok", said: "以后 GA 要审批人和 QA 都点头", pr: r.pr, url: `https://github.com/${REPO}/pull/${r.pr}` });
  expect(card.defaultOption).toBe("hold");
  expect(card.defaultAt).toBeUndefined();
  answer(core, r.decisionId, "hold");
  await flush();
  expect(github.pulls.get(r.pr)!.state).toBe("closed");
});

test("a rule change is refused when it isn't the Auto's own rule files, the text isn't there once, or the file wouldn't read", async () => {
  const { core, k } = await started();
  expect(await core.keepSpecs!.proposeRule(k.keepId, { file: "README.md", find: "a", replace: "b", said: "x" })).toMatchObject({ ok: false });
  const missing = await core.keepSpecs!.proposeRule(k.keepId, { file: POLICY, find: "not in it", replace: "b", said: "x" });
  expect(missing).toMatchObject({ ok: false });
  expect((missing as { current?: string }).current).toContain("# Release policy");
  expect(await core.keepSpecs!.proposeRule(k.keepId, { file: POLICY, find: "##", replace: "#", said: "x" })).toMatchObject({ ok: false });
  expect(await core.keepSpecs!.proposeRule(k.keepId, { file: PATH, find: "title: Mem release\n", replace: "", said: "x" })).toMatchObject({ ok: false });
  expect(await core.keepSpecs!.proposeRule(k.keepId, { file: POLICY, find: "ok", replace: "ok!", said: "  " })).toMatchObject({ ok: false });
});

test("D957: one rule change carries every edit it needs, in its files or one they link to (a table's moves), as one pull request", async () => {
  const { core, github, k } = await started();
  const TABLE = "auto/tables/releases.md";
  github.write(POLICY, `${POLICY_TEXT}\nThe rows are in [releases](../${TABLE}).\n`, "wey-gu");
  github.write(TABLE, "```csv moves\nfrom,to,by\nplanned,preparing,release-approver\n```\n", "wey-gu");
  github.write("auto/tables/people.md", "# People\n", "wey-gu");
  const said = "暂停了的版本，审批人点头就接着切下一个 rc";
  const r = await core.keepSpecs!.proposeRule(k.keepId, {
    file: POLICY,
    find: "Never retag a version that already shipped.",
    replace: "Never retag a version that already shipped. A withheld rc recovers at its next rc on an approver's yes.",
    said,
    also: [{ file: TABLE, find: "planned,preparing,release-approver\n", replace: "planned,preparing,release-approver\nwithheld,preparing,release-approver\n" }],
  });
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  // Both edits on Ducter's own branch, one pull request; the card shows each.
  expect(github.fileAt(POLICY, "auto/mem-release-rule")).toContain("recovers at its next rc");
  expect(github.fileAt(TABLE, "auto/mem-release-rule")).toContain("withheld,preparing,release-approver");
  const card = decisions(core).find((d) => d.decisionId === r.decisionId)!;
  expect(card.rulePr!.also).toEqual([{ file: TABLE, find: "planned,preparing,release-approver\n", replace: "planned,preparing,release-approver\nwithheld,preparing,release-approver\n" }]);
  // A file no rule file links to stays out of reach, and one edit that doesn't land opens nothing.
  const before = github.pulls.size;
  expect(await core.keepSpecs!.proposeRule(k.keepId, { file: POLICY, find: "Approvals", replace: "Approval", said, also: [{ file: "auto/tables/people.md", find: "# People", replace: "# Roles" }] })).toMatchObject({ ok: false });
  expect(await core.keepSpecs!.proposeRule(k.keepId, { file: POLICY, find: "Approvals", replace: "Approval", said, also: [{ file: TABLE, find: "not there", replace: "x" }] })).toMatchObject({ ok: false });
  expect(github.pulls.size).toBe(before);
});

test("D957: the run's rule_change carries its other edits, bounded; a malformed one drops the change", () => {
  const base = { said: "以后这样", file: POLICY, find: "a", replace: "b" };
  const ok = normalizeReport("t", { state: "progress", summary: "x", rule_change: { ...base, also: [{ file: "auto/tables/releases.md", find: "c", replace: "d" }] } });
  expect(ok.ruleChange!.also).toEqual([{ file: "auto/tables/releases.md", find: "c", replace: "d" }]);
  expect(normalizeReport("t", { state: "progress", summary: "x", rule_change: { ...base, also: [{ file: "x.md" }] } }).ruleChange).toBeUndefined();
  const many = normalizeReport("t", { state: "progress", summary: "x", rule_change: { ...base, also: Array.from({ length: 9 }, (_, i) => ({ file: `f${i}.md`, find: "c", replace: "d" })) } });
  expect(many.ruleChange!.also).toHaveLength(5);
});

test("a merged rule pull request settles its card by itself", async () => {
  const { core, github, k } = await started();
  const r = await core.keepSpecs!.proposeRule(k.keepId, { file: POLICY, find: "Never retag", replace: "Never move", said: "tag 一律不许动" });
  if (!r.ok) throw new Error(r.error);
  github.merge(r.pr);
  await core.keepSpecs!.reconcile(k.keepId);
  await flush();
  const done = core.log.read({ stream: "channel", kinds: ["decision_resolved"], limit: 200 }).map((e) => e.body as Bodies["decision_resolved"]);
  expect(done.find((x) => x.decisionId === r.decisionId)).toMatchObject({ by: "ended" });
});

test("the thread's own words count only when the thread marks them as the owner's", () => {
  const ev = (over: Partial<Bodies["bridge_msg"]>) => ({ body: { direction: "in", messageId: "m", from: "x", agent: "x", text: "Siwei 在 #release：以后 hotfix 分支可以直接推\n\n```json\n{\"text\": \"以后 hotfix 分支可以直接推\"}\n```", sentAt: "", taskId: "item1", binding: { conversation: "c", kind: "follow-up", via: { kind: "slack", channel: "#release", thread: "t" }, who: "Siwei", whoId: "U1" }, ...over } });
  expect(ownerSaidInThread([ev({})], "item1", "以后 hotfix 分支可以直接推")).toBe(false);
  const owned = ev({ binding: { conversation: "c", kind: "follow-up", via: { kind: "slack", channel: "#release", thread: "t" }, who: "Siwei", whoId: "U1", owner: true } });
  expect(ownerSaidInThread([owned], "item1", "以后 hotfix 分支可以直接推")).toBe(true);
  expect(ownerSaidInThread([owned], "item2", "以后 hotfix 分支可以直接推")).toBe(false);
  expect(ownerSaidInThread([owned], "item1", "以后 main 也可以直接推")).toBe(false);
});

test("the run's relayed rule is refused unless its words are the owner's in its thread", async () => {
  const { core } = await started();
  const said = await core.autoRuleChange!("item1", { said: "以后 hotfix 分支可以直接推", file: PATH, find: BRANCH, replace: `${BRANCH}\n    - nowledge-co/mem refs/heads/hotfix/*` });
  expect(said).toStartWith("Not opened: those words aren't the owner's own");
});

// ---------- phase 4: the running run uses it ----------

test("a policy document that changes while a run is live: the run is told once, at the commit, before its next step", async () => {
  const { core, github, k, sends } = await started();
  // The first look only records each document's blob.
  await core.keepSpecs!.reconcile(k.keepId);
  expect(sends).toHaveLength(0);
  const at = github.write(POLICY, POLICY_TEXT.replace("approver says ok", "approver and QA say ok"), "wey-gu");
  await core.keepSpecs!.reconcile(k.keepId);
  await flush();
  expect(sends).toHaveLength(1);
  expect(sends[0]).toMatchObject({ taskId: "item1", mode: "steer", from: "ducter" });
  expect(sends[0]!.text).toContain(`Your Auto's rules changed at ${at.slice(0, 7)}: ${POLICY}.`);
  expect(sends[0]!.text).toContain(`?ref=${at}`);
  // Once: the same change is never said again; a run that isn't live hears nothing.
  await core.keepSpecs!.reconcile(k.keepId);
  expect(sends).toHaveLength(1);
});

test("a newer Auto file applied while a run is live: told with its sections; a widening first waits for the owner's Go", async () => {
  const { core, github, k, sends } = await started();
  await core.keepSpecs!.reconcile(k.keepId);
  github.write(PATH, fileWith([BRANCH, TAGS]), "wey-gu");
  expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("asked");
  // Not before the Go.
  expect(sends).toHaveLength(0);
  const ask = decisions(core).filter((d) => d.keep?.id === k.keepId).at(-1)!;
  answer(core, ask.decisionId, "go");
  await flush();
  expect(sends).toHaveLength(1);
  expect(sends[0]!.text).toContain("ducter: push");
});

// ---------- the thread: what stopped it, a PR opened, the rules changed ----------

const RELEASE = "C0RELEASE";
const CHANNELS_MD = `| Channel | Channel id | Feeds inbox | Auto |
|---|---|---|---|
| #release | \`${RELEASE}\` | \`mem-release\` | \`auto/mem-release.md\` |
`;

test("in the thread: what stopped it with its link, a rule's pull request, and the rules changed", async () => {
  const rig = channelRig({ slackChannels: { [RELEASE]: "release" }, slackNames: { UKAI00001: "Kai" } });
  const helper: Helper = { id: "h_rel", name: "mem-release", about: "Cut a release.", brief: "Each request in #release is one release.", persona: "default", agentId: "a1", state: "on", createdAt: "2026-12-08T00:00:00Z", mem: "ready" };
  const handoffs: Handoffs = createHandoffs({ log: rig.log, helper: (id) => (id === helper.id ? helper : undefined), now: () => rig.clock.now() });
  let bind: ChannelBind | undefined;
  const door: ChannelDoor = createChannelDoor({
    log: rig.log,
    now: () => rig.clock.now(),
    lang: () => "zh",
    helper: (id) => (id === helper.id ? helper : undefined),
    runner: () => ({ openTask: async () => ({ taskId: "t_rel1" }) }),
    handoffs: () => handoffs,
    post: (id, text) => bind!.reply(id, text),
    owner: () => "wey-gu",
  });
  bind = createChannelBind({
    self: (svc) => rig.hub.linkedId(svc),
    dataDir: rig.dir,
    log: rig.log,
    now: () => 1_700_000_000_000,
    lang: () => "zh",
    handoffs,
    local: (inbox) => (inbox === "mem-release" ? { helper: helper.id, title: "mem-release", owner: "wey-gu", about: helper.about } : undefined),
    tellTask: async () => true,
    atWork: () => true,
    post: (chat, text, thread, as) => rig.hub.postAs("slack", chat, text, thread, as),
    chatName: (chat) => rig.hub.chatName("slack", chat),
    judge: async () => "work",
    door,
  });
  bind.load({ repo: REPO, commit: "abc123", channels: CHANNELS_MD, autos: [] });
  rig.hub.setBinding(bind);
  stops.push(() => rig.stop(), () => door.stop());
  await rig.linked("slack");
  const OWNER = rig.hub.linkedId("slack")!;
  const posts = () => rig.sl.sent("chat.postMessage").filter((p) => p.channel === RELEASE);
  const root = rig.sl.inChannel("UKAI00001", "<@UBOT> 发个 0.10.133 的 rc", {}, RELEASE);
  await waitFor(() => posts().length === 1);

  const LINK = `https://github.com/${REPO}/blob/c0ffee/${POLICY}#L5`;
  const stop: AutoStop = { kind: "rule", keepId: "k1", title: "Mem release", repo: REPO, file: POLICY, section: "Approvals", line: 5, quote: "Only cut a GA after an approver says ok", commit: "c0ffee", link: LINK };
  rig.log.append({ stream: "task:t_rel1", origin: "task", kind: "report", body: { taskId: "t_rel1", state: "blocked", summary: "还没有人批准 GA", questions: [], evidence: [], stop } } as never) as LogEvent<"report">;
  await waitFor(() => posts().length === 2);
  expect(posts().at(-1)).toMatchObject({ thread_ts: root, text: `先停在这儿：还没有人批准 GA\n卡在 ${POLICY} 的 Approvals 一节：「Only cut a GA after an approver says ok」\n${LINK}` });

  // The owner's own words in the thread are marked as theirs on the Log (D939 G), and count.
  rig.sl.inChannel(OWNER, "以后 GA 要审批人和 QA 都点头", { thread_ts: root }, RELEASE);
  await waitFor(() => rig.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 200 }).some((e) => (e.body as Bodies["bridge_msg"]).binding?.owner));
  const first = (handoffs.all().find((h) => h.taskId === "t_rel1") as HandoffBody | undefined)?.messageId;
  expect(ownerSaidInThread(rig.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 200 }), "t_rel1", "以后 GA 要审批人和 QA 都点头", first)).toBe(true);
  expect(ownerSaidInThread(rig.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 200 }), "t_rel1", "发个 0.10.133 的 rc", first)).toBe(false);

  expect(await door.say("t_rel1", { kind: "rulePr", url: `https://github.com/${REPO}/pull/41`, owner: "wey-gu" })).toBe(true);
  expect(posts().at(-1)).toMatchObject({ thread_ts: root, text: `提了一个改规则的 PR：https://github.com/${REPO}/pull/41，wey-gu 合并之后才照新的来。` });
  expect(await door.say("t_rel1", { kind: "rulesChanged", what: [POLICY, "§ Approvals"] })).toBe(true);
  expect(posts().at(-1)).toMatchObject({ thread_ts: root, text: `规则改了：${POLICY}、§ Approvals，这次运行接着用新的。` });
  expect(await door.say("not-a-thread", { kind: "rulesChanged", what: ["x"] })).toBe(false);
});
