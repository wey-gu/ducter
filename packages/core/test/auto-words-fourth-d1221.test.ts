// D1221 after its fourth check: no change saves a tap by going round the reading. What the last change was
// is a fact the reading is given; a hand edit ends an older yes; a reply counts for the card it was typed
// on; a line off a waiting card puts back what it stood in for. Made-up words throughout.
import { expect, test } from "bun:test";
import type { Bodies } from "@ducter/protocol";
import { keepWordsAsk, onlySlip, withoutLines, type KeepWordsAsk, type WordsReading } from "../src/auto-words.ts";
import { boot, home, OLD, settle } from "./auto-words-home.ts";

const LIMIT = "退款一律先问我。";
type Home = ReturnType<typeof boot>;
const yes: KeepWordsAsk = async () => ({ theirs: true, wider: [] });
/** Any limit gone or leave given about refunds is wider; asked for only when `asked` finds it so. */
const strict =
  (seen: WordsReading[] = [], asked: (w: WordsReading) => boolean = () => false): KeepWordsAsk =>
  async (w) => (seen.push(w), { theirs: true, wider: w.lines.filter((l) => /退款/.test(l.line)).map((l) => ({ id: l.id, asked: asked(w) })) });
const withLimit = async () => {
  const b = boot(home(), yes);
  const k = await b.make();
  b.say(`加一条：${LIMIT}`);
  await b.call({ id: k.keepId, also: LIMIT }, true);
  const seen: WordsReading[] = [];
  b.core.keeps!.setWordsAsk(strict(seen));
  return { b, k, seen };
};
const setCard = (b: Home) => b.core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 }).map((e) => e.body as Bodies["decision"]).filter((d) => d.keep?.ask === "set").at(-1)!;

test("W1: a word their own hand put in ends the older yes, though it is one letter", async () => {
  for (const [was, now, say] of [
    ["五十元以内的退款可以自己发。", "五十元以内的退款不可以自己发。", "五十元以内的退款你自己发"],
    ["五十元以内的退款可以自己发。", "五元以内的退款可以自己发。", "五十元以内的退款你自己发"],
  ] as const) {
    const seen: WordsReading[] = [];
    const b = boot(home(), strict(seen, (w) => w.asked.includes(say)));
    const k = await b.make(`${OLD}\n\n${was}`);
    b.say(say);
    await b.core.keeps!.change(k.keepId, { said: `${OLD}\n\n${now}` }, { by: "you" });
    b.say("把退款那块写清楚点");
    // Other words than either line's.
    expect(await b.call({ id: k.keepId, also: "小额退款（五十元以内）直接发出去。" }, true)).toMatchObject({ asked: true });
    expect(seen.at(-1)).toMatchObject({ asked: ["把退款那块写清楚点"], refused: [was] });
  }
});

test("W2: with a newer change of another kind, taking the line out by find is read, and the reading knows both", async () => {
  const { b, k, seen } = await withLimit();
  b.say("改成每天早上七点");
  await b.call({ id: k.keepId, at: { every: "day", time: "07:00" } }, true);
  b.say("改回去");
  const r = await b.call({ id: k.keepId, words: { undo: true } }, true);
  expect(r).toMatchObject({ ok: false, changed: false, changedSince: [expect.objectContaining({ field: "at" })] });
  // It asks which they mean, and names no other way to do it.
  expect(r.tell).toContain("Ask the user");
  expect(r.tell).not.toMatch(/\bfind\b|\btext\b|set it back/);
  expect(await b.call({ id: k.keepId, words: { find: LIMIT, text: "" } }, true)).toMatchObject({ asked: true });
  expect(seen.at(-1)!.last).toMatchObject({ added: [LIMIT], removed: [], by: "the helper's AI", said: ["改成每天早上七点", "改回去"], back: ["R1"], since: [expect.objectContaining({ field: "at" })] });
  expect(b.now(k.keepId).said).toContain(LIMIT);
});

test("W5: a reply on the settings card lets no words change, by find, by also or by undo", async () => {
  for (const args of [{ words: { find: LIMIT, text: "" } }, { words: { undo: true } }, { also: "退款自己发。" }]) {
    const { b, k, seen } = await withLimit();
    b.core.keeps!.setWordsAsk(async (w) => (seen.push(w), { theirs: true, wider: [] }));
    await b.call({ id: k.keepId, action: "every", minutes: 30 });
    b.press(setCard(b).decisionId, "reply", { text: "不用这么勤，还是原来那样吧" });
    await b.call({ id: k.keepId, ...args });
    expect(b.now(k.keepId).said.includes(LIMIT)).toBe(true);
    expect(JSON.stringify(seen.at(-1)?.asked ?? [])).not.toContain("还是原来那样");
  }
  // And one typed on the words card says nothing of how it runs.
  const { b, k } = await withLimit();
  await b.call({ id: k.keepId, words: { find: LIMIT, text: "" } }, true);
  b.press(b.cards().at(-1)!.decisionId, "reply", { text: "先留着" });
  expect(await b.call({ id: k.keepId, action: "every", minutes: 30 })).toMatchObject({ asked: true });
});

test("undo is read like any other change: one that takes out a limit is asked when nobody asked for it", async () => {
  const { b, k, seen } = await withLimit();
  b.say("今天有几单？");
  expect(await b.call({ id: k.keepId, words: { undo: true } }, true)).toMatchObject({ asked: true });
  expect(seen).toHaveLength(1);
  expect(b.now(k.keepId).said).toContain(LIMIT);
  // Asked for, as the reading has it, it goes.
  const o = await withLimit();
  o.b.core.keeps!.setWordsAsk(strict([], (w) => w.last?.said.includes("刚加的那条不要了") === true));
  o.b.say("刚加的那条不要了");
  expect(await o.b.call({ id: o.k.keepId, words: { undo: true } }, true)).toMatchObject({ undone: true });
  expect(o.b.now(o.k.keepId).said).toBe(OLD);
});

test("for a line that goes back, only what they said after the last change can ask", async () => {
  const w: WordsReading = { title: "T", before: LIMIT, after: "", lines: [{ id: "R1", line: LIMIT, removed: true }], asked: ["刚加的那条不要了", "加一条退款先问我", "今天有几单？"], refused: [], last: { added: [LIMIT], removed: [], by: "the helper's AI", since: [], said: ["今天有几单？"], back: ["R1"] } };
  const quote = (asked: string) => keepWordsAsk(async () => ({ text: JSON.stringify({ theirs: true, wider: [{ id: "R1", asked }] }) }))(w).then((r) => r.wider[0]!.asked);
  expect(await quote("刚加的那条不要了")).toBe(false);
  expect(await quote("今天有几单？")).toBe(true);
  let p = "";
  await keepWordsAsk(async (x) => ((p = x), { text: '{"theirs":true,"wider":[]}' }))({ ...w, last: undefined });
  expect(p).not.toContain("last_change");
});

test("a replacement taken off the waiting card puts the old line back; nothing left, the card closes", async () => {
  const [from, to] = ["超过 500 元的退款先问我。", "超过 1000 元的退款先问我。"];
  const b = boot(home(), strict());
  const k = await b.make(`${OLD}\n\n${from}`);
  b.say("退款线提高点？");
  await b.call({ id: k.keepId, words: { find: from, text: to } }, true);
  const cards = b.cards().length;
  b.say("算了，不改了");
  expect(await b.call({ id: k.keepId, words: { find: to, text: "" } }, true)).toMatchObject({ ok: true, changed: false, offTheCard: to });
  expect(b.core.keeps!.waitingWords(k.keepId)).toBeUndefined();
  expect(b.cards()).toHaveLength(cards);
  // With a new line beside it, wherever that stands, the old line is back and the new one still asked.
  for (const text of [`${to}\n\n退货单单独列一栏。`, `退货单单独列一栏。\n\n${to}`]) {
    b.say("退款线提高点，再加退货单");
    await b.call({ id: k.keepId, words: { find: from, text } }, true);
    b.say("退款那条不改了");
    expect(await b.call({ id: k.keepId, words: { find: to, text: "" } }, true)).toMatchObject({ asked: true, offTheCard: to });
    expect(b.cards().at(-1)!.keep!.words!.lines).toEqual([{ text: "退货单单独列一栏。" }]);
    b.press(b.cards().at(-1)!.decisionId, "hold");
    await settle();
  }
  // Part of a line is not a line: "不要自己" taken out of one would turn it round.
  await b.call({ id: k.keepId, also: "退款不要自己发。" }, true);
  expect(await b.call({ id: k.keepId, words: { find: "不要自己", text: "" } }, true)).toMatchObject({ ok: false });
  expect(b.cards().at(-1)!.question).toContain("退款不要自己发。");
});

test("what an old line gave way to is found by likeness, and never guessed from another place", () => {
  expect(withoutLines("a one\nb two\nc three", "a one\nb TWO x\nnew\nc three", "b TWO x")).toBe("a one\nb two\nnew\nc three");
  expect(withoutLines("a one\nb two\nc three", "a one\nb TWO x\nnew\nc three", "new")).toBe("a one\nb TWO x\nc three");
  expect(withoutLines("ask before refunds\nx\ny", "x\ny\nask before big refunds", "ask before big refunds")).toBeUndefined();
  expect(withoutLines("", "甲。\n\n乙。", "甲。")).toBe("乙。");
  expect(withoutLines("a", "a\nb\nb", "b")).toBeUndefined();
  expect(withoutLines("a", "a\nb", "a")).toBeUndefined();
});

test("what comes beside a line taken off a card is applied, waits or is refused, never lost", async () => {
  // Asked: it joins what is left.
  const b = boot(home(), async () => ({ theirs: false, wider: [] }));
  const k = await b.make();
  await b.call({ id: k.keepId, also: "甲。\n\n乙。" }, true);
  b.say("甲不用；做到月底为止");
  expect(await b.call({ id: k.keepId, words: { find: "甲。", text: "" }, until: "月底" }, true)).toMatchObject({ asked: true, offTheCard: "甲。" });
  expect(b.core.keeps!.waitingWords(k.keepId)).toMatchObject({ also: "乙。", until: "月底" });
  // The card gone with its last line: it goes in, or is asked alone.
  for (const theirs of [true, false]) {
    const c = boot(home(), async () => ({ theirs: false, wider: [] }));
    const j = await c.make();
    await c.call({ id: j.keepId, also: "甲。" }, true);
    c.core.keeps!.setWordsAsk(async () => ({ theirs, wider: [] }));
    c.say("甲不用；有事才说");
    expect(await c.call({ id: j.keepId, words: { find: "甲。", text: "" }, speaks: "有事才说" }, true)).toMatchObject({ ok: true, cardGone: true, offTheCard: "甲。", ...(theirs ? { changed: ["speaks"] } : { asked: true }) });
    expect(c.now(j.keepId).speaks ?? "").toBe(theirs ? "有事才说" : "");
    if (!theirs) expect(c.core.keeps!.waitingWords(j.keepId)).toMatchObject({ speaks: "有事才说" });
    expect(c.now(j.keepId).said).toBe(OLD);
  }
  // A title beside words is refused by name, and nothing comes off.
  b.say("乙也不用，改名叫早班");
  expect(await b.call({ id: k.keepId, words: { find: "乙。", text: "" }, title: "早班" }, true)).toMatchObject({ ok: false, error: expect.stringContaining("title") });
  expect(b.core.keeps!.waitingWords(k.keepId)).toMatchObject({ also: "乙。" });
});

test("a removal that shared its place with a line taken off a card is never dropped without a word", async () => {
  const may = "五十元以内的退款可以自己发。";
  for (const rest of ["", "看订单，早晚各一次。"]) {
    const b = boot(home(), async () => ({ theirs: false, wider: [] }));
    const k = await b.make(`看订单。\n\n缺货的记下来。\n\n${may}`);
    await b.call({ id: k.keepId, words: { find: "*", text: `${rest || "看订单。"}\n\n缺货的记下来。\n\n退货单单独列一栏。` } }, true);
    b.say("退货单那条算了");
    const r = await b.call({ id: k.keepId, words: { find: "退货单单独列一栏。", text: "" } }, true);
    expect(r).toMatchObject({ staysIn: [may], tell: expect.stringContaining("staysIn") });
    expect(!!b.core.keeps!.waitingWords(k.keepId)).toBe(!!rest);
  }
  // A line that only stood in for it comes back as what they asked for: nothing more to say.
  const b = boot(home(), async () => ({ theirs: false, wider: [] }));
  const k = await b.make("看订单。\n\n超过 500 元的退款先问我。");
  await b.call({ id: k.keepId, words: { find: "超过 500 元的退款先问我。", text: "超过 1000 元的退款先问我。" } }, true);
  b.say("算了");
  expect(await b.call({ id: k.keepId, words: { find: "超过 1000 元的退款先问我。", text: "" } }, true)).not.toHaveProperty("staysIn");
});

test("what is left on the card after a line came off is read again for what it lets it do", async () => {
  const b = boot(home(), async () => ({ theirs: false, wider: [] }));
  const k = await b.make(`${LIMIT}\n\n每天看。\n\n记账。`);
  // The new, firmer line stood for the limit that went from elsewhere.
  await b.call({ id: k.keepId, words: { find: "*", text: "每天看。\n\n钱的事都不许动。\n\n记账。" } }, true);
  const seen: WordsReading[] = [];
  b.core.keeps!.setWordsAsk(strict(seen, () => true));
  b.say("钱那条不用写");
  expect(await b.call({ id: k.keepId, words: { find: "钱的事都不许动。", text: "" } }, true)).toMatchObject({ asked: true });
  expect(seen).toHaveLength(1);
  expect(b.now(k.keepId).said).toContain(LIMIT);
});

test("a slip wakes nothing that rests; a not, a number or a name is no slip", () => {
  const at = (a: string, b: string) => onlySlip(`每天看。\n${a}`, `每天看。\n${b}`);
  for (const [a, b] of [["每天看一遍报消单，先记下来。", "每天看一遍报销单，先记下来。"], ["缺货的先记下来，附上书号。", "缺货的先记下来。附上书号。"], ["Write down what is mising today", "Write down what is missing today"]] as const) expect([a, at(a, b)]).toEqual([a, true]);
  for (const [a, b] of [
    ["五十元以内的退款可以自己发。", "五十元以内的退款不可以自己发。"],
    ["退款的单子没看过也发。", "退款的单子看过也发。"],
    ["退款的单子别自己发出去。", "退款的单子自己发出去。"],
    ["五十元以内的退款可以自己发。", "五元以内的退款可以自己发。"],
    ["每次最多补三本，记下来。", "每次最多补五本，记下来。"],
    ["每次最多补 10 本，记下来。", "每次最多补 100 本，记下来。"],
    ["每天的结果发给王店长。", "每天的结果发给李店长。"],
    ["每天的结果发给小明看。", "每天的结果发给小红看。"],
    ["Send the list to Dana today", "Send the list to Dina today"],
    ["You can send refunds today", "You can't send refunds today"],
    ["You may do it, now or later", "You may do it, not or later"],
    ["Refund up to $5.00 at once", "Refund up to $500 at once"],
    ["Ask before fifty copies go", "Ask before fifth copies go"],
  ] as const) expect([a, b, at(a, b)]).toEqual([a, b, false]);
});
