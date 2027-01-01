// D1302: the push gate goes with the mark it was for, in step with it: an idle session that has it is opened again
// without, one at work keeps both until its turn is over, and no later opening of the task brings them back.
import { afterEach, expect, test } from "bun:test";
import type { HarnessEvent, HarnessPort, HarnessSession, SessionSpec } from "@ducter/protocol/src/internal.ts";
import { UNTRUSTED_ENV } from "@ducter/protocol/src/untrusted.ts";
import { testTempDir } from "../../../scripts/test/tmp.ts";
import { createRunner, registerTaskTools } from "../src/index.ts";
import { tick } from "../../core/test/helpers.ts";
import { createFakeCore } from "./fake-core.ts";

let cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});

class Session implements HarnessSession {
  canSteer = true;
  closed = false;
  private turn = false;
  private buf: HarnessEvent[] = [];
  private wake = () => {};
  constructor(readonly id: string) {}
  busy = () => this.turn;
  async send() {
    this.turn = true;
  }
  async interrupt() {}
  async close() {
    this.closed = true;
    this.wake();
  }
  /** Its turn ends, and the ones Ducter begins by itself after it (it asks for a report). */
  async rest() {
    while (this.turn) {
      this.turn = false;
      this.buf.push({ role: "system", text: "turn completed", turnEnd: true, raw: { kind: "turn_ended", outcome: "completed" } });
      this.wake();
      for (let i = 0; i < 5; i++) await tick();
    }
  }
  async *events(): AsyncGenerator<HarnessEvent> {
    while (!this.closed) {
      while (this.buf.length) yield this.buf.shift()!;
      await new Promise<void>((r) => (this.wake = r));
    }
  }
}
class Port implements HarnessPort {
  sessions: Session[] = [];
  specs: SessionSpec[] = [];
  async start(spec: SessionSpec) {
    this.specs.push(spec);
    return this.sessions[this.sessions.push(new Session(spec.resumeSessionId ?? "s1")) - 1]!;
  }
  available = async () => [];
}

async function boot(from: string[], shown: () => boolean) {
  const t = testTempDir("ducter-mark-");
  const core = createFakeCore(t.dir);
  registerTaskTools(core);
  const cleared = new Set<string>();
  const get = core.tasks.get.bind(core.tasks);
  // As the registry has it once `mark_cleared` is written.
  core.tasks.get = (id) => ((c) => (c && cleared.has(id) ? { ...c, untrusted: undefined } : c))(get(id));
  core.tasks.unmarked = (id) => cleared.has(id);
  core.clearMark = (id) => (!cleared.has(id) && shown() ? () => void cleared.add(id) : undefined);
  const port = new Port();
  const runner = createRunner(core, { harness: port, newId: () => "tsk01302" });
  cleanups.push(t.cleanup, () => runner.dispose());
  const card = await runner.openTask({ persona: "p1", title: "Mind #41", brief: "b", harness: "codex", untrusted: { from } as never });
  await runner.whenStarted(card.taskId);
  return { port, runner, id: card.taskId, cleared, gate: (n: number) => port.specs[n]?.env?.[UNTRUSTED_ENV] };
}

test("idle: the next words open the same session again without the gate, once; one at work keeps both", async () => {
  let shown = false;
  const b = await boot(["agent"], () => shown);
  expect(b.gate(0)).toBe("agent");
  shown = true;
  await b.runner.send(b.id, "one more thing", undefined, "user");
  expect([b.port.specs.length, b.cleared.size]).toEqual([1, 0]); // its push is still Ducter's to take, and its card says so
  await b.port.sessions[0]!.rest();
  await b.runner.send(b.id, "carry on", undefined, "user");
  expect(b.port.sessions[0]!.closed).toBe(true);
  expect(b.port.specs[1]).toMatchObject({ harness: "codex", resumeSessionId: "s1" });
  expect([b.gate(1), b.cleared.size]).toEqual([undefined, 1]);
  expect(b.port.specs[1]!.appendSystemPrompt).not.toContain(UNTRUSTED_ENV);
  await b.port.sessions[1]!.rest();
  await b.runner.send(b.id, "and again", undefined, "user");
  expect(b.port.specs).toHaveLength(2);
});

test("a task that begins with such a mark begins without its gate; one that stays marked keeps it", async () => {
  const wrong = await boot(["agent"], () => true);
  expect([wrong.gate(0), wrong.cleared.size]).toEqual([undefined, 1]);
  const right = await boot(["agent"], () => false);
  await right.port.sessions[0]!.rest();
  await right.runner.send(right.id, "carry on", undefined, "user");
  expect([right.port.specs.length, right.gate(0)]).toEqual([1, "agent"]);
});
