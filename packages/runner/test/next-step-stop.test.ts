// D1214: the person presses Stop on a task that still has work of its own. The real core, runner and report
// tool, a scripted agent and a clock that is moved by hand: nobody pushes it on until their next words.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies } from "@ducter/protocol";
import type { HarnessEvent, HarnessPort, HarnessSession } from "@ducter/protocol/src/internal.ts";
import { FakeClock } from "../../core/src/clock.ts";
import { startCore } from "../../core/src/core.ts";
import { AGAIN_MS, SETTLE_MS } from "../../core/src/next-step.ts";
import { createRunner, registerTaskTools } from "../src/index.ts";
import { waitFor } from "./fake-core.ts";

const stops: (() => unknown)[] = [];
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s();
});

/** Each turn reports progress; the first goes on until it is stopped, the others end. */
class Agent implements HarnessSession {
  id = "s1";
  canSteer = true;
  private buf: HarnessEvent[] = [];
  private done = false;
  private wake?: () => void;
  private turn = false;
  constructor(private heard: string[], private report: () => Promise<unknown>) {}
  busy() {
    return this.turn;
  }
  private end(outcome: string) {
    this.turn = false;
    this.buf.push({ role: "system", text: "turn over", turnEnd: true, raw: { kind: "turn_ended", outcome } });
    this.wake?.();
  }
  async send(text: string) {
    this.heard.push(text);
    this.turn = true;
    const first = this.heard.length === 1;
    void this.report().then(() => first || setTimeout(() => this.end("completed"), 5));
  }
  async interrupt() {
    if (this.turn) this.end("interrupted");
  }
  async close() {
    this.done = true;
    this.wake?.();
  }
  async *events() {
    for (;;) {
      while (!this.buf.length && !this.done) await new Promise<void>((r) => (this.wake = r));
      const v = this.buf.shift();
      if (!v) return;
      yield v;
    }
  }
}

test("Stop, then thirty seconds, then an hour: it is neither read nor told, and the partner hears nothing; their next words start it again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-next-stop-"));
  stops.push(() => rmSync(dir, { recursive: true, force: true }));
  const clock = new FakeClock(Date.parse("2026-12-28T08:00:00Z"));
  let read = 0;
  const core = startCore({ dataDir: dir, port: 0, batchMs: 5, clock, nextAsk: async () => (read++, { steps: [{ who: "own", what: "finish the tests" }] }), deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [], kind: async () => "laptop" } });
  core.setPartner({ onTrigger: () => {} });
  registerTaskTools(core);
  const heard: string[] = [];
  const harness: HarnessPort = { start: async () => new Agent(heard, () => core.mcp.call({ role: "task", taskId: "t1" }, "report_to_main", { state: "progress", summary: "Half of it is done." }) as Promise<unknown>), available: async () => [] };
  const runner = createRunner(core, { harness, newId: () => "t1", archiveSweepMs: 0 });
  core.setRunner(runner);
  stops.push(async () => (await runner.dispose(), await core.stop()));
  await runner.openTask({ persona: "default", title: "Login page", brief: "Fix the login page", harness: "claude-code", place: { kind: "none" } });
  await runner.whenStarted("t1");
  const reports = () => core.log.read({ stream: "task:t1", kinds: ["report"], limit: 50 }).length;
  await waitFor(() => reports() === 1, "its first report");
  await runner.interrupt("t1");
  await waitFor(() => core.tasks.get("t1")?.residency === "warm", "at rest");
  const over = async (ms: number) => {
    clock.advance(ms);
    await Bun.sleep(40);
  };
  await over(SETTLE_MS);
  for (let i = 0; i < 6; i++) await over(AGAIN_MS);
  const steps = () => core.log.read({ stream: "task:t1", kinds: ["next_step"], limit: 50 }).map((e) => e.body as Bodies["next_step"]);
  expect([read, heard.length, steps().length]).toEqual([0, 1, 0]);

  await runner.send("t1", "go on", undefined, "user");
  await waitFor(() => reports() === 2 && core.tasks.get("t1")?.residency === "warm", "their words' turn");
  await over(SETTLE_MS);
  await waitFor(() => heard.some((x) => x.includes("finish the tests")), "told what comes next");
  expect(steps()[0]!.said).toBe("own");
});
