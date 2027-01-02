// D838 (#437): the web's 在对话里找 / Find in the conversation: its pages append, a stale answer
// is dropped, and the sheet's shared shapes hold at every width. (The drawn line and the landed
// tap are walked end to end in .shots/conv-find and covered by the Mac's view test.)
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(import.meta.dir, "../static/app.css"), "utf8");

describe("the conversation find (D838)", () => {
  test("a page appends, a stale answer is dropped", async () => {
    const { CF, applyConvFind, resetConvFind } = await import("../src/conv-find-state.ts");
    resetConvFind();
    CF.asked = "cf1";
    CF.hits = [{ seq: 40, ts: "", partner: "default", who: "partner", snippet: "greenhouse 40", marks: [[0, 10]] }];
    expect(applyConvFind({ t: "conv_find_result", id: "cf1", q: "greenhouse", hits: [{ seq: 39, ts: "", partner: "default", who: "you", snippet: "greenhouse 39", marks: [[0, 10]] }], more: true })).toBe(true);
    expect(CF.hits.map((h) => h.seq)).toEqual([39]);
    CF.asked = "cf2";
    expect(applyConvFind({ t: "conv_find_result", id: "cf2", q: "greenhouse", beforeSeq: 39, hits: [{ seq: 20, ts: "", partner: "default", who: "you", snippet: "greenhouse 20", marks: [[0, 10]] }], more: false })).toBe(true);
    expect(CF.hits.map((h) => h.seq)).toEqual([39, 20]);
    expect(applyConvFind({ t: "conv_find_result", id: "old", q: "greenhouse", hits: [], more: false })).toBe(false);
    expect(CF.hits.map((h) => h.seq)).toEqual([39, 20]);
    expect(CF.more).toBe(false);
    // D1326: how far back a short word was looked for goes with the answer it came with.
    expect(CF.backTo).toBeUndefined();
    applyConvFind({ t: "conv_find_result", id: "cf2", q: "qz", hits: [], more: false, backTo: "2026-12-01T00:00:00Z" });
    expect(CF.backTo).toBe("2026-12-01T00:00:00Z");
    resetConvFind();
    expect(CF.backTo).toBeUndefined();
  });

  test("the sheet and its rows wear the shared shapes at every width", () => {
    expect(css).toMatch(/\.sheet-frame\.conv-find-sheet \{ max-width: 720px; \}/);
    expect(css).toMatch(/\.cf-hit\.at \{ background: var\(--sunken\)/);
    expect(css).toMatch(/\.cf-line mark[^}]*background: var\(--highlight\)/);
    expect(css).toMatch(/@media \(max-width: 699px\) \{\n  \.sheet-frame\.conv-find-sheet \{\n    top: 0;/);
  });
});
