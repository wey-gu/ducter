// D1221: the card that asks before an Auto may do more, read back into its lines (auto-ask.ts), from the
// words the home really writes. The Mac reads the same fixture (autoask_test.go).
import { expect, test } from "bun:test";
import fixture from "../../../packages/protocol/fixtures/auto-words.json";
import { autoAsk, CASES, type Lang } from "../demo-auto-words-cases.ts";
import { ASK_COLS, autoAskLead, autoAskWords, cutLine, openLines } from "../src/auto-ask.ts";

const LANGS: Lang[] = ["zh", "en"];
const card = (l: Lang, c: (typeof CASES)[number]) => ({ ...autoAsk(c, l), keep: { id: "k", title: "t", ...autoAsk(c, l).keep } }) as never as Parameters<typeof autoAskWords>[0];

test("the fixture is what the home writes today (bun apps/web/demo-auto-words-cases.ts makes it)", () => {
  for (const l of LANGS) for (const c of CASES) expect(JSON.parse(JSON.stringify(autoAsk(c, l)))).toEqual((fixture as never as Record<string, Record<string, never>>)[l]![c]);
});

test("every line is read back whole, and what lets it do more is apart and first", () => {
  const want = { short: [1, 0], six: [4, 6], long: [2, 0], whole: [0, 28], joined: [2, 1] } as const;
  for (const l of LANGS)
    for (const [c, n] of Object.entries(want)) {
      const d = card(l, c as "six");
      const w = autoAskWords(d)!;
      expect([w.wide.length, w.rest.length]).toEqual([...n]);
      for (const x of [...w.wide, ...w.rest]) expect(d.question).toContain(x.line);
      expect(w.wide.map((x) => !!x.removed)).toEqual(w.wide.map((x) => !!x.removed).sort());
    }
});

test("a card whose lines aren't the ones its record names, or in another form, stands as written", () => {
  for (const l of LANGS) {
    const d = card(l, "six");
    const less = { ...d, keep: { ...d.keep!, words: { ...d.keep!.words!, wide: d.keep!.words!.wide!.slice(1) } } };
    expect(autoAskWords(less)).toBeUndefined();
    expect(autoAskWords({ ...d, question: `${d.question}\n\nmore` })).toBeUndefined();
    // A line's own words that look like the fold's heading can't hide what lets it do more.
    expect(autoAskWords({ ...d, question: d.question.replace(/\n\n(加上|Added)/, `\n\n${l === "zh" ? "这次一起改的还有：" : "The rest of this change:"}\n\n$1`) })).toBeUndefined();
    expect(autoAskLead(d)).not.toContain("\n");
  }
});

test("long lines are cut at a word's end, and fewer of them stand open", () => {
  expect(cutLine("short")).toBeUndefined();
  const en = cutLine("word ".repeat(100))!;
  expect(en.length).toBeLessThanOrEqual(ASK_COLS + 1);
  expect(en).toMatch(/word…$/);
  expect(cutLine("字".repeat(300))).toBe(`${"字".repeat(ASK_COLS / 2)}…`);
  expect(openLines(Array(9).fill({ line: "a" }))).toBe(4);
  expect(openLines(Array(9).fill({ line: "a".repeat(900) }))).toBe(2);
});
