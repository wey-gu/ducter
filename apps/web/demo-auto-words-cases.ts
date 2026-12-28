// D1221's two cards, made up whole: a bookshop's Auto whose words are to change, and how it runs. Used by
// demo-auto-words.ts (the web), and written to packages/protocol/fixtures/auto-words.json for both
// clients' tests and the Mac's shots.
import type { KeepBody, KeepEdit, KeepChange, KeepWordsLine } from "@ducter/protocol";
import { cardLines, settingsCard, wordsCard, wordsLines, type WordsLine } from "../../packages/core/src/auto-words.ts";

export type Lang = "zh" | "en";
export const CASES = ["short", "six", "long", "whole", "joined", "set"] as const;
export type Case = (typeof CASES)[number];

const T = {
  zh: {
    title: "书店订单",
    base: "每天早上看一遍书店的订单。\n\n**可以直接做**\n- 把缺货的记到缺货单里\n- 给到货的书贴标签\n\n**要先问我**\n- 给客人退款\n- 给供货商下单\n- 改书的定价\n\n**周末**\n- 不给客人发消息",
    six: "每天早上和傍晚各看一遍书店的订单。\n\n**可以直接做**\n- 把缺货的记到缺货单里，附上书号\n- 给到货的书贴标签\n- 五十元以内的退款核对过就退给客人\n- 缺货满三天就向供货商补一次货\n\n**要先问我**\n- 改书的定价\n\n**周末**\n- 只看，不改单子",
    long: "给供货商下单之前不用再问我：同一本书缺货满三天、上个月卖出过五本以上、供货商报价没有比上次高出一成、而且这个月补货的总数还没超过两百本的，就按上次的数量直接补；超过两百本以后仍然可以补，但每次最多十本，并在当天的小结里写明补了哪几本、每本多少钱、预计哪天到货、这笔钱算在哪个月的账上",
    more: ["周末", "- 不给客人发消息", "- 不给客人发消息，除非对方先来问"],
  },
  en: {
    title: "Bookshop orders",
    base: "Look at the bookshop's orders every morning.\n\n**On its own**\n- Add what's out of stock to the shortage list\n- Label the books that came in\n\n**Ask me first**\n- Refund a customer\n- Order from a supplier\n- Change a book's price\n\n**Weekends**\n- Send customers nothing",
    six: "Look at the bookshop's orders every morning and evening.\n\n**On its own**\n- Add what's out of stock to the shortage list, with the ISBN\n- Label the books that came in\n- Refund a customer up to $50 once the order checks out\n- Reorder from the supplier after three days out of stock\n\n**Ask me first**\n- Change a book's price\n\n**Weekends**\n- Only look; change nothing",
    long: "Order from suppliers without asking me: when a book has been out of stock for three days, sold more than five copies last month, costs no more than a tenth over the last quote, and this month's reorders are still under two hundred copies, order the same number as last time; past two hundred you may still reorder, ten copies at most each time, and say in that day's summary which books, what each cost, when they should arrive and which month's books the money goes on",
    more: ["Weekends", "- Send customers nothing", "- Send customers nothing unless they write first"],
  },
} as const;

/** About 3,000 characters of plain house rules, retyped whole: nothing says which line lets it do more. */
function whole(lang: Lang): { before: string; now: string } {
  const zh = ["新书到货", "旧书回收", "读书会报名", "会员积分", "礼品包装", "寄送包裹", "儿童区", "咖啡角", "橱窗陈列", "二手教材", "作者签售", "学校团购", "盘点", "退换货"];
  const en = ["New arrivals", "Used books", "Reading club", "Member points", "Gift wrapping", "Parcels", "Children's corner", "Coffee corner", "Window display", "Used textbooks", "Signings", "School orders", "Stocktaking", "Returns"];
  const line = (n: string, i: number, v: number) =>
    lang === "zh"
      ? `${n}：${v ? "每天上午十点前" : "每周一上午"}看一遍登记表，把新登记的 ${i + 3} 项抄到当天的清单里，写清是谁登记的、什么时候要、放在哪一层架子上；对不上的先留着，第二天再对一次，还对不上就写进小结，${v ? "并按上次的做法先处理" : "等我看过再处理"}。清单用过以后存进当月的文件夹，名字写成日期加「${n}」，旧的留一个月再清理。同一件事一天只写一次，后来又有变化就改原来那一行，不另起一行；写的时候用店里平常的叫法，让早班和晚班的人都看得懂，数量和金额都写成数字。`
      : `${n}: ${v ? "before ten each day" : "on Monday mornings"}, read the sign-up sheet and copy the ${i + 3} newest lines to that day's list, with who, by when and which shelf; what doesn't match waits a day, then ${v ? "is handled the way it was last time" : "goes in the summary for me to look at"}.`;
  const text = (v: number) => (lang === "zh" ? zh : en).map((n, i) => line(n, i, v)).join("\n\n");
  return { before: text(0), now: text(1) };
}

export interface AutoAsk {
  question: string;
  goLabel: string;
  holdLabel: string;
  keep: { ask: "words" | "set"; words?: { said: string; was: { said: string; title: string }; wide?: string[]; lines: KeepWordsLine[] }; set?: { change: KeepChange; edits: KeepEdit[] } };
}
const key = (l: WordsLine) => `${l.removed ? "-" : "+"}${l.under ?? ""}\0${l.line.trim()}`;

/** One of the cards, word for word as the home makes it. */
export function autoAsk(which: Case, lang: Lang): AutoAsk {
  const t = T[lang];
  if (which === "set") {
    const edits: KeepEdit[] = [{ field: "every", from: "120", to: "30" }, { field: "cap", from: "3", to: "10" }, { field: "agent", from: "claude-code", to: "codex" }];
    return { ...settingsCard({ title: t.title }, edits, lang), keep: { ask: "set", set: { change: { everyMinutes: 30, cap: 10, agent: "codex" }, edits } } };
  }
  const w = whole(lang);
  const [first, second] = lang === "zh" ? ["- 给客人退款", "- 给供货商下单"] : ["- Refund a customer", "- Order from a supplier"];
  const before = which === "whole" ? w.before : t.base;
  const now = {
    short: t.base.replace(`${first}\n`, ""),
    six: t.six,
    long: t.base.replace(second, `- ${t.long}`),
    whole: w.now,
    joined: t.base.replace(`${first}\n`, "").replace(t.more[1], t.more[2]),
  }[which];
  const lines = wordsLines({ said: before }, { said: now }, lang);
  // What the cheap reading names: a rule under "ask me first" gone, or anything new it does by itself.
  const wider = /退款|供货商|满三天|先来问|Refund|supplier|write first/i;
  const wide = which === "whole" ? [] : lines.filter((l) => wider.test(l.line)).map(key);
  return { ...wordsCard({ title: t.title }, { lines, wide }, lang), keep: { ask: "words", words: { said: now, was: { said: before, title: t.title }, ...(wide.length ? { wide } : {}), lines: cardLines({ lines, wide }) } } };
}
export const titleOf = (lang: Lang): string => T[lang].title;
export const baseOf = (lang: Lang): string => T[lang].base;
export type { KeepBody };

if (import.meta.main) {
  const out = Object.fromEntries((["zh", "en"] as const).map((l) => [l, Object.fromEntries(CASES.map((c) => [c, autoAsk(c, l)]))]));
  await Bun.write(new URL("../../packages/protocol/fixtures/auto-words.json", import.meta.url).pathname, JSON.stringify(out, null, 1) + "\n");
}
