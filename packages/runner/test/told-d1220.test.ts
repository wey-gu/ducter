// D1220: what the person has said goes into a session once for as long as it remembers it. On hel it was
// said again at every round and every compaction, 196 of them in three days on one task, until the copies
// alone filled over half of what its agent kept. The work here is made up: a report, not code.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessEvent, HarnessPort, HarnessSession, SendFile, SessionSpec } from "@ducter/protocol/src/internal.ts";
import { HARNESS_FACTS } from "@ducter/protocol/src/harness-facts.ts";
import { recordNews, saidSoFar, saidText, type RecordMark } from "../../core/src/said-so-far.ts";
import { createRunner, registerTaskTools } from "../src/index.ts";
import { inputTokens, stillInstructed, stillTold } from "../src/told.ts";
import { createFakeCore, waitFor, type FakeCore } from "./fake-core.ts";

const WANT = "Every figure in the report names the survey it came from.";
const BRIEF = "Write the yearly report of the reading club.";
const compacted: HarnessEvent = { role: "system", text: "compaction completed", raw: { kind: "compaction_ended", outcome: "completed", trigger: "auto" } };

class Session implements HarnessSession {
  sent: { text: string; mode: string; files?: SendFile[] }[] = [];
  canSteer = true;
  working = false;
  fail?: Error;
  private buf: HarnessEvent[] = [];
  private wake?: () => void;
  private done = false;
  constructor(readonly id: string) {}
  busy() {
    return this.working;
  }
  async send(text: string, mode: "turn" | "steer" | "queue" = "turn", _images?: unknown, files?: SendFile[]) {
    const f = this.fail;
    this.fail = undefined;
    if (f) throw f;
    this.sent.push({ text, mode, ...(files ? { files } : {}) });
  }
  async interrupt() {}
  async close() {
    this.end();
  }
  end() {
    this.done = true;
    this.wake?.();
  }
  emit(e: HarnessEvent) {
    this.buf.push(e);
    this.wake?.();
  }
  events(): AsyncIterable<HarnessEvent> {
    const self = this;
    return {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          while (!self.buf.length && !self.done) await new Promise<void>((r) => (self.wake = r));
          const v = self.buf.shift();
          if (!v) return;
          yield v;
        }
      },
    };
  }
}
class Port implements HarnessPort {
  sessions: Session[] = [];
  specs: SessionSpec[] = [];
  async start(spec: SessionSpec) {
    this.specs.push(spec);
    const s = new Session(spec.resumeSessionId ?? `s${this.sessions.length + 1}`);
    this.sessions.push(s);
    return s;
  }
  async available() {
    return [];
  }
}

let dir: string;
let core: FakeCore;
let rules: string[];
let files: SendFile[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ducter-told-"));
  core = createFakeCore(join(dir, "data"));
  registerTaskTools(core);
  rules = [];
  files = [];
  core.record = (id, o) => {
    const said = saidSoFar(core.log, id).filter((x) => !o?.without?.includes(x.seq));
    return { text: [saidText(said, "en", (at) => at), ...rules].filter(Boolean).join("\n"), pictures: files.map((f) => f.path).join("\n"), files, news: o?.since ? recordNews(said, rules, o.since as RecordMark, "en", (at) => at) : "", mark: { rules: [...rules], changed: [] } };
  };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function open(harness: string) {
  const port = new Port();
  const runner = createRunner(core, { harness: port, newId: () => "treport1" });
  const { taskId } = await runner.openTask({ persona: "p1", title: "The yearly report", brief: BRIEF, harness });
  await runner.whenStarted(taskId);
  return { port, runner, id: taskId };
}
const all = (s: Session) => s.sent.map((x) => x.text).join("\n");
const copies = (text: string, what = WANT) => text.split(what).length - 1;
const LIST = "What the person has said about this work that still holds";

/** The agent answered and its turn is over: it has what was said to it. */
async function read(port: Port, id: string) {
  await core.call("report_to_main", { state: "blocked", summary: "waiting", questions: [] }, id);
  const s = port.sessions.at(-1)!;
  s.emit({ role: "assistant", text: "Done." });
  s.emit({ role: "system", text: "turn completed", turnEnd: true, raw: { kind: "turn_ended", outcome: "completed" } });
  await Bun.sleep(30);
}

/** Ten rounds, and a compaction after the third, sixth and ninth. */
async function tenRounds(port: Port, runner: Awaited<ReturnType<typeof open>>["runner"], id: string) {
  const s = port.sessions[0]!;
  await runner.send(id, WANT, undefined, "user");
  for (let n = 1; n <= 10; n++) {
    await runner.send(id, `Round ${n}: look again.`, undefined, "partner");
    if (n % 3 === 0) {
      const had = s.sent.length;
      s.working = true;
      s.emit(compacted);
      await waitFor(() => s.sent.length > had, "the words after a compaction");
      s.working = false;
    }
  }
  return s;
}

test("ten rounds and three compactions on an agent that keeps messages leave one copy of their words", async () => {
  const { port, runner, id } = await open("codex");
  const s = await tenRounds(port, runner, id);
  expect(copies(all(s))).toBe(1);
  expect(copies(all(s), LIST)).toBe(0); // it has the message itself
  expect(copies(all(s), BRIEF)).toBeLessThanOrEqual(1); // the first turn's; the rest is in its instructions
  await runner.dispose();
});

test("on an agent that keeps none, one copy after each compaction, and none at the rounds between", async () => {
  const { port, runner, id } = await open("claude-code");
  const s = await tenRounds(port, runner, id);
  expect(copies(all(s), LIST)).toBe(3);
  expect(s.sent.filter((x) => x.text.includes(LIST)).every((x) => x.mode === "steer" && x.text.includes("just compacted"))).toBe(true);
  expect(copies(all(s), "<brief>")).toBeLessThanOrEqual(1);
  await runner.dispose();
});

test("an agent nothing is known of hears the list and the brief after every one", async () => {
  expect(HARNESS_FACTS.pi?.afterCompaction).toBeUndefined();
  const { port, runner, id } = await open("pi");
  const before = copies(all(port.sessions[0]!), "<brief>");
  const s = await tenRounds(port, runner, id);
  expect(copies(all(s), LIST)).toBe(3);
  expect(copies(all(s), "<brief>") - before).toBe(3);
  await runner.dispose();
});

test("once enough was said since, the agent lets the message go at a compaction, and it hears it again", async () => {
  const { port, runner, id } = await open("codex");
  const s = port.sessions[0]!;
  await runner.send(id, WANT, undefined, "user");
  await runner.send(id, `A table: ${"9".repeat(4 * 20_000)}`, undefined, "partner");
  s.emit(compacted);
  await runner.send(id, "Round 1", undefined, "partner").then(() => waitFor(() => all(s).includes("Round 1"), "the round"));
  await runner.send(id, "Round 2", undefined, "partner");
  expect(copies(all(s), LIST)).toBe(1);
  await runner.dispose();
});

test("a restart, a switch of agent, and a model change each say it whole again, and a message on its way isn't in it twice", async () => {
  const { port, runner, id } = await open("codex");
  await runner.send(id, WANT, undefined, "user");
  await read(port, id);
  await runner.switchBody!(id, "codex", "gpt-6-luna");
  await runner.send(id, "Two pages at most.", undefined, "user");
  const reopened = port.sessions.at(-1)!;
  expect(copies(all(reopened), "Two pages at most.")).toBe(1);
  expect(port.sessions.length).toBe(2);
  expect(copies(all(reopened), LIST)).toBe(1);
  await read(port, id);
  await runner.switchBody!(id, "claude-code");
  await runner.send(id, "Go on once more.", undefined, "partner");
  // The record of the steps so far goes with it (D1146) and has the words in passing; the list says they hold.
  expect(all(port.sessions.at(-1)!).indexOf(LIST)).toBe(0);
  await runner.dispose();

  const next = new Port();
  const again = createRunner(core, { harness: next, newId: () => "x" });
  await waitFor(() => core.tasks.get(id), "the task");
  await again.send(id, "And a cover.", undefined, "user");
  const text = all(next.sessions.at(-1)!);
  expect(copies(text, LIST)).toBe(1);
  expect(copies(text)).toBe(1);
  await again.dispose();
});

test("a rule that came since is said once, by itself", async () => {
  const { port, runner, id } = await open("codex");
  await runner.send(id, WANT, undefined, "user");
  rules = ["Speak only when a chapter is done."];
  for (let n = 0; n < 3; n++) await runner.send(id, `Round ${n}`, undefined, "partner");
  const s = port.sessions[0]!;
  expect(copies(all(s), "Speak only when a chapter is done.")).toBe(1);
  expect(all(s)).toContain("Since you got it:\n- new: Speak only when a chapter is done.");
  expect(copies(all(s), LIST)).toBe(0);
  await runner.dispose();
});

test("words that may not have arrived are said again", async () => {
  const { port, runner, id } = await open("codex");
  await runner.send(id, WANT, undefined, "user");
  await read(port, id);
  await runner.switchBody!(id, "codex", "gpt-6-luna");
  const start = port.start.bind(port);
  port.start = async (spec) => {
    const s = await start(spec);
    s.fail = new Error("the pipe broke");
    return s;
  };
  await runner.send(id, "Round 1", undefined, "partner").catch(() => {});
  await runner.send(id, "Round 2", undefined, "partner").catch(() => {});
  expect(copies(all(port.sessions.at(-1)!), LIST)).toBe(1);
  await runner.dispose();
});

test("the pictures they gave go with the list, by the path the agent opens them at", async () => {
  const path = join(dir, "cover.png");
  writeFileSync(path, "x");
  files = [{ path, name: "cover.png" }];
  const { port, runner } = await open("claude-code");
  const first = port.sessions[0]!.sent[0]!;
  expect(first.text).toContain(path);
  expect(first.files).toEqual(files);
  await runner.dispose();
});

test("what an agent keeps is counted as it counts, with room to spare, and never guessed", () => {
  const session = {};
  expect(inputTokens("字字")).toBe(2);
  expect(stillTold("codex", { session, since: 15_000, mark: 0 })).toBe(true);
  expect(stillTold("codex", { session, since: 15_001, mark: 0 })).toBe(false);
  expect(stillTold("claude-code", { session, since: 1, mark: 0 })).toBe(false);
  expect(stillTold("someone-new", { session, since: 1, mark: 0 })).toBe(false);
  expect(stillTold("codex", undefined)).toBe(false);
  // A session opened before its brief was written never had it in its instructions.
  expect(stillInstructed("codex", "Your brief comes as your first message.", BRIEF)).toBe(false);
  expect(stillInstructed("codex", `<brief>${BRIEF}</brief>`, BRIEF)).toBe(true);
  expect(stillInstructed("pi", `<brief>${BRIEF}</brief>`, BRIEF)).toBe(false);
});
