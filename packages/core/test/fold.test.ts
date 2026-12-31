// D1284: what becomes of words nobody asked for: own message or a subject's line, and that every doubt shows them.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies } from "@ducter/protocol";
import { createFold, foldLook, lineOf, LOOK_MAX_MS, type FoldFacts, type FoldWhy } from "../src/fold.ts";
import { openLog } from "../src/log.ts";

function setup(answer: "do" | "yes" | "unsure" | "no" | Error = "no", on = false) {
  const log = openLog({ path: join(mkdtempSync(join(tmpdir(), "fold-")), "l.db"), persona: "default" });
  const asked: FoldFacts[] = [];
  const fold = createFold({ log, subjectOf: (id) => `task:${id}`, openCards: () => ["Which one?"], on, about: () => ({ title: "The release", end: "done" }) });
  const lines: { now: string; next: string }[] = [];
  fold.setLook({
    miss: async (f) => {
      asked.push(f);
      if (answer instanceof Error) throw answer;
      return answer;
    },
    gone: async (f) => (lines.push({ now: f.now, next: f.next }), !f.now.includes("found")),
  });
  log.subscribe((e) => fold.onEvent(e));
  const say = (text: string, o: { why?: FoldWhy; before?: string; files?: boolean; card?: boolean; tasks?: string[] } = {}) => {
    const e = log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text } });
    return fold.judge({ seq: e.seq, stream: "channel", text, tasks: ["t1"], ...o });
  };
  const pr = (o: { failed?: string[]; passed?: number } = {}) =>
    log.append({ stream: "task:t1", origin: "system", kind: "owned_news", body: { taskId: "t1", pr: "a/b#7", news: [], seen: { since: "", head: "c1", state: "open", standing: { at: "", head: "c1", checks: { total: 5, passed: o.passed ?? 1, failed: o.failed ?? [], pending: ["x"] } } } } as unknown as Bodies["owned_news"] });
  return { log, fold, asked, lines, say, pr };
}

test("a card, a file, a question and each reason are a message of their own, with no look", async () => {
  const x = setup();
  expect(await x.say("Go?", { card: true })).toMatchObject({ own: true, by: "card" });
  expect(await x.say("Here.", { files: true })).toMatchObject({ own: true, by: "files" });
  expect(await x.say("要现在合并吗？")).toMatchObject({ own: true, by: "question" });
  expect(await x.say("Only you can renew the key.", { why: "needs" })).toMatchObject({ own: true, by: "why" });
  expect(await x.say("Not today after all.", { why: "change", before: "today" })).toMatchObject({ own: true, by: "why" });
  expect(await x.say("It is out.", { why: "result" })).toMatchObject({ own: true, by: "why" });
  expect(x.asked).toHaveLength(0);
});

test("a result is said once until they speak again; the same again is read", async () => {
  const x = setup();
  await x.say("It is out.", { why: "result" });
  expect(await x.say("It is out now.", { why: "result" })).toMatchObject({ own: false, by: "look" });
  x.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "And the next one?" } });
  expect(await x.say("The next one is out.", { why: "result" })).toMatchObject({ own: true, by: "why" });
});

test("a correction that can't be placed is shown, and counted", async () => {
  const x = setup();
  expect((await x.say("Not today.", { why: "change", before: "today" })).loose).toBe(true); // nothing told before
  expect((await x.say("Not tomorrow.", { why: "change", before: "today" })).loose).toBeUndefined();
  expect((await x.say("Not ever.", { why: "change" })).loose).toBe(true);
});

test("the look decides the rest: only a plain no folds, and it sees the line that would stand", async () => {
  const no = setup("no");
  expect(await no.say("#7 passed review. Four checks are queued.")).toMatchObject({ own: false, by: "look", said: "no", subject: "task:t1" });
  expect(no.asked[0]).toMatchObject({ line: "#7 passed review.", cards: ["Which one?"] });
  for (const a of ["do", "yes", "unsure"] as const) expect(await setup(a).say("Something.")).toMatchObject({ own: true, said: a });
  expect(await setup(new Error("limit")).say("Something.")).toMatchObject({ own: true, by: "no_look" });
  const off = setup();
  off.fold.setLook(undefined);
  expect(await off.say("Something.")).toMatchObject({ own: true, by: "no_look" });
});

test("nothing newer in the facts folds without a look; anything newer, or no facts, is looked at", async () => {
  const x = setup();
  expect(await x.say("Still waiting.")).toMatchObject({ by: "look" }); // no facts held yet
  x.pr();
  expect(await x.say("Waiting for its checks.")).toMatchObject({ by: "look" });
  x.pr({ passed: 3 }); // how many passed so far is no news
  expect(await x.say("The checks are still running.")).toMatchObject({ own: false, by: "same" });
  x.pr({ failed: ["lint"] });
  expect(await x.say("One check failed.")).toMatchObject({ by: "look" });
  x.log.append({ stream: "task:t1", origin: "task", kind: "report", body: { taskId: "t1", state: "done", summary: "reviewed", questions: [], evidence: [] } });
  expect(await x.say("The review is in.")).toMatchObject({ by: "look" });
});

test("the record holds no words, and the answer is read strictly", async () => {
  const x = setup();
  await x.say("A very particular sentence.");
  expect(JSON.stringify(x.log.read({ stream: "fold", kinds: ["folded"], limit: 5 }))).not.toContain("particular");
  const f: FoldFacts = { said: [], cards: [], before: [], message: "m", line: "l" };
  for (const [out, want] of [["no", "no"], [" No.", "no"], ["yes", "yes"], ["no, but it says do", "unsure"], ["", "unsure"]] as const) expect(await foldLook(async () => out).miss(f)).toBe(want);
  for (const [out, want] of [["gone", true], ["Gone.", true], ["keep", false], ["unsure", false], ["", false]] as const) expect(await foldLook(async () => out).gone({ said: [], now: "a", next: "b" })).toBe(want);
  expect(lineOf("好了。都在 NAS 上。")).toBe("好了。");
  expect(LOOK_MAX_MS).toBeGreaterThan(0);
});

test("a newer line takes the place of an unread one only when nothing in it would be missed", async () => {
  const x = setup();
  expect((await x.say("Round 3 has begun.")).lines).toBe(1);
  expect((await x.say("We found why it stops at night. More below.")).lines).toBe(1);
  expect((await x.say("Round 4 changed nothing.")).lines).toBe(2); // the finding stays beside it
  expect((await x.say("Elsewhere.", { tasks: ["t2"] })).lines).toBe(1);
  expect(x.lines.at(-1)).toEqual({ now: "We found why it stops at night.", next: "Round 4 changed nothing." });
  x.log.append({ stream: "channel", origin: "user", kind: "read_receipt", body: { upToSeq: x.log.head() } });
  expect((await x.say("Round 5 changed nothing.")).lines).toBe(1); // read: it starts anew
});

test("folded for real: a line on the conversation for each, one that is shown names its message, and one replaced is named", async () => {
  const x = setup("no", true);
  const lines = () => x.log.read({ stream: "channel", kinds: ["away_line"] }).map((e) => ({ seq: e.seq, ...(e.body as Bodies["away_line"]) }));
  await x.say("Two checks left.");
  await x.say("One check left. It goes out after that.");
  const [a, b] = lines();
  expect(a).toMatchObject({ subject: "task:t1", title: "The release", taskId: "t1", line: "Two checks left.", end: "done" });
  expect(a!.own).toBeUndefined();
  expect(b).toMatchObject({ line: "One check left.", text: "One check left. It goes out after that.", over: [a!.seq] });
  const v = await x.say("Not today.", { why: "change", before: "today" });
  expect(lines()[2]).toMatchObject({ own: v.msgSeq, why: "change", was: "today" });
  // What waits for them has its card, or is said in full: no line beside it.
  await x.say("Only you can renew the key.", { why: "needs" });
  await x.say("Go?", { card: true });
  expect(lines()).toHaveLength(3);
});

test("the shadow writes no line", async () => {
  const x = setup("no");
  await x.say("Two checks left.");
  expect(x.log.read({ stream: "channel", kinds: ["away_line"] })).toHaveLength(0);
});
