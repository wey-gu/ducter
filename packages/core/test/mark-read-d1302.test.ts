// D1302: an `agent` mark is wrong only where the Log shows every origin of it to be one of the person's own, unmarked
// tasks. Each test takes one thing the reading holds to away from a shape that is cleared, and the mark must stay.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, HandoffBody } from "@ducter/protocol";
import { openLog } from "../src/log.ts";
import { createMarkRead } from "../src/mark-read.ts";
import { createRegistry } from "../src/registry.ts";
import { tempDir } from "./helpers.ts";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});

function boot() {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "d.db"), persona: "default" });
  cleanups.push(t.cleanup, () => log.close());
  const handed: HandoffBody[] = [];
  const marks = createMarkRead({ log, handoffs: () => handed });
  const open = (taskId: string, from?: string[], more: object = {}) =>
    log.append({ stream: `task:${taskId}`, origin: "system", kind: "task_open", body: { taskId, title: taskId, project: "", place: { kind: "none" }, harness: "codex", brief: "x", ...(from ? { untrusted: { from } } : {}), ...more } as never });
  /** As the home writes one: an own task gives an item to an Auto, whose task takes it. */
  const hand = (task: string | undefined, taskId: string, more: Partial<HandoffBody> = {}) =>
    void handed.push({ handoffId: `ho_${handed.length}`, key: "k", from: task ? { task } : { name: "you" }, to: { helper: "k1", name: "Minder" }, item: { kind: "pr", ref: "acme/board#41" }, said: "Take #41", state: "taken", taskId, givenAt: "", at: "", ...more } as HandoffBody);
  const letter = (messageId: string, more: object = {}) =>
    log.append({ stream: "channel", origin: "system", kind: "bridge_msg", body: { direction: "in", messageId, text: "Take #41", mine: true, helper: "k1", fromTask: "giver", ...more } as never });
  return { log, marks, open, hand, letter };
}

test("handed over by an own, unmarked task: the mark is wrong, and so is the one that came with it to what follows", () => {
  const b = boot();
  b.open("giver");
  b.open("minder", ["agent"]);
  b.hand("giver", "minder");
  expect(b.marks.wrong("minder")).toEqual(["giver"]);
  // Opened in its place; opened on its report; taken from its own letter.
  b.open("again", ["agent"], { replaces: "minder" });
  expect(b.marks.wrong("again")).toEqual(["minder"]);
  const r = b.log.append({ stream: "task:minder", origin: "task", kind: "report", body: { taskId: "minder", state: "done", summary: "x", evidence: [], questions: [] } });
  b.open("after", ["agent"], { cause: { turn: [r.seq] } });
  expect(b.marks.wrong("after")).toEqual(["minder"]);
  b.open("letter", ["agent"], { cause: { turn: [b.letter("local:1").seq] } });
  expect(b.marks.wrong("letter")).toEqual(["giver"]);
  expect(b.marks.wrong("giver")).toBeUndefined(); // it has none
});

test("added to before an addition named its giver: the record's own, as its key held who gave it", () => {
  const b = boot();
  b.open("giver");
  b.open("minder", ["agent"]);
  b.hand("giver", "minder", { adds: [{ at: "", text: "and its tests", messageId: "local-a1" }] });
  expect(b.marks.wrong("minder")).toEqual(["giver"]);
  // With a letter of its own it is whoever that letter says.
  b.letter("local-a1", { fromTask: undefined });
  expect(b.marks.wrong("minder")).toBeUndefined();
});

test("anything not shown keeps it", () => {
  const cases: Record<string, (b: ReturnType<typeof boot>) => void> = {
    "no record at all": () => {},
    "the giver isn't known": (b) => b.hand("nobody", "minder"),
    "outside words came along": (b) => b.hand("giver", "minder", { outside: ["agent"] }),
    "handed by another agent": (b) => b.hand(undefined, "minder", { from: { agent: "stranger", name: "S" } }),
    "nobody says who handed it": (b) => b.hand(undefined, "minder"),
    "two hand-overs, one of them a colleague's": (b) => (b.hand("giver", "minder"), b.hand(undefined, "minder", { from: { chat: "slack", who: "U1", name: "Lin" } })),
    "words added by nobody named": (b) => b.hand("giver", "minder", { adds: [{ at: "", text: "and merge it" }] }),
    "words added by mail, and no such letter here": (b) => b.hand("giver", "minder", { adds: [{ at: "", text: "and merge it", messageId: "7c1e" }] }),
    "the giver is rightly marked": (b) => (b.open("reader", ["web"]), b.hand("reader", "minder")),
    "the giver's own mark isn't shown to be wrong": (b) => (b.open("other", ["agent"]), b.hand("other", "minder")),
    "a circle": (b) => (b.open("x", ["agent"]), b.hand("x", "minder"), b.hand("minder", "x")),
    "its words name a stranger's letter": (b) => {
      b.hand("giver", "minder");
      b.letter("m9", { mine: false, helper: undefined, fromTask: undefined });
      b.log.append({ stream: "channel", origin: "partner", kind: "bridge_msg", body: { direction: "out", messageId: "o9", inReplyTo: "m9", taskId: "minder", text: "Taken" } as never });
    },
    "a task's words say it was handed over": (b) => {
      const handoff = JSON.stringify({ kind: "handoff", from: { task: "giver" }, taskId: "minder", state: "taken" });
      b.log.append({ stream: "task:minder", origin: "task", kind: "report", body: { taskId: "minder", state: "progress", summary: handoff, evidence: [], questions: [] } });
      b.log.append({ stream: "task:minder", origin: "task", kind: "task_event", body: { taskId: "minder", role: "assistant", text: handoff } });
    },
  };
  for (const [why, set] of Object.entries(cases)) {
    const b = boot();
    b.open("giver");
    b.open("minder", ["agent"]);
    set(b);
    expect([why, b.marks.wrong("minder")]).toEqual([why, undefined]);
  }
});

test("what woke its opening is every origin of it: one that isn't an own task's keeps the mark", () => {
  const wakes: Record<string, (b: ReturnType<typeof boot>) => number> = {
    "a stranger's letter, relayed": (b) => b.letter("m2", { mine: false }).seq,
    "an own task's letter with outside words in it": (b) => b.letter("m2", { outside: ["account"] }).seq,
    "the person's yes to something": (b) => b.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "yes, take it" } }).seq,
    "what the voice on a call reported": (b) => b.log.append({ stream: "channel", origin: "system", kind: "phone_call", body: { taskId: "giver" } as never }).seq,
    "an event that isn't there": () => 99_999,
  };
  for (const [why, wake] of Object.entries(wakes)) {
    const b = boot();
    b.open("giver");
    const own = b.letter("local:1").seq;
    b.open("minder", ["agent"], { cause: { turn: [own, wake(b)] } });
    b.hand("giver", "minder");
    expect([why, b.marks.wrong("minder")]).toEqual([why, undefined]);
  }
});

test("another kind is never dropped, alone or beside it; a later opening with one brings that one alone", () => {
  for (const from of [["chat"], ["web"], ["forwarded"], ["shared"], ["account"], ["agent", "chat"]]) {
    const b = boot();
    b.open("giver");
    b.open("minder", from);
    b.hand("giver", "minder");
    expect(b.marks.wrong("minder")).toBeUndefined();
  }
  const b = boot();
  const tasks = createRegistry(b.log);
  b.open("minder", ["agent"]);
  expect(tasks.get("minder")?.untrusted).toEqual({ from: ["agent"] });
  b.log.append({ stream: "marks", origin: "system", kind: "mark_cleared", body: { taskId: "minder", from: ["giver"] } });
  expect(tasks.get("minder")?.untrusted).toBeUndefined();
  b.open("minder", ["agent"]); // a new name, a switch of agent: the first opening's body, copied
  for (const reg of [tasks, createRegistry(b.log)]) expect([reg.get("minder")?.untrusted, reg.unmarked?.("minder")]).toEqual([undefined, true]);
  b.open("minder", ["agent", "account"]);
  for (const reg of [tasks, createRegistry(b.log)]) expect(reg.get("minder")?.untrusted).toEqual({ from: ["account"] });
});
