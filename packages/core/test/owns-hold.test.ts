// D924: what a task holds stays held until each thing ends. hel, 2026-12-08: a PR
// babysitting task was handed three nowledge-co/mem PRs (#12952, #12977, #12986) in one Bridge
// message. The hand-off was recorded as one item, kind "issue", for a /pull/ URL; the task's review of
// two of them let both go (D650 B10, meant for review-only tasks), so its later checkpoints listing
// them were ignored; when #12952 merged the task was set done twice mid-turn, and the hourly sweep
// ended its rounds and set it done with "#12952 已合并，这件结束。" while two PRs were open. Nothing
// woke it when their CI finished. A fake gh with GitHub's answer shapes (synthetic data), a fake
// clock, a fake runner.
import { afterEach, describe, expect, test } from "bun:test";
import type { Bodies, Runner, TaskCard } from "@ducter/protocol";
import type { Exec } from "@ducter/protocol/src/checks-run.ts";
import { handoffItem, handoffItems } from "@ducter/protocol/src/handoff.ts";
import { letGoPr } from "@ducter/protocol/src/owned.ts";
import { startCore } from "../src/core.ts";
import { FakeClock } from "../src/clock.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const A = "nowledge-co/mem#12952";
const B = "nowledge-co/mem#12977";
const C = "nowledge-co/mem#12986";

interface Pr {
  state: "open" | "merged" | "closed";
  head: string;
  runs: { name: string; status: string; conclusion: string | null }[];
}
/** A tiny GitHub over a mutable map: owner/repo#n → the PR, answered as gh api --jq would. */
function fakeGh(prs: Map<string, Pr>): Exec {
  return async (argv) => {
    const path = argv[2] ?? "";
    const out = (v: unknown) => ({ exitCode: 0, stdout: JSON.stringify(v) });
    const pr = /^repos\/([^/]+\/[^/]+)\/(pulls|issues)\/(\d+)$/.exec(path);
    if (pr) {
      const p = prs.get(`${pr[1]}#${pr[3]}`);
      if (!p) return { exitCode: 1, stdout: "not found" };
      return out({ head: p.head, ref: "fix", title: `PR ${pr[3]}`, state: p.state === "open" ? "open" : "closed", merged: p.state === "merged", draft: false, merge: "clean", awaiting: [] });
    }
    if (/(issues|pulls)\/\d+\/(comments|reviews)/.test(path)) return out([]);
    const commit = /commits\/([0-9a-f]+)\/(check-runs|status)/.exec(path);
    if (commit) {
      if (commit[2] === "status") return out({ state: "success", n: 0, failed: [], pending: [] });
      return out([...prs.values()].find((p) => p.head === commit[1])?.runs ?? []);
    }
    return { exitCode: 1, stdout: "not found" };
  };
}
const running = () => [{ name: "ci/mem-bazel", status: "in_progress", conclusion: null }];
const passed = () => [{ name: "ci/mem-bazel", status: "completed", conclusion: "success" }];
const ghOf = (...refs: string[]) => new Map<string, Pr>(refs.map((r, i) => [r, { state: "open", head: `${String(i + 1).repeat(8)}aaaabbbbccccdddd`, runs: running() }]));

function boot(dir: string, prs: Map<string, Pr>, clock = new FakeClock(Date.parse("2026-12-08T08:26:00Z"))) {
  const core = startCore({
    dataDir: dir,
    port: 0,
    batchMs: 5,
    clock,
    keeps: { endAsk: async () => ({}) },
    deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [{ harness: "codex", installed: true, loggedIn: true }], kind: async () => "laptop" },
    work: { exec: fakeGh(prs) },
  });
  core.settings.set({ language: "zh" });
  core.setPartner({ onTrigger: () => {} });
  const told: { taskId: string; text: string }[] = [];
  core.setRunner({
    harness: { start: async () => ({}) as never, available: async () => [] },
    async openTask(): Promise<TaskCard> {
      throw new Error("not here");
    },
    send: async (taskId: string, text: string) => (told.push({ taskId, text }), { delivered: "prompted" as const }),
    interrupt: async () => {},
    drop: async () => {},
  } as unknown as Runner);
  stops.push(() => core.stop());
  return { core, clock, told };
}
type Core = ReturnType<typeof boot>["core"];

const sleep = async (n = 30) => {
  for (let i = 0; i < n; i++) await Bun.sleep(2);
};
const seed = (core: Core, taskId: string, title: string) =>
  core.log.append({ stream: `task:${taskId}`, origin: "partner", kind: "task_open", body: { taskId, title, project: "", place: { kind: "none" }, harness: "codex", brief: "x" } });
const checkpoint = (core: Core, taskId: string, owns?: string[]) => core.log.append({ stream: `task:${taskId}`, origin: "task", kind: "checkpoint", body: { taskId, text: "looked", ...(owns ? { owns } : {}) } });
const lines = (core: Core, taskId: string) => core.log.read({ stream: `task:${taskId}`, kinds: ["task_event"], limit: 500 }).map((e) => e.body as Bodies["task_event"]).filter((b) => b.from === "ducter").map((b) => b.text ?? "");
const letGos = (core: Core, taskId: string) => core.log.read({ stream: `task:${taskId}`, kinds: ["owned_news"], limit: 500 }).map((e) => e.body as Bodies["owned_news"]).filter((b) => b.seen.letGo);
const lastSeen = (core: Core, taskId: string, pr: string) => core.log.read({ stream: `task:${taskId}`, kinds: ["owned_news"], limit: 500 }).map((e) => e.body as Bodies["owned_news"]).filter((b) => b.pr === pr).at(-1)?.seen;

describe("a review never lets go of what the task holds (owned)", () => {
  test("owns [A, B] then review_report on both: neither is let go, and B's CI news wakes the task", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const gh = ghOf(A, B);
    const { core, told } = boot(t.dir, gh);
    seed(core, "t1", "跟进两个 PR");
    core.tasks.setState("t1", "blocked", "warm");
    checkpoint(core, "t1", [A, B]);
    await core.work.owned.sweep();
    core.work.owned.reviewed("t1", [A, B]);
    await sleep();
    expect(core.work.owned.of("t1").sort()).toEqual([A, B]);
    expect(letGos(core, "t1")).toHaveLength(0);
    gh.get(B)!.runs = passed();
    await core.work.owned.sweep();
    const news = told.filter((x) => x.taskId === "t1" && x.text.includes(B));
    expect(news).toHaveLength(1);
    expect(news[0]!.text).toContain("CI");
  });

  test("#419: a review-only task's reviewed PR is never its own, even when its done report names it", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core } = boot(t.dir, ghOf(C));
    core.log.append({ stream: "task:t2", origin: "partner", kind: "task_open", body: { taskId: "t2", title: "Review the queue", project: "", place: { kind: "repo", device: "local", repoPath: "/tmp/site", branch: "ducter/task-t2", baseBranch: "main", hasRemote: true } as never, harness: "codex", brief: "x" } });
    core.work.owned.reviewed("t2", [C]);
    core.log.append({ stream: "task:t2", origin: "task", kind: "report", body: { taskId: "t2", state: "done", summary: "Reviewed.", questions: [], evidence: [{ kind: "url", label: "PR", ref: `https://github.com/nowledge-co/mem/pull/12986` }] } });
    await sleep();
    expect(core.work.owned.of("t2")).not.toContain(C);
    expect(letGos(core, "t2").map((b) => b.seen.letGo?.by)).toEqual(["review"]);
  });

  test("a later checkpoint owns takes a reviewed PR back; an explicit let-go stays let go", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core } = boot(t.dir, ghOf(B, C));
    seed(core, "t3", "看 PR");
    core.tasks.setState("t3", "blocked", "warm");
    core.work.owned.reviewed("t3", [C]);
    await sleep();
    expect(core.work.owned.of("t3")).not.toContain(C);
    checkpoint(core, "t3", [C]);
    await sleep();
    expect(core.work.owned.of("t3")).toContain(C);
    expect(lastSeen(core, "t3", C)?.letGo).toBeUndefined();
    expect(core.tasks.get("t3")!.prs?.find((p) => p.pr === C)?.letGo).toBeUndefined();
    // The task's own let-go (a duplicate) is never taken back by a checkpoint.
    checkpoint(core, "t3", [B, C]);
    await core.work.owned.sweep();
    expect(letGoPr(core.log, "t3", B, "duplicate", new Date().toISOString())).toBe("let go");
    await sleep();
    checkpoint(core, "t3", [B, C]);
    await sleep();
    expect(core.work.owned.of("t3")).not.toContain(B);
    expect(lastSeen(core, "t3", B)?.letGo?.why).toBe("duplicate");
  });

  test("a restart reads an old review let-go of held PRs as never made, and says so once", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const gh = ghOf(B, C);
    {
      const { core } = boot(t.dir, gh);
      seed(core, "t4", "跟进两个 PR");
      checkpoint(core, "t4", [B, C]);
      core.log.append({ stream: "task:t4", origin: "task", kind: "task_event", body: { taskId: "t4", role: "tool", tool: { name: "mcp__ducter__review_report", input: { prs: [{ ref: B }, { ref: C }] } } } as never });
      // What hel's Log holds: the let-go written before it carried `by`.
      for (const pr of [B, C]) core.log.append({ stream: "task:t4", origin: "system", kind: "owned_news", body: { taskId: "t4", pr, news: [], seen: { since: "2026-12-08T08:30:47.015Z", letGo: { why: "unneeded", at: "2026-12-08T08:32:19.661Z" } } } });
      await sleep();
    }
    await stops.splice(-1)[0]!();
    const { core } = boot(t.dir, gh);
    await sleep();
    expect(core.work.owned.of("t4").sort()).toEqual([B, C]);
    expect(lastSeen(core, "t4", B)?.letGo).toBeUndefined();
    const before = core.log.read({ stream: "task:t4", kinds: ["owned_news"], limit: 500 }).length;
    await stops.splice(-1)[0]!();
    const again = boot(t.dir, gh);
    await sleep();
    expect(again.core.log.read({ stream: "task:t4", kinds: ["owned_news"], limit: 500 }).length).toBe(before);
  });
});

describe("one ref ending settles only that ref (holdings)", () => {
  test("A merges while B and C are open, the loop is on and a timer armed: nothing cancelled, not done, only A's line", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const gh = ghOf(A, B, C);
    const { core } = boot(t.dir, gh);
    seed(core, "t5", "跟进三个 PR");
    checkpoint(core, "t5", [A, B, C]);
    await core.work.owned.sweep();
    core.tasks.setState("t5", "blocked", "warm");
    expect(core.work.loops.startFile("t5", { everyMs: 5 * 60_000, atWords: "核对 B 和 C 的 Prow 检查" })).toBe(true);
    core.log.append({ stream: "channel", origin: "task", kind: "waiter", body: { waiterId: "w5", reason: "半小时后再看一眼", taskId: "t5", state: "armed", wakes: "task", at: "2026-12-08T08:40:00.000Z" } });
    await sleep();
    gh.get(A)!.state = "merged";
    await core.work.owned.sweep();
    await core.holdings.sweep();
    await sleep();
    expect(core.tasks.get("t5")!.attention).not.toBe("done");
    expect(core.work.loops.get("t5")?.state).toBe("on");
    expect(core.work.waiters.views().find((w) => w.waiterId === "w5")?.state).toBe("armed");
    expect(lines(core, "t5")).toEqual(["#12952 已合并。"]);
    // The hourly sweep again: nothing new is said.
    await core.holdings.sweep();
    expect(lines(core, "t5")).toEqual(["#12952 已合并。"]);
  });

  test("a task in a turn is never set done when its one PR merges; the line never says it ended", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const gh = ghOf(A);
    const { core } = boot(t.dir, gh);
    seed(core, "t6", "Follow the PR");
    checkpoint(core, "t6", [A]);
    await core.work.owned.sweep();
    core.tasks.setState("t6", "working", "hot");
    gh.get(A)!.state = "merged";
    await core.work.owned.sweep();
    await core.holdings.sweep();
    await sleep();
    expect(core.tasks.get("t6")!.attention).toBe("working");
    expect(lines(core, "t6")).toEqual(["#12952 merged."]);
  });
});

const HEL_MAIL = [
  "Please take these three nowledge-co/mem PRs and look after them until they merge. Reply once when you take them, and again when they are merged or you need the owner.",
  "",
  "1. https://github.com/nowledge-co/mem/pull/12952 (Cloud agent reads: skills match and nmem ask). It already has the approved label.",
  "2. https://github.com/nowledge-co/mem/pull/12977 (Cloud JSON backup above 30k rows restores in batches). It still needs one independent code review; you may do it yourself. https://github.com/nowledge-co/mem/issues/12987 tracks a known quota limitation and is not a blocker.",
  "3. https://github.com/nowledge-co/mem/pull/12986 (OKF and wiki exports carry artifacts and skills). Just opened.",
  "",
  "Done means all three are merged into main.",
].join("\n");

describe("hand-off parsing: several PR links are several items (D645)", () => {
  test("three /pull/ URLs are three records, each kind pr; the issue beside them is not handed", () => {
    expect(handoffItems({ text: HEL_MAIL }).map((x) => [x.kind, x.ref, x.title])).toEqual([
      ["pr", A, "Cloud agent reads: skills match and nmem ask"],
      ["pr", B, "Cloud JSON backup above 30k rows restores in batches"],
      ["pr", C, "OKF and wiki exports carry artifacts and skills"],
    ]);
    // One /pull/ URL in words that also link an issue is still a PR.
    expect(handoffItem({ text: HEL_MAIL })).toMatchObject({ kind: "pr", ref: A });
    expect(handoffItems({ text: "请接手 https://github.com/nowledge-co/mem/pull/11393" })).toEqual([{ kind: "pr", ref: "nowledge-co/mem#11393", title: "nowledge-co/mem#11393" }]);
    expect(handoffItem({ text: "https://github.com/nowledge-co/mem/issues/12987 修一下" }).kind).toBe("issue");
  });
});

describe("hel, 2026-12-08, replayed", () => {
  test("three PRs handed, reviews posted, #12952 merges, the hourly sweep runs, #12977's CI completes: the task is woken within one look", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const gh = ghOf(A, B, C);
    const { core, clock, told } = boot(t.dir, gh);
    const made = core.helpers.make({ name: "PR Babysitter", about: "PRs", brief: "Own each PR to the end." });
    if (!made.ok) throw new Error(made.error);
    core.keeps.sync();
    // 08:26 Bridge mail from another agent: one message, three PRs.
    const mail = core.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body: { direction: "in", messageId: "bfe7434b", from: "another agent", agent: "another agent", space: "nowledge-co/mem", helper: made.helper.id, text: HEL_MAIL } as never });
    core.handoffs.givenAgent({ body: mail.body as Bodies["bridge_msg"], at: mail.ts });
    const records = () => core.handoffs.all().filter((h) => h.to.helper === made.helper.id);
    expect(records().map((h) => [h.item.kind, h.item.ref]).sort()).toEqual([["pr", A], ["pr", B], ["pr", C]]);
    // 08:28 the helper's task takes it.
    seed(core, "jf", "跟进 Mem #12952、#12977 和 #12986 至 Tide 自动合并");
    core.log.append({ stream: "channel", origin: "partner", kind: "bridge_msg", body: { direction: "out", messageId: "taken-1", state: "sent", helper: made.helper.id, inReplyTo: "bfe7434b", taskId: "jf", text: "Taken", to: "another agent" } });
    await sleep();
    expect(records().map((h) => [h.state, h.taskId])).toEqual([["taken", "jf"], ["taken", "jf"], ["taken", "jf"]]);
    core.tasks.setState("jf", "working", "hot");
    // 08:30 its checkpoint owns all three; Ducter's first look learns where they stand.
    checkpoint(core, "jf", [A, B, C]);
    await core.work.owned.sweep();
    // 08:32 it reviews two of them (review_report), and #12952 merges while it is in its turn.
    core.work.owned.reviewed("jf", [B, C]);
    clock.advance(8_000);
    gh.get(A)!.state = "merged";
    await core.work.owned.sweep();
    await sleep();
    expect(core.tasks.get("jf")!.attention).toBe("working");
    expect(records().find((h) => h.item.ref === A)?.state).toBe("settled");
    expect(records().filter((h) => h.item.ref !== A).map((h) => h.state)).toEqual(["taken", "taken"]);
    // 08:53 it rests in rounds, its checkpoint owning the two still open.
    core.tasks.setState("jf", "blocked", "warm");
    checkpoint(core, "jf", [B, C]);
    core.work.loops.startFile("jf", { everyMs: 5 * 60_000, atWords: "核对分批恢复和导出修复的 Prow 检查" });
    await sleep();
    // 09:04 the hourly sweep.
    clock.advance(60 * 60_000);
    await core.holdings.sweep();
    await sleep();
    expect(core.tasks.get("jf")!.attention).not.toBe("done");
    expect(core.work.loops.get("jf")?.state).toBe("on");
    expect(lines(core, "jf")).toEqual(["#12952 已合并。"]);
    expect(core.work.owned.of("jf").sort()).toEqual([B, C]);
    // #12977's CI completes: the next look wakes the task with it.
    gh.get(B)!.runs = passed();
    const before = told.length;
    await core.work.owned.sweep();
    const woke = told.slice(before).filter((x) => x.taskId === "jf" && x.text.includes(B));
    expect(woke).toHaveLength(1);
    expect(woke[0]!.text).toContain("CI");
  });
});

// D1171. hel, 2026-12-26: a review task reported blocked ("ready, but I may not merge; a maintainer
// has to"), the PR it named was merged three minutes later by the task that held it, and half an hour
// on the review task was "1 needs you", saying it hadn't said what it waited for.
describe("a task blocked on a PR it doesn't hold", () => {
  const news = (core: Core, state: "open" | "merged") => core.log.append({ stream: "task:owner", origin: "system", kind: "owned_news", body: { taskId: "owner", pr: A, news: [], seen: { since: "2026-12-08T08:26:00Z", state } } });
  const blocked = (core: Core, summary: string, questions: { text: string; blocking: boolean }[] = []) =>
    core.log.append({ stream: "task:review", origin: "task", kind: "report", body: { taskId: "review", state: "blocked", summary, questions, evidence: [{ kind: "url", label: "PR", ref: "https://github.com/nowledge-co/mem/pull/12952" }] } as unknown as Bodies["report"] });

  test("hears once that it merged, and is never set done from outside", async () => {
    const { core, told } = boot(tempDir().dir, ghOf(A));
    seed(core, "owner", "修好同步");
    seed(core, "review", "复审同步的改动");
    news(core, "open");
    blocked(core, "复审通过，但这里没有合并权限，请维护者合并。");
    news(core, "merged");
    news(core, "merged");
    await sleep();
    const mine = told.filter((x) => x.taskId === "review");
    expect(mine.length).toBe(1);
    expect(mine[0]!.text).toContain("nowledge-co/mem#12952");
    expect(core.tasks.get("review")!.attention).toBe("blocked");
  });

  test("a PR that had merged before it reported is context: nothing is said; nor after it went on", async () => {
    const { core, told } = boot(tempDir().dir, ghOf(A));
    seed(core, "owner", "修好同步");
    seed(core, "review", "复审同步的改动");
    news(core, "merged");
    blocked(core, "基于 #12952，等机器。");
    news(core, "merged");
    news(core, "open");
    blocked(core, "等合并。");
    core.log.append({ stream: "task:review", origin: "task", kind: "report", body: { taskId: "review", state: "progress", summary: "接着看另一处。" } as unknown as Bodies["report"] });
    news(core, "merged");
    await sleep();
    expect(told.filter((x) => x.taskId === "review")).toEqual([]);
  });
});

// D1213. hel, 2026-12-28: a task gave #15231 to an Auto weeks before; it closed. Asked for new work, the task
// rested on a timer for its tests, and the hourly sweep read #15231 closed once more: the timer was cancelled,
// the task set done, and the two waits it set after that were cancelled too. It stood still for three hours.
describe("an old end never ends new work", () => {
  const asked = (core: Core, taskId: string, text: string) => core.log.append({ stream: `task:${taskId}`, origin: "user", kind: "task_event", body: { taskId, role: "user", from: "user", text } });
  const closed = (core: Core) => core.log.append({ stream: "task:t", origin: "system", kind: "owned_news", body: { taskId: "t", pr: A, news: [], seen: { since: "2026-12-08T08:26:00Z", state: "merged" } } });
  const rest = (core: Core) => core.waiters!.arm({ reason: "测试跑完", taskId: "t", at: new Date(Date.parse("2026-12-08T09:00:00Z")).toISOString(), wakes: "task" });
  const armed = (core: Core) => core.waiters!.views().filter((w) => w.taskId === "t" && w.state === "armed").length;

  test("the same end read again leaves the work given since, its timer and its state alone", async () => {
    const { core } = boot(tempDir().dir, ghOf(A));
    seed(core, "t", "打磨来信");
    core.log.append({ stream: "task:t", origin: "system", kind: "owned_news", body: { taskId: "t", pr: A, news: [], seen: { since: "2026-12-08T08:26:00Z", state: "open" } } });
    core.tasks.setState("t", "blocked", "warm");
    const given = { handoffId: "ho_1", key: `task:t|helper:pr-babysitter|${A}`, from: { task: "t", name: "打磨来信" }, to: { helper: "pr-babysitter" }, item: { kind: "pr", ref: A }, said: "请接手", state: "taken", givenAt: "2026-12-08T08:26:00Z", at: "2026-12-08T08:26:00Z" };
    core.log.append({ stream: "channel", origin: "system", kind: "handoff", body: given as unknown as Bodies["handoff"] });
    closed(core);
    await sleep();
    expect(core.tasks.get("t")!.attention).toBe("done"); // its one pull request merged: that work is over
    asked(core, "t", "再改一下字体");
    core.tasks.setState("t", "blocked", "hot");
    rest(core);
    expect(armed(core)).toBe(1);
    closed(core);
    await sleep();
    expect(armed(core)).toBe(1);
    expect(core.tasks.get("t")!.attention).toBe("blocked");
  });

  test("a wait a finished task sets is its word that it goes on: its session resting doesn't cancel it, nor does a restart", async () => {
    const dir = tempDir().dir;
    const { core } = boot(dir, ghOf(A));
    seed(core, "t", "打磨来信");
    core.tasks.setState("t", "done", "hot");
    rest(core);
    core.tasks.setState("t", "done", "warm");
    expect(armed(core)).toBe(1);
    await core.stop();
    const again = boot(dir, ghOf(A)).core;
    expect(armed(again)).toBe(1);
    again.tasks.setState("t", "working", "hot");
    again.tasks.setState("t", "done", "warm");
    expect(armed(again)).toBe(0); // finished again: over
  });
});
