// D1284: the rows of "While you were away": one per subject, what changed and ended first, nothing dropped.
import { expect, test } from "bun:test";
import type { AwayLine } from "../src/index.ts";
import { type AwayAt, awayOwn, awayRest, awayRows, awayWords, wasAway } from "../src/away.ts";

const at = (seq: number, subject: string, o: Partial<AwayLine> = {}): AwayAt => ({ seq, ts: new Date(Date.UTC(2026, 11, 31, 8, seq)).toISOString(), body: { subject, title: subject, line: `line ${seq}`, ...o } });

test("one row for each subject: the newest line stands, what it replaced is behind, what it didn't stands beside", () => {
  const rows = awayRows([at(1, "a"), at(2, "b"), at(3, "a", { over: [1] }), at(4, "a")]);
  expect(rows.map((r) => r.subject)).toEqual(["a", "b"]);
  expect(rows[0]!.stand.map((l) => l.seq)).toEqual([4, 3]);
  expect(rows[0]!.behind.map((l) => l.seq)).toEqual([1]);
});

test("changed, then what didn't work, then done, then worth its own message, then the newest", () => {
  const rows = awayRows([at(1, "said", { own: 101 }), at(2, "done", { end: "done" }), at(3, "changed", { own: 103, why: "change", was: "today" }), at(4, "old"), at(5, "failed", { end: "failed" }), at(6, "new")]);
  expect(rows.map((r) => r.subject)).toEqual(["changed", "failed", "done", "said", "new", "old"]);
  expect(rows.map((r) => r.mark)).toEqual(["changed", "failed", "done", "said", undefined, undefined]);
  expect(awayOwn([at(1, "said", { own: 101 }), at(2, "x")])).toEqual([101]);
});

test("a row and what opening it adds say everything once", () => {
  const own = at(1, "a", { own: 9, line: "It is out.", text: "It is out. Everyone gets it by noon.\n\n- one\n- two" });
  expect(awayWords(own)).toBe("It is out. Everyone gets it by noon.");
  expect(awayRest(own)).toBe("- one\n- two");
  const line = at(2, "a", { line: "Two left.", text: "Two left. Then it goes out." });
  expect([awayWords(line), awayRest(line)]).toEqual(["Two left.", "Then it goes out."]);
  // A line that was cut: opening it says the whole.
  expect(awayRest(at(3, "a", { line: "Two le…", text: "Two left of the four." }))).toBe("Two left of the four.");
  expect(awayRest(at(4, "a"))).toBe("");
});

test("away: read five minutes or more after the first line came", () => {
  const l = [at(1, "a"), at(2, "a")];
  expect(wasAway(l)).toBe(false);
  expect(wasAway(l, at(5, "a").ts)).toBe(false);
  expect(wasAway(l, at(6, "a").ts)).toBe(true);
});
