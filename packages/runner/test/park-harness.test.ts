// D156: when an AI agent is updated in place on this machine, idle warm task sessions on that
// harness are parked (closed with their session id preserved) so the next turn resumes on the new
// copy instead of reusing a stale process, while active turns and other harnesses are untouched.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessEvent, HarnessPort, HarnessSession, SessionSpec } from "@ducter/protocol/src/internal.ts";
import { createRunner, registerTaskTools } from "../src/index.ts";
import { createFakeCore, waitFor } from "./fake-core.ts";

let dirs: string[] = [];
let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
  for (const d of dirs.reverse()) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

interface MockSession extends HarnessSession {
  closed: boolean;
  sent: number;
  inTurn: boolean;
  spec: SessionSpec;
  finishTurn: () => void;
}

function makeFakeHarness() {
  const sessions: MockSession[] = [];
  let seq = 0;
  const port: HarnessPort = {
    async start(spec) {
      const id = spec.resumeSessionId ?? `sess-${++seq}`;
      const queue: HarnessEvent[] = [];
      let wake: (() => void) | null = null;
      let done = false;
      const push = (e: HarnessEvent) => {
        queue.push(e);
        wake?.();
        wake = null;
      };
      const s: MockSession = {
        id,
        spec,
        closed: false,
        sent: 0,
        inTurn: false,
        busy: () => s.inTurn,
        finishTurn: () => {
          s.inTurn = false;
          push({ role: "system", text: "turn completed", turnEnd: true, raw: { kind: "turn_ended", outcome: "completed" } });
        },
        async send() {
          s.sent++;
          s.inTurn = true;
          if (spec.resumeSessionId) s.finishTurn();
        },
        async interrupt() {},
        async close() {
          s.closed = true;
          done = true;
          wake?.();
          wake = null;
        },
        events() {
          return {
            [Symbol.asyncIterator]() {
              return {
                async next() {
                  while (!queue.length && !done) await new Promise<void>((r) => (wake = r));
                  if (queue.length) return { value: queue.shift()!, done: false };
                  return { value: undefined as never, done: true };
                },
              };
            },
          };
        },
      };
      sessions.push(s);
      return s;
    },
    async probe() {
      return [];
    },
  };
  return { port, sessions };
}

test("parkHarness closes idle warm sessions on the updated harness, keeps active turns and other harnesses alive", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-park-harness-"));
  dirs.push(dir);
  const fake = makeFakeHarness();
  const core = createFakeCore(dir);
  registerTaskTools(core);
  // Large parkIdleMs so tasks stay warm after finishing a turn until parkHarness is called.
  const runner = createRunner(core, { harness: fake.port, newId: (() => { let n = 0; return () => `tsk${++n}`; })(), parkIdleMs: 60_000 });
  stops.push(() => runner.dispose());

  const piIdle = await runner.openTask({ persona: "p1", title: "idle pi", place: { kind: "none" }, brief: "go", harness: "pi" });
  await runner.whenStarted(piIdle.taskId);
  const piBusy = await runner.openTask({ persona: "p1", title: "busy pi", place: { kind: "none" }, brief: "go", harness: "pi" });
  await runner.whenStarted(piBusy.taskId);
  const ccIdle = await runner.openTask({ persona: "p1", title: "idle cc", place: { kind: "none" }, brief: "go", harness: "claude-code" });
  await runner.whenStarted(ccIdle.taskId);

  const [sPiIdle, sPiBusy, sCcIdle] = fake.sessions as [MockSession, MockSession, MockSession];
  stops.push(() => sPiBusy.finishTurn());

  // Finish the first pi task and the claude-code task so both become idle warm; leave piBusy mid-turn.
  await core.call("report_to_main", { state: "done", summary: "ok", evidence: [{ kind: "log", label: "x", ref: "x" }] }, piIdle.taskId);
  await core.call("report_to_main", { state: "done", summary: "ok", evidence: [{ kind: "log", label: "x", ref: "x" }] }, ccIdle.taskId);
  sPiIdle.finishTurn();
  sCcIdle.finishTurn();
  await waitFor(
    () => core.tasks.get(piIdle.taskId)?.residency === "warm" && core.tasks.get(ccIdle.taskId)?.residency === "warm",
    "idle tasks warm",
  );
  expect(core.tasks.get(piBusy.taskId)?.residency).toBe("hot");

  expect(typeof runner.parkHarness).toBe("function");
  await runner.parkHarness!("pi");

  // Only the idle warm pi session was parked; active pi and idle claude-code remain open.
  expect(sPiIdle.closed).toBe(true);
  expect(core.tasks.get(piIdle.taskId)?.residency).toBe("parked");
  expect(sPiBusy.closed).toBe(false);
  expect(sCcIdle.closed).toBe(false);
  expect(core.tasks.get(ccIdle.taskId)?.residency).toBe("warm");

  // Sending a follow-up to the parked pi task resumes its preserved session id in a new process.
  await runner.send(piIdle.taskId, "continue on updated pi");
  await waitFor(() => fake.sessions.length === 4, "resumed pi session started");
  expect(fake.sessions[3]!.spec.resumeSessionId).toBe(sPiIdle.id);
});
