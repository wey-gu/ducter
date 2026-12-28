// D1221: the card that asks before an Auto may do more, drawn from the change it carries. The Mac
// reads the same fixture (autoask_test.go).
import { expect, test } from "bun:test";
import fixture from "../../../packages/protocol/fixtures/auto-words.json";
import { autoAsk, CASES, type Lang } from "../demo-auto-words-cases.ts";
import { ASK_COLS, cutLine, openLines } from "../src/auto-ask.ts";
import { autoAskLead, autoAskOf } from "../src/keep.tsx";
import { markdown } from "../src/markdown.ts";

const LANGS: Lang[] = ["zh", "en"];
type Card = Parameters<typeof autoAskOf>[0];
const card = (l: Lang, c: (typeof CASES)[number]) => ({ decisionId: "d", ...autoAsk(c, l), keep: { id: "k", title: "Bookshop", ...autoAsk(c, l).keep } }) as never as Card;

const shown = (d: Card) => JSON.stringify((autoAskOf(d)!.box as unknown as { props: object }).props);

test("the fixture is what the home writes today (bun apps/web/demo-auto-words-cases.ts makes it)", () => {
  for (const l of LANGS) for (const c of CASES) expect(JSON.parse(JSON.stringify(autoAsk(c, l)))).toEqual((fixture as never as Record<string, Record<string, never>>)[l]![c]);
});

test("the card is drawn from its data: its text may say anything", () => {
  for (const l of LANGS)
    for (const c of CASES) {
      const d = card(l, c);
      const other = { ...d, question: "Reworded." };
      expect(autoAskLead(other)).toContain("Bookshop");
      expect(shown(other)).toBe(shown(d));
    }
});

test("a card without its lines stands as its question is written", () => {
  const d = card("en", "six");
  const { lines: _l, ...words } = d.keep!.words!;
  expect(autoAskOf({ ...d, keep: { ...d.keep!, words } })).toBeUndefined();
  expect(autoAskLead({ keep: { ...card("en", "set").keep!, set: undefined } })).toBeUndefined();
  expect(autoAskLead({ keep: { id: "k", title: "t", ask: "stall" } })).toBeUndefined();
});

test("an Auto's words show their headings and lists, never the marks", () => {
  const html = markdown("Every morning.\n\n**Ask me first**\n- Refund a customer\n- Order from a supplier");
  expect(html).not.toContain("**");
  expect(html).toContain("<strong>Ask me first</strong>");
  expect(html.match(/<li>/g)).toHaveLength(2);
});

test("long lines are cut at a word's end, and fewer of them stand open", () => {
  expect(cutLine("short")).toBeUndefined();
  const en = cutLine("word ".repeat(100))!;
  expect(en.length).toBeLessThanOrEqual(ASK_COLS + 1);
  expect(en).toMatch(/word…$/);
  expect(cutLine("字".repeat(300))).toBe(`${"字".repeat(ASK_COLS / 2)}…`);
  expect(openLines(Array(9).fill({ text: "a" }))).toBe(4);
  expect(openLines(Array(9).fill({ text: "a".repeat(900) }))).toBe(2);
});
