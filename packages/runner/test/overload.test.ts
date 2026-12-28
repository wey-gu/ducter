// D1216: a running task hears that its own computer is overloaded, once, and only after one of its
// commands really took long there; again after a compaction. And a long command of Claude Code's goes
// to the background early, so words sent meanwhile are read. A fake clock, fake sessions, no agent.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ComputerLoad, HarnessEvent, HarnessPort, HarnessSession, SessionSpec } from "@ducter/protocol/src/internal.ts";
import { CLAUDE_SWITCHES } from "@ducter/protocol/src/harness-facts.ts";
import { createRunner, registerTaskTools, type Runner } from "../src/index.ts";
import { overloadedNote } from "../src/brief.ts";
import { adaptSpec, LONG_COMMAND_MS } from "../src/oar.ts";
import { createFakeCore, waitFor, type FakeCore } from "./fake-core.ts";

class FakeSession implements HarnessSession {
  sent: { text: string; mode: string }[] = [];
  canSteer = true;
  working = false;
  private q: HarnessEvent[] = [];
  private wake?: () => void;
  private closed = false;
  constructor(readonly id: string) {}
  busy() {
    return this.working;
  }
  async send(text: string, mode: "turn" | "steer") {
    this.sent.push({ text, mode });
    if (mode === "turn") this.working = true;
  }
  async interrupt() {}
  async close() {
    this.closed = true;
    this.wake?.();
  }
  emit(ev: HarnessEvent) {
    this.q.push(ev);
    this.wake?.();
  }
  events(): AsyncIterable<HarnessEvent> {
    const self = this;
    return {
      async *[Symbol.asyncIterator]() {
        while (!self.closed) {
          while (self.q.length) yield self.q.shift()!;
          await new Promise<void>((r) => (self.wake = r));
        }
      },
    };
  }
}
class FakePort implements HarnessPort {
  sessions: FakeSession[] = [];
  async start(_spec: SessionSpec) {
    const s = new FakeSession(`s${this.sessions.length + 1}`);
    this.sessions.push(s);
    return s;
  }
  async available() {
    return [];
  }
}

const HOT: ComputerLoad = { name: "laptop", load: 58, cores: 8, free: [{ name: "bigbox", load: 6, cores: 72 }] };
const MIN = 60_000;
let dir: string;
let core: FakeCore;
let at: number;
let load: ComputerLoad | undefined;
let looks: string[];
let runner: Runner;
let s: FakeSession;
let id: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "ducter-overload-"));
  core = createFakeCore(join(dir, "data"));
  registerTaskTools(core);
  at = Date.parse("2026-12-28T09:00:00Z");
  load = HOT;
  looks = [];
  (core as any).bodies = { choose: async () => ({ harness: "claude-code", why: { kind: "default" } }), load: async (t: string, d: string) => (looks.push(`${t} ${d}`), load) };
  const port = new FakePort();
  runner = createRunner(core, { harness: port, newId: () => "tsk00001", now: () => new Date(at) });
  id = (await runner.openTask({ persona: "p1", title: "Fix the list", brief: "b" })).taskId;
  await runner.whenStarted(id);
  s = port.sessions[0]!;
  s.working = true;
});
afterEach(async () => {
  await runner.dispose();
  rmSync(dir, { recursive: true, force: true });
});

let calls = 0;
const steps = () => core.log.read({ stream: `task:${id}`, kinds: ["task_event"] }).filter((e) => (e.body as { tool?: unknown }).tool).length;
/** One tool call of the agent's that takes `ms` on the fake clock, read by the runner. */
async function run(ms: number, name = "Bash") {
  const callId = `c${++calls}`;
  const n = steps();
  s.emit({ role: "tool", tool: { name }, raw: { kind: "tool_call_started", callId } } as HarnessEvent);
  s.emit({ role: "assistant", text: `${callId} runs` } as HarnessEvent);
  await waitFor(() => core.log.read({ stream: `task:${id}`, kinds: ["task_event"] }).some((e) => (e.body as { text?: string }).text === `${callId} runs`), "the call began");
  at += ms;
  s.emit({ role: "tool", tool: { name, input: { command: "bun test" }, output: "ok", ok: true }, raw: { kind: "tool_call_ended", callId } } as HarnessEvent);
  await waitFor(() => steps() === n + 1, "the call ended");
}
const notes = () => s.sent.filter((x) => x.text === overloadedNote(HOT));

test("after a long command on an overloaded computer the task hears it, with who is free, once", async () => {
  await run(MIN);
  expect(looks).toEqual([]); // nothing took long: not even looked at
  await run(4 * MIN);
  await waitFor(() => notes().length === 1, "the note");
  expect(notes()[0]!.mode).toBe("steer");
  expect(looks).toEqual([`${id} local`]);
  await run(4 * MIN);
  await waitFor(() => looks.length === 2, "looked again");
  expect(notes()).toHaveLength(1);
  // It got better, and worse again: that is news.
  load = undefined;
  await run(4 * MIN);
  await waitFor(() => looks.length === 3, "looked while it was fine");
  load = HOT;
  await run(4 * MIN);
  await waitFor(() => notes().length === 2, "said for the second time");
});

test("a calm or unknown computer, and a long wait on a tool of Ducter's, say nothing", async () => {
  await run(30 * MIN, "mcp__ducter__bring_files");
  expect(looks).toEqual([]);
  load = undefined;
  await run(4 * MIN);
  await waitFor(() => looks.length === 1, "looked");
  expect(notes()).toEqual([]);
});

test("a compaction loses what it was told: it is told again at its next step, while it is still so", async () => {
  await run(4 * MIN);
  await waitFor(() => notes().length === 1, "the note");
  s.emit({ role: "system", text: "compaction completed", raw: { kind: "compaction_ended", outcome: "completed", trigger: "auto" } } as HarnessEvent);
  await run(1000);
  await waitFor(() => notes().length === 2, "told again");
});

test("a job that ran long in the background counts too, at the agent's next step", async () => {
  const bg = (act: string) => ({ role: "system", text: act, raw: { kind: "background", background: { id: "b1", act, type: "shell", what: "bun test" } } }) as HarnessEvent;
  s.emit(bg("started"));
  await run(1000);
  at += 6 * MIN;
  s.emit(bg("ended"));
  await run(1000);
  await waitFor(() => notes().length === 1, "the note");
});

test("the words are facts and choices, no order", () => {
  const t = overloadedNote(HOT);
  expect(t).toContain("laptop");
  expect(t).toContain("load 58 on 8 cores");
  expect(t).toContain("bigbox (load 6 on 72 cores)");
  expect(t).not.toMatch(/\b(must|never|always|don't|do not)\b/i);
  expect(t.length).toBeLessThan(700);
  expect(overloadedNote({ ...HOT, free: [] })).not.toContain("bigbox");
});

test("Claude Code: a task's long command moves to the background early; the person's own value, the partner and other agents are left alone", () => {
  const spec = (harness: string, o: Partial<SessionSpec> = {}) => ({ harness, cwd: dir, mcp: [], permissionMode: "bypass", ...o }) as unknown as SessionSpec;
  const env = (sp: SessionSpec, inherited: Record<string, string> = {}) => (adaptSpec(sp, { dataDir: dir, inherited, env: { CODEX_HOME: join(dir, "none") } }).options.env ?? {}) as Record<string, string | null | undefined>;
  const task = { preCompactNote: "keep the brief", contextWindow: 200_000, harnessCompactAt: 160_000 };
  const k = CLAUDE_SWITCHES.autoBackgroundEnv;
  expect(env(spec("claude-code", task))[k]).toBe(String(LONG_COMMAND_MS));
  expect(env(spec("claude-code", task), { [k]: "300000" })[k]).not.toBe(String(LONG_COMMAND_MS));
  expect(env(spec("claude-code", { ...task, env: { [k]: "5000" } }))[k]).toBe("5000");
  expect(env(spec("claude-code"))[k]).toBeUndefined();
  expect(env(spec("codex", task))[k]).toBeUndefined();
});
