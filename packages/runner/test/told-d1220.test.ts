// D1220: what the person has said goes into a session once for as long as it remembers it. On hel it was
// said again at every round and every compaction, 196 of them in three days on one task, until the copies
// alone filled over half of what its agent kept. The work here is made up: a report, not code.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessEvent, HarnessPort, HarnessSession, SendFile, SessionLinks, SessionSpec } from "@ducter/protocol/src/internal.ts";
import { HARNESS_FACTS } from "@ducter/protocol/src/harness-facts.ts";
import { recordNews, saidSoFar, saidText, type RecordMark } from "../../core/src/said-so-far.ts";
import { createRunner, registerTaskTools } from "../src/index.ts";
import { empties, inputTokens, Memory } from "../src/told.ts";
import { createFakeCore, waitFor, type FakeCore } from "./fake-core.ts";

const WANT = "Every figure in the report names the survey it came from.";
const BRIEF = "Write the yearly report of the reading club.";
const compacted: HarnessEvent = { role: "system", text: "compaction completed", raw: { kind: "compaction_ended", outcome: "completed", trigger: "auto" } };

class Session implements HarnessSession {
  sent: { text: string; mode: string; files?: SendFile[]; id?: string }[] = [];
  /** The next send waits for this, then fails with `fail`. */
  slow?: Promise<void>;
  linkKey?: string;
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
  async send(text: string, mode: "turn" | "steer" | "queue" = "turn", _images?: unknown, files?: SendFile[], id?: string) {
    const f = this.fail;
    this.fail = undefined;
    const slow = this.slow;
    this.slow = undefined;
    if (slow) await slow;
    if (f) throw f;
    this.sent.push({ text, mode, ...(files ? { files } : {}), ...(id ? { id } : {}) });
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

/** A home on this Log whose sessions outlive it: the next home takes the same process up. */
function lasting() {
  const rows = new Map<string, any>();
  (core.log as { sessionLinks?: SessionLinks }).sessionLinks = {
    get: (id: string) => rows.get(id),
    put: (r: any) => void rows.set(r.taskId, structuredClone(r)),
    advance: (id: string, key: string, n: number, state: () => unknown, fn?: () => void) => {
      fn?.();
      const r = rows.get(id);
      if (r?.key === key) (r.n = n), (r.state = structuredClone(state()));
    },
    drop: (id: string, key: string) => void (rows.get(id)?.key === key && rows.delete(id)),
    list: () => [...rows.values()],
  } as unknown as SessionLinks;
  let held: Session | undefined;
  class Lasting extends Port {
    override async start(spec: SessionSpec) {
      const s = await super.start(spec);
      s.linkKey = `k${this.specs.length}`;
      return (held = s);
    }
    async attach() {
      const s = new Session(held!.id);
      s.linkKey = held!.linkKey;
      this.sessions.push(s);
      return { session: s, more: false };
    }
  }
  return { rows, port: () => new Lasting() as Port };
}

test("a session begun before its brief was written, taken up again after a restart, gets the brief at its next compaction", async () => {
  const l = lasting();
  const first = l.port();
  const runner = createRunner(core, { harness: first, newId: () => "treport1", parkIdleMs: 0 });
  let write = (_: string) => {};
  const card = await runner.openTaskEarly!({ persona: "p1", title: "The yearly report", harness: "codex" }, new Promise((r) => (write = r)));
  await waitFor(() => first.sessions.length === 1, "its session");
  write(BRIEF);
  await runner.whenStarted(card.taskId);
  expect(first.specs[0]!.appendSystemPrompt ?? "").not.toContain(BRIEF);
  await runner.dispose();
  const next = l.port();
  const again = createRunner(core, { harness: next, newId: () => "x", parkIdleMs: 0 });
  await waitFor(() => next.sessions.length === 1, "taken up");
  next.sessions[0]!.emit(compacted);
  await Bun.sleep(20);
  await again.send(card.taskId, "Round 1", undefined, "partner");
  expect(copies(all(next.sessions[0]!), BRIEF)).toBe(1);
  // Said once: an agent that keeps messages has it in one now.
  next.sessions[0]!.emit(compacted);
  await Bun.sleep(20);
  await again.send(card.taskId, "Round 2", undefined, "partner");
  expect(copies(all(next.sessions[0]!), BRIEF)).toBe(1);
  await again.dispose();
});

test("one begun with its brief is known to have it after a restart, and isn't sent it", async () => {
  const l = lasting();
  const first = l.port();
  const runner = createRunner(core, { harness: first, newId: () => "treport1", parkIdleMs: 0 });
  const { taskId } = await runner.openTask({ persona: "p1", title: "The yearly report", brief: BRIEF, harness: "codex" });
  await runner.whenStarted(taskId);
  await runner.dispose();
  const next = l.port();
  const again = createRunner(core, { harness: next, newId: () => "x", parkIdleMs: 0 });
  await waitFor(() => next.sessions.length === 1, "taken up");
  next.sessions[0]!.emit(compacted);
  await Bun.sleep(20);
  await again.send(taskId, "Round 1", undefined, "partner");
  expect(all(next.sessions[0]!)).toContain("just compacted");
  expect(copies(all(next.sessions[0]!), BRIEF)).toBe(0);
  await again.dispose();
});

test("what a Stop made the agent drop, the list and the saved progress after a compaction, is said again", async () => {
  const { port, runner, id } = await open("claude-code");
  const s = port.sessions[0]!;
  await runner.send(id, WANT, undefined, "user");
  await core.call("checkpoint", { text: "Chapters one and two are written." }, id);
  s.working = true;
  s.emit(compacted);
  await waitFor(() => all(s).includes(LIST), "the list, steered in");
  const lost = s.sent.at(-1)!;
  expect(lost.mode).toBe("steer");
  s.emit({ role: "system", raw: { kind: "input_dropped", reason: "aborted", inputId: lost.id } });
  s.working = false;
  await Bun.sleep(20);
  s.sent = [];
  await runner.send(id, "Round 1", undefined, "partner");
  expect(copies(all(s), LIST)).toBe(1);
  expect(copies(all(s), "Chapters one and two are written.")).toBe(1);
  await runner.dispose();
});

test("the saved progress that was to go with a send that failed goes with the next", async () => {
  const { port, runner, id } = await open("claude-code");
  const s = port.sessions[0]!;
  await core.call("checkpoint", { text: "Chapters one and two are written." }, id);
  await read(port, id);
  s.emit(compacted); // between turns: it waits for the next words
  await Bun.sleep(20);
  s.sent = [];
  s.fail = new Error("the pipe broke");
  await runner.send(id, "Round 1", undefined, "partner").catch(() => {});
  await Bun.sleep(20);
  await runner.send(id, "Round 2", undefined, "partner").catch(() => {});
  const got = port.sessions.flatMap((x) => x.sent.map((m) => m.text)).join("\n");
  expect(copies(got, "Chapters one and two are written.")).toBe(1);
  await runner.dispose();
});

test("a failed send is known even when another began meanwhile", async () => {
  const { port, runner, id } = await open("codex");
  const s = port.sessions[0]!;
  await runner.send(id, WANT, undefined, "user");
  await read(port, id);
  await runner.switchBody!(id, "codex", "gpt-6-luna");
  let go = () => {};
  const start = port.start.bind(port);
  port.start = async (spec) => {
    const n = await start(spec);
    n.slow = new Promise<void>((r) => (go = r));
    n.fail = new Error("the pipe broke");
    return n;
  };
  const one = runner.send(id, "Round 1", undefined, "partner").catch(() => {});
  await waitFor(() => port.sessions.length === 2, "opened again");
  const b = port.sessions[1]!;
  await Bun.sleep(20);
  b.working = true;
  b.emit(compacted); // steered in while the first is on its way
  await waitFor(() => b.sent.length === 1, "the words after a compaction");
  b.working = false;
  go();
  await one;
  await Bun.sleep(20);
  b.sent = [];
  await runner.send(id, "Round 2", undefined, "partner").catch(() => {});
  expect(copies(all(port.sessions.at(-1)!), LIST)).toBe(1);
  await runner.dispose();
});

test("a conversation the person cleared has nothing in it: the list comes with the next words, never in the command", async () => {
  const { port, runner, id } = await open("claude-code");
  const s = port.sessions[0]!;
  await runner.send(id, WANT, undefined, "user");
  await read(port, id);
  s.sent = [];
  await runner.send(id, "/clear", undefined, "user");
  expect(s.sent.at(-1)!.text.trim()).toBe("/clear");
  s.emit({ role: "system", text: "turn completed", turnEnd: true, raw: { kind: "turn_ended", outcome: "completed" } });
  await Bun.sleep(20);
  await runner.send(id, "Round 1", undefined, "partner");
  await runner.send(id, "Round 2", undefined, "partner");
  expect(copies(all(s), LIST)).toBe(1);
  expect(copies(all(s), BRIEF)).toBe(0); // in its instructions
  expect(empties("claude-code", "/new ")).toBe(true);
  expect(empties("claude-code", "/clearance-check")).toBe(false);
  expect(empties("codex", "/clear")).toBe(false); // text, to an agent that takes no commands
  await runner.dispose();
});

test("a context that shrank by half with no compaction said has lost something, whatever emptied it", async () => {
  const { port, runner, id } = await open("claude-code");
  const s = port.sessions[0]!;
  await runner.send(id, WANT, undefined, "user");
  const size = (contextTokens: number) => s.emit({ role: "system", usage: { contextTokens } } as HarnessEvent);
  size(60_000), size(58_000);
  await Bun.sleep(20);
  await runner.send(id, "Round 1", undefined, "partner");
  expect(copies(all(s), LIST)).toBe(0);
  size(20_000);
  await Bun.sleep(20);
  await runner.send(id, "Round 2", undefined, "partner");
  expect(copies(all(s), LIST)).toBe(1);
  await runner.dispose();
});

test("what an agent keeps is counted as it counts, with room to spare, and never guessed", () => {
  const session = {};
  const told = (since: number) => {
    const m = new Memory();
    m.opened(session, `<brief>${BRIEF}</brief>`, BRIEF);
    m.tell(session, 0);
    m.input(session, "9".repeat(4 * since));
    return m;
  };
  const after = (harness: string, since: number) => {
    const m = told(since);
    m.compacted(session, harness);
    return { list: !!m.has(session), brief: m.hasBrief(session, BRIEF) };
  };
  expect(inputTokens("字字")).toBe(2);
  expect(after("codex", 15_000)).toEqual({ list: true, brief: true });
  expect(after("codex", 15_001)).toEqual({ list: false, brief: true });
  expect(after("claude-code", 1)).toEqual({ list: false, brief: true });
  expect(after("someone-new", 1)).toEqual({ list: false, brief: false });
});

test("nothing is known of a session this place wasn't told of, or of a brief that isn't the one it holds", () => {
  const m = new Memory();
  expect([m.has({}), m.hasBrief({}, BRIEF), m.hasBrief(undefined, BRIEF)]).toEqual([undefined, false, false]);
  const [a, b] = [{}, {}];
  m.opened(a, "Your brief comes as your first message.", BRIEF);
  expect(m.hasBrief(a, BRIEF)).toBe(false);
  m.opened(a, `<brief>${BRIEF}</brief>`, BRIEF);
  m.tell(a, 1);
  expect([m.has(a), m.hasBrief(a, BRIEF), m.hasBrief(a, "Another one.")]).toEqual([{ mark: 1, since: 0 } as never, true, false]);
  expect([m.has(b), m.hasBrief(b, BRIEF)]).toEqual([undefined, false]);
  // Taken up by another home: only what the one that opened it noted down.
  const note = m.note();
  m.attached(b, undefined);
  expect([m.has(b), m.hasBrief(b, BRIEF)]).toEqual([undefined, false]);
  m.attached(b, note);
  expect([m.has(b), m.hasBrief(b, BRIEF)]).toEqual([undefined, true]);
});
