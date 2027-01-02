// D931 (B, C): hel's 「nowledge-co 自动 PR 评审」, a routine (rt_01ae95a83d) under
// Keep kp_16a8a15d65. Its rounds could never post: every run brief said "read only; send nothing
// out", the runs opened without needs.reviews (so no review_report, no REVIEW_GO), and the org-wide
// go to post reviews on nowledge-co (st_800f641b6a) never reached them; the author's sixteen
// corrections were kept for single rounds and died with each. A Ducter-paused review Keep turned
// every new review request into a 去 review offer card. Replayed with fakes: a fake gh, a fake clock,
// a stub runner; no model, no network.
import { afterEach, expect, test } from "bun:test";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Bodies, Runner, TaskCard } from "@ducter/protocol";
import { FakeClock } from "../src/clock.ts";
import { startCore, type Core } from "../src/core.ts";
import { openLog } from "../src/log.ts";
import { createReviewCover } from "../src/review-cover.ts";
import { openStanding, STANDING_FILE } from "../src/standing.ts";
import { renderTrigger } from "../../partner/src/render.ts";
import { fakeGh, type FakeIssue } from "./fake-gh-issues.ts";
import { tempDir, tick } from "./helpers.ts";

const NOW = Date.parse("2026-12-07T10:30:00Z");
const ORG_SAID = "我说了很多遍了， review 评审直接发，别问我确认";
const ROUND_SAID = "以后 review 直接发，别再问我";
const HEAD = "4aa1e8eaf4570000000000000000000000000000";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});
const flush = async () => {
  for (let i = 0; i < 30; i++) await tick();
};
const pr = (repo: string, number: number, title: string): FakeIssue => ({ repo, number, title, pr: true, assigned: false, review: true, author: "hawkingrei", updated: new Date(NOW - number).toISOString(), diff: "diff --git a/x b/x\n+x\n" });

function boot(dir?: string) {
  const t = dir ? { dir, cleanup: () => {} } : tempDir();
  const clock = new FakeClock(NOW);
  const gh = fakeGh([pr("nowledge-co/mem", 12223, "fix(sync): keep the cursor on conflict")], { login: "wey-gu" });
  const core: Core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5, clock, defaultDelayMs: 60_000, taskSources: { ghRun: gh.run, ghEnv: {}, home: join(t.dir, "home"), pollMs: 3_600_000, boundMs: 0, quietMs: 0, today: () => "2026-12-07", now: () => clock.now() } });
  stops.push(t.cleanup, () => core.stop());
  core.settings.set({ language: "zh" });
  core.setPartner({ onTrigger: () => {} });
  const opened: { taskId: string; brief: string; needs?: { reviews?: boolean } }[] = [];
  let n = 0;
  const runner = {
    harness: { start: async () => { throw new Error("no model in this test"); }, available: async () => [] },
    async openTask(input: { title: string; brief: string; needs?: { reviews?: boolean } }): Promise<TaskCard> {
      const taskId = `round${++n}`;
      core.log.append({ stream: `task:${taskId}`, origin: "system", kind: "task_open", body: { taskId, title: input.title, project: "", place: { kind: "none", device: "local" }, harness: "codex", brief: input.brief, ...(input.needs ? { needs: input.needs } : {}) } });
      core.tasks.setState(taskId, "working", "hot");
      opened.push({ taskId, brief: input.brief, ...(input.needs ? { needs: input.needs } : {}) });
      return core.tasks.get(taskId)!;
    },
    send: async () => ({ delivered: "prompted" as const }),
    interrupt: async () => {},
    drop: async () => {},
  };
  core.setRunner(runner as unknown as Runner);
  return { core, clock, gh, opened, dir: t.dir };
}
type Boot = ReturnType<typeof boot>;

const partner = (b: Boot, tool: string, args: unknown) => b.core.mcp.call({ role: "partner" } as never, tool, args) as Promise<Record<string, unknown>>;
const reviewReport = (b: Boot, taskId: string, args: unknown) => b.core.mcp.call({ role: "task", taskId } as never, "review_report", args) as Promise<string>;
const writes = (b: Boot) => b.core.log.read({ stream: "channel", kinds: ["source_write"], limit: 100 }).map((e) => e.body as Bodies["source_write"]).filter((w) => w.state !== "sending");

/** The Keep as hel has it: an hourly review routine, a round run now. */
async function reviewKeep(b: Boot, reviews = true) {
  await b.core.taskSources.add("github");
  await b.core.taskSources.look();
  const r = await b.core.keeps!.make({ title: "nowledge-co 自动 PR 评审", said: "review loop 请帮我恢复", brief: "每小时看一次 nowledge-co 里请我评审的 PR，按 mem 的 review skill 仔细评审。", wake: { at: { kind: "time", every: "hours", hours: 1, time: "18:51", zone: "world", tz: "Asia/Shanghai" } }, ...(reviews ? { reviews: true } : {}) });
  if (!r.ok) throw new Error(r.error);
  const routineId = (r.keep.from as { routineId: string }).routineId;
  b.core.work.routines.runNow(routineId);
  await flush();
  return { keep: r.keep, routineId, round: b.opened.at(-1)! };
}

test("a review Keep's round opens as a review task; its brief names the go as the exception, never a bare 'send nothing out'", async () => {
  const b = boot();
  b.core.standing.hear("tool:org", { kind: "grant", action: "pr_review", orgs: ["nowledge-co"], quote: ORG_SAID }, new Date(NOW).toISOString(), 1);
  const { round } = await reviewKeep(b);
  expect(round.needs).toEqual({ reviews: true });
  expect(round.brief).toContain("对方说过 PR 评审不用问、直接发（nowledge-co 下的 PR");
  expect(round.brief).toContain(ORG_SAID);
  expect(round.brief).toContain("review_report");
  expect(round.brief).not.toContain("send nothing out");
  // Its goes carry the review permission, so the runner's brief says how reviews go.
  expect(b.core.goesFor!(round.taskId).map((s) => s.action)).toContain("pr_review");
});

test("a routine that isn't about reviews keeps its plain scope", async () => {
  const b = boot();
  b.core.standing.hear("tool:org", { kind: "grant", action: "pr_review", orgs: ["nowledge-co"], quote: ORG_SAID }, new Date(NOW).toISOString(), 1);
  const { round } = await reviewKeep(b, false);
  expect(round.needs).toBeUndefined();
  expect(round.brief).toContain("read only; send nothing out");
});

test("a routine round's review_report posts under the org go, through the audited write, no card", async () => {
  const b = boot();
  b.core.standing.hear("tool:org", { kind: "grant", action: "pr_review", orgs: ["nowledge-co"], quote: ORG_SAID }, new Date(NOW).toISOString(), 1);
  const { round } = await reviewKeep(b);
  // The round is handed review_report at all (on main it never was: no needs.reviews).
  expect(b.core.mcp.listed({ role: "task", taskId: round.taskId } as never)).toContain("review_report");
  const out = await reviewReport(b, round.taskId, { prs: [{ ref: "nowledge-co/mem#12223", head: HEAD, changed: true, body: "Reviewed 4aa1e8e: the cursor now survives a conflict; nothing blocking." }] });
  expect(out).toContain("without asking");
  expect(b.gh.reviews).toHaveLength(1);
  expect(b.gh.reviews[0]).toMatchObject({ repo: "nowledge-co/mem", number: 12223 });
  expect(writes(b).filter((w) => w.op === "review")).toMatchObject([{ by: "rule", state: "done", said: ORG_SAID }]);
  expect(b.core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 }).map((e) => e.body as Bodies["decision"]).filter((d) => d.src?.kind === "reviews")).toEqual([]);
});

test("「以后 review 直接发」 said on a routine round and kept for its Auto (D1282): it outlives the round, makes its rounds review tasks, and reaches no other task", async () => {
  const b = boot();
  const { keep, routineId, round } = await reviewKeep(b, false);
  expect(round.needs).toBeUndefined();
  b.core.standing.hear("tool:round", { kind: "grant", action: "pr_review", quote: ROUND_SAID, keepId: keep.keepId, keepTitle: keep.title }, new Date(NOW).toISOString(), 2);
  const at = (taskId: string) => ({ taskId, owner: "nowledge-co", repo: "nowledge-co/mem" });
  expect([!!b.core.standing.covers("pr_review", at(round.taskId)), !!b.core.standing.covers("pr_review", at("elsewhere"))]).toEqual([true, false]);
  // The round ends; the go stays.
  b.core.tasks.setState(round.taskId, "done", "warm");
  expect(b.core.standing.list().map((s) => s.text)).toContain(ROUND_SAID);
  expect(b.core.work.routines.get(routineId)!.reviews).toBe(true);
  // The next round is a review task and hears the go.
  b.core.work.routines.runNow(routineId);
  await flush();
  const next = b.opened.at(-1)!;
  expect(next.taskId).not.toBe(round.taskId);
  expect(next.needs).toEqual({ reviews: true });
  expect(next.brief).toContain(ROUND_SAID);
  expect(await reviewReport(b, next.taskId, { prs: [{ ref: "nowledge-co/mem#12223", head: HEAD, changed: true, body: "Reviewed 4aa1e8e: nothing blocking." }] })).toContain("without asking");
});

test("a Ducter-paused review Keep still holds new review requests: no offer card, and the reply resumes it", async () => {
  const b = boot();
  const { keep, routineId, round } = await reviewKeep(b);
  const prs = [{ ref: "nowledge-co/mem#12223", head: HEAD, changed: true }];
  await reviewReport(b, round.taskId, { prs });
  // The harness records the call in the round's stream, as a real run does.
  b.core.log.append({ stream: `task:${round.taskId}`, origin: "task", kind: "task_event", body: { taskId: round.taskId, role: "tool", tool: { name: "ducter__review_report", input: { prs } } } });
  b.core.tasks.setState(round.taskId, "done", "warm");
  expect(b.core.reviewCover!("nowledge-co/mem#12300")).toEqual({ keepId: keep.keepId, title: keep.title });
  // Ducter pauses it (nobody read it): it still covers the owner's requests, marked paused.
  b.core.work.routines.pause(routineId, "system", "unread");
  await flush();
  expect(b.core.reviewCover!("nowledge-co/mem#12300")).toEqual({ keepId: keep.keepId, title: keep.title, paused: true });
  // Paused by the person, it covers nothing.
  b.core.work.routines.resume(routineId);
  b.core.work.routines.pause(routineId, "user");
  await flush();
  expect(b.core.reviewCover!("nowledge-co/mem#12300")).toBeUndefined();
  b.core.work.routines.resume(routineId);
  b.core.work.routines.pause(routineId, "system", "unread");
  await flush();

  // An old offer card on the request, answered in words: the partner is told the Keep is where it goes.
  const decision: Bodies["decision"] = { decisionId: "d_offer1", question: "hawkingrei 请你 review mem#12300", goLabel: "去 review", defaultOption: "hold", reversible: false, offer: true, src: { kind: "offer", item: { kind: "github", source: "src_gh", ref: "nowledge-co/mem#12300", where: "nowledge-co/mem", label: "#12300", title: "sync cursor", review: true } as never } };
  b.core.log.append({ stream: "channel", origin: "system", kind: "decision", body: decision });
  const line = renderTrigger({ seq: 1, ts: new Date(NOW).toISOString(), stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: "d_offer1", option: "reply", text: "不要问我，你自己去 review 就好", by: "user" } } as never, { decision: (id: string) => (id === "d_offer1" ? decision : undefined), reviewCover: (ref: string) => b.core.reviewCover!(ref), taskTitle: () => undefined } as never);
  expect(line).toContain(`keep_change id ${keep.keepId} action resume`);
  expect(line).toContain("never open a task");
  // The partner does as told: the Keep runs again and holds the request as on.
  const r = await partner(b, "keep_change", { id: keep.keepId, action: "resume" });
  expect(r).toMatchObject({ ok: true });
  expect(b.core.work.routines.get(routineId)!.state).toBe("active");
  expect(b.core.reviewCover!("nowledge-co/mem#12300")).toEqual({ keepId: keep.keepId, title: keep.title });
});

test("the covered request's line for a paused Keep says it waits there, no card", () => {
  const line = renderTrigger({ seq: 1, ts: new Date(NOW).toISOString(), stream: "channel", origin: "system", kind: "source_seen", body: { source: "src_gh", change: "new", item: { kind: "github", source: "src_gh", ref: "nowledge-co/mem#12300", where: "nowledge-co/mem", label: "#12300", title: "sync cursor", review: true }, coveredBy: { keepId: "kp_16a8a15d65", title: "nowledge-co 自动 PR 评审", paused: true } } } as never, { taskTitle: () => undefined, decision: () => undefined } as never);
  expect(line).toContain("held for its paused Keep");
  expect(line).toContain("no card");
});

test("createReviewCover: a system-paused Keep covers, one the person paused doesn't", () => {
  const t = tempDir();
  stops.push(t.cleanup);
  const log = openLog({ path: join(t.dir, "l.db"), persona: "default", clock: new FakeClock(NOW) });
  stops.push(() => log.close());
  log.append({ stream: "routine:rt_1", origin: "schedule", kind: "routine_run", body: { routineId: "rt_1", runId: "run_1", scheduledFor: new Date(NOW).toISOString(), state: "started", taskId: "t1" } });
  log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", role: "tool", tool: { name: "ducter__review_report", input: { prs: [{ ref: "nowledge-co/mem#1" }] } } } });
  const keep = { keepId: "kp_1", title: "评审", said: "", from: { kind: "routine", routineId: "rt_1" }, run: "fresh", wakes: [], life: "paused", createdAt: "" } as never;
  expect(createReviewCover({ log, keeps: () => [keep], pausedBySystem: () => true })("nowledge-co/mem#2")).toEqual({ keepId: "kp_1", title: "评审", paused: true });
  expect(createReviewCover({ log, keeps: () => [keep], pausedBySystem: () => false })("nowledge-co/mem#2")).toBeUndefined();
});

// hel 0.1.216/0.1.217 logged 「[standing] couldn't lift round goes: Cannot access 'taskSourcesRef' before
// initialization」 on every start: the lift read the org reviews through a `let` declared further down
// core, so a round's go was never lifted on a real home. Started again over a round's go, it is.
