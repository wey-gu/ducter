// D846 §7 (research/277): a correction in the keeper's own words becomes an example on the Auto;
// a later rule change is replayed against it (dry, a fake judge here) and, if it breaks one, is said
// before anything applies; keep_anyway applies it. Only the keeper's own message makes one.
import { afterEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { KeepBody, TaskCard } from "@ducter/protocol";
import { parseKeepSpec, renderKeepSpec, patchSpecText } from "@ducter/protocol";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { startCore } from "../src/core.ts";
import { notTheirWords, replayExamples, selectExamples, type ExampleJudge } from "../src/keep-examples.ts";
import { tempDir } from "./helpers.ts";
import { seedOld } from "./fixtures/keeps-old.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const judged: string[] = [];
/** The fake judge: a new file that says to fix the code breaks the rerun example; anything else holds. */
const fakeJudge: ExampleJudge = async (w) => {
  judged.push(w.situation);
  const breaks = w.want.includes("重跑") && /修代码|fix the code/.test(w.after) && !/修代码|fix the code/.test(w.before);
  return { holds: !breaks, sure: true, why: breaks ? "新规则让它去修代码" : "" };
};

function boot(dir: string) {
  // D846: examples are listed only with Settings' autos.examples on (read once at start).
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ autos: { examples: true } }));
  const core = startCore({ dataDir: dir, port: 0, batchMs: 5, keeps: { endAsk: async () => ({}), rulesAsk: async () => ({}), exampleJudge: fakeJudge, wordsAsk: async () => ({ theirs: true, wider: [] }) }, deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [{ harness: "claude-code", installed: true, loggedIn: true }], kind: async () => "laptop" } });
  core.setPartner({ onTrigger: () => {} });
  let n = 0;
  core.setRunner({
    harness: { start: async () => ({}) as never, available: async () => [] },
    async openTask(input: Parameters<Runner["openTask"]>[0]): Promise<TaskCard> {
      const taskId = `run${++n}`;
      core.log.append({ stream: `task:${taskId}`, origin: "system", kind: "task_open", body: { taskId, title: input.title, project: "", place: { kind: "none" }, harness: input.harness ?? "claude-code", brief: input.brief } });
      core.tasks.setState(taskId, "working", "hot");
      return core.tasks.get(taskId)!;
    },
    send: async () => ({ delivered: "prompted" as const }),
    interrupt: async () => {},
    drop: async () => {},
  } as unknown as Runner);
  return core;
}
const loopKeep = (core: ReturnType<typeof boot>, taskId: string) => core.keeps!.all().find((k) => k.from.kind === "loop" && k.from.taskId === taskId) as KeepBody;

describe("research/277: feedback becomes examples", () => {
  test("only the keeper's own message makes one; it is kept, exported, and undone", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const core = boot(t.dir);
    stops.push(() => core.stop());
    const words = "别改代码，偶发失败重跑就好";
    const ex = { id: "t_review", situation: "CI 偶发失败", want: "重跑，不改代码", words };
    // Their words must be one of their own latest messages: none yet.
    expect(await core.mcp.call({ role: "partner", personSaid: true } as never, "keep_example", ex)).toMatchObject({ ok: false, error: expect.stringContaining("verbatim") });
    core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: `嗯…${words}，谢谢` } } as never);
    // A relayed message, Bridge mail or a teammate's line: the turn isn't the person's own message.
    expect(await core.mcp.call({ role: "partner" }, "keep_example", ex)).toMatchObject({ ok: false, error: expect.stringContaining("keeper's own") });
    expect(await core.mcp.call({ role: "partner", personSaid: false } as never, "keep_example", ex)).toMatchObject({ ok: false });
    // Round 2: a want that says more than they did is refused, naming what isn't theirs.
    const more = (await core.mcp.call({ role: "partner", personSaid: true } as never, "keep_example", { ...ex, want: "重跑一次，不改代码或测试的超时" })) as { ok: boolean; error?: string };
    expect(more.ok).toBe(false);
    expect(more.error).toContain("次");
    expect(more.error).toContain("超");
    const made = (await core.mcp.call({ role: "partner", personSaid: true } as never, "keep_example", ex)) as { ok: boolean; example: { id: string; situation: string } };
    expect(made.ok).toBe(true);
    const k = loopKeep(core, "t_review");
    // The situation is the round's own record when there is one, else their words.
    const round = core.keeps!.lastRound(k.keepId);
    expect(made.example.situation).toBe(round ?? ex.situation);
    Object.assign(ex, { situation: made.example.situation });
    expect(core.keeps!.get(k.keepId)!.examples).toEqual([expect.objectContaining({ situation: ex.situation, want: ex.want, from: { kind: "words", text: words } })]);
    // The same twice is one.
    expect(await core.mcp.call({ role: "partner", personSaid: true } as never, "keep_example", ex)).toMatchObject({ ok: true, already: true });
    // Its file carries the examples under the words, and reads them back.
    const s = core.keeps!.specOf(k.keepId);
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    const text = renderKeepSpec({ ...s.spec, keeper: "wey-gu" });
    expect(text).toContain("## 例子");
    expect(text).toContain(`- ${ex.situation}\n  想要：${ex.want}`);
    const back = parseKeepSpec(text);
    expect(back.ok && back.spec.examples).toEqual([{ situation: ex.situation, want: ex.want }]);
    expect(back.ok && back.spec.said).toBe(s.spec.said);
    // Undo.
    expect(await core.mcp.call({ role: "partner", personSaid: true } as never, "keep_example", { id: "t_review", undo: made.example.id })).toMatchObject({ ok: true });
    expect(core.keeps!.get(k.keepId)!.examples).toBeUndefined();
  });

  test("a change by talk that breaks one is said first; keep_anyway applies it; a harmless one applies at once", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const core = boot(t.dir);
    stops.push(() => core.stop());
    const k = loopKeep(core, "t_review");
    expect(core.keeps!.example(k.keepId, { situation: "CI 偶发失败", want: "重跑，不改代码", from: { kind: "words", text: "别改代码，偶发失败重跑就好" } }, { by: "partner", personSaid: true }).ok).toBe(true);
    const before = core.keeps!.get(k.keepId)!.said;
    core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "以后 CI 挂了就直接修代码" } });
    const bad = (await core.mcp.call({ role: "partner", personSaid: true } as never, "keep_change", { id: "t_review", also: "CI 挂了就直接修代码" })) as { ok: boolean; breaks?: { want: string }[] };
    expect(bad).toMatchObject({ ok: false, applied: false, breaks: [{ want: "重跑，不改代码" }] });
    expect(core.keeps!.get(k.keepId)!.said).toBe(before);
    // keep_anyway without the person's own message is still refused.
    expect(await core.mcp.call({ role: "partner" }, "keep_change", { id: "t_review", also: "CI 挂了就直接修代码", keep_anyway: true })).toMatchObject({ ok: false });
    const yes = (await core.mcp.call({ role: "partner", personSaid: true } as never, "keep_change", { id: "t_review", also: "CI 挂了就直接修代码", keep_anyway: true })) as { ok: boolean };
    expect(yes.ok).toBe(true);
    expect(core.keeps!.get(k.keepId)!.said).toContain("直接修代码");
    // A change that doesn't bear on it, and a gesture: no break.
    expect(await core.mcp.call({ role: "partner", personSaid: true } as never, "keep_change", { id: "t_review", action: "every", minutes: 60 })).toMatchObject({ ok: true });
    judged.length = 0;
    expect(await core.mcp.call({ role: "partner", personSaid: true } as never, "keep_change", { id: "t_review", action: "pause" })).toMatchObject({ ok: true });
    expect(judged).toHaveLength(0);
  });
});

describe("research/277 round 2: the want is their own words", () => {
  test("fillers and politeness drop out; any added detail is named", () => {
    expect(notTheirWords("rerun the job from the checks; never comment /test", "don't comment /test on my PRs, just rerun the job from the checks please")).toEqual([]);
    expect(notTheirWords("rerun the failed job once through GitHub", "just rerun it")).toEqual(["failed", "job", "through", "github"]);
    expect(notTheirWords("先问我，不要自己 force push", "有冲突先问我，别自己 force push")).toEqual([]);
    expect(notTheirWords("先问我，不要自己 rebase 或 force push", "有冲突先问我，别自己 force push")).toEqual(["rebase"]);
    expect(notTheirWords("每篇三行", "每篇就三行，多了没人看")).toEqual([]);
    expect(notTheirWords("每篇三行：问题、方法、用处", "每篇就三行，多了没人看")).toEqual(["问", "题", "方", "法", "用", "处"]);
  });
});

describe("research/277: the replay and the file", () => {
  test("a sure hold is one answer; a break is asked twice more and the majority stands; the cap is said", async () => {
    let n = 0;
    const flaky: ExampleJudge = async (w) => {
      n++;
      if (w.situation === "a") return { holds: true, sure: true, why: "" };
      if (w.situation === "b") return { holds: n % 2 === 0, sure: false, why: "maybe" };
      return { holds: false, sure: true, why: "breaks" };
    };
    const examples = Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, situation: i === 9 ? "a" : i === 8 ? "b" : `c${i}`, want: "w" }));
    const r = await replayExamples(flaky, { title: "x", before: "b", after: "a", examples }, { cap: 3 });
    expect(r.replayed).toEqual({ n: 3, capped: 7 });
    // a: one answer; b: three (majority decides); c7: three, all break.
    expect(r.asks).toBe(7);
    expect(r.breaks.map((b) => b.id)).toContain("e7");
    expect(r.breaks.find((b) => b.id === "e7")!.votes).toEqual([3, 3]);
    expect(r.breaks.some((b) => b.id === "e9")).toBe(false);
  });

  test("the file: an examples section reads, refuses a half one with its line, and survives a words patch", () => {
    const file = "---\nauto: 1\ntitle: Main CI watch\ntask: one\nruns-on: wey-gu\nwhen:\n  every: 30m\n---\n\nWatch main's CI.\n\n## Examples\n\n- main fails once on a test that passed on the commit before\n  Want: rerun it once; don't touch the code\n- a fix PR is already open for the failure\n  Want: say nothing new\n";
    const p = parseKeepSpec(file);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.spec.said).toBe("Watch main's CI.");
    expect(p.spec.examples).toEqual([
      { situation: "main fails once on a test that passed on the commit before", want: "rerun it once; don't touch the code" },
      { situation: "a fix PR is already open for the failure", want: "say nothing new" },
    ]);
    const half = parseKeepSpec(file.replace("  Want: say nothing new\n", ""));
    expect(half).toMatchObject({ ok: false, line: 16 });
    const patched = patchSpecText(file, { ...p.spec, said: "Watch main's CI and the release branch." }, ["said"]);
    const again = parseKeepSpec(patched);
    expect(again.ok && again.spec.said).toBe("Watch main's CI and the release branch.");
    expect(again.ok && again.spec.examples).toEqual(p.spec.examples);
    // No section: unchanged as before.
    const plain = parseKeepSpec(file.split("\n## Examples")[0]!);
    expect(plain.ok && plain.spec.examples).toBeUndefined();
  });
});

describe("research/277 round 3: which examples a change is replayed against", () => {
  const before = ["Watch main's CI.", "When it fails, post the failing job and its log in #ci.", "Stay quiet while it is green.", "Never re-run a failed job yourself."].join("\n");
  const others = Array.from({ length: 12 }, (_, i) => ({ id: `o${i}`, situation: `topic ${i} subject${i}`, want: `do thing${i} with widget${i}` }));
  const quiet = { id: "q", situation: "main green all day", want: "stay quiet while it is green, no all-clear" };
  const rerun = { id: "r", situation: "a flaky job failed", want: "never re-run a failed job yourself" };
  test("an example leaning on a removed line is always replayed, past the newest", () => {
    const after = before.replace("Stay quiet while it is green.\n", "");
    const s = selectExamples([quiet, rerun, ...others], before, after, 3);
    expect(s.dependent).toEqual(["q"]);
    expect(s.chosen.map((e) => e.id)).toContain("q");
    expect(s.chosen).toHaveLength(3);
  });
  test("closest to the touched line before the newest; a picker's choices first", () => {
    const after = before.replace("Never re-run a failed job yourself.", "Re-run a failed job once before you post.");
    expect(selectExamples([rerun, ...others], before, after, 2).chosen.map((e) => e.id)).toContain("r");
    expect(selectExamples(others, before, after, 2, ["o0"]).chosen.map((e) => e.id)).toContain("o0");
  });
});
