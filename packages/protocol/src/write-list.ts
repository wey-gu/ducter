// D1311 (#1054): one card for a whole batch. Somebody asks for fifteen entries in their own Notion: the
// partner hands all of them over in one call, and the person answers once. The card says how many and
// where, in words code writes from the writes themselves (never the model's count), and holds each one
// whole. Its Go covers exactly these. What came of each is told one by one, so nothing can be said as
// all done when it isn't.
import type { GoesOut } from "./connection-files.ts";
import { fill, words, type LangTag } from "./lang.ts";

export const LIST_MIN = 2;
export const LIST_MAX = 20;
/** More words than this in all is more than anyone looks through on one card. */
export const LIST_CHARS = 40_000;
/** This many in a row refused or unanswered stop the rest. */
export const LIST_ERRORS_STOP = 2;
/** A restart goes on with the ones that never began only this soon after the last sign of life: a home put back from a backup may have written them since. */
export const LIST_RESUME_MS = 60 * 60_000;

/** One entry as its card shows it: its title whole, and everything else it holds. */
export interface WriteListItem {
  title: string;
  goes: GoesOut;
}

/** What a card's Go writes: exactly these, in this order. Frozen when the card is made. */
export interface WriteListAsk {
  n: number;
  /** The place by its name; absent: only its id is known, and `facts` says it. */
  where?: string;
  items: WriteListItem[];
  /** The place's id when it has no name, its whole name when the question cut it, and the account. */
  facts?: GoesOut["facts"];
  /** What the service doesn't say of them (D1301), in words. */
  note?: string;
}

/** What came of one: written, refused, no answer, an answer that doesn't say, or never begun. */
export interface ItemCame {
  s: "done" | "failed" | "lost" | "unsure" | "left";
  /** failed: what the service said. */
  why?: string;
}
/** Why the rest never began: two in a row didn't work, the connection is gone or not allowed, another account answers there now, or Ducter was away too long. */
export type ListStop = "errors" | "gone" | "account" | "late" | "stopped";
/** And for one that went with nobody asked (D1282): they put it off or took the permission back meanwhile, such words couldn't be read, or Ducter itself stopped in the middle. */
export type ListHeld = ListStop | "said" | "unread" | "cut";

/** On connection_call: the whole batch's own record (its items have `of`). */
export interface ListRecord {
  n: number;
  where?: string;
  titles: string[];
  lang?: LangTag;
  /** Once it ended: each one's. */
  came?: ItemCame[];
  stopped?: ListHeld;
  /** Each of its writes has its own line in Done for you: it can be taken back by itself. */
  apart?: true;
}

/** How a batch goes, for the card: the newest one is the truth. */
export interface WriteListBody {
  decisionId: string;
  taskId?: string;
  n: number;
  /** What came of each so far, in order. */
  came: ItemCame[];
  stopped?: ListStop;
  ended?: true;
}

export const tallyOf = (came: readonly ItemCame[], n = came.length) => {
  const of = (...s: ItemCame["s"][]) => came.filter((x) => s.includes(x.s)).length;
  const went = of("done"), unsure = of("lost", "unsure"), refused = of("failed");
  return { went, unsure, refused, left: n - went - unsure - refused, not: n - went - unsure };
};

const WORDS = {
  zh: {
    ask: "往「{where}」里加这 {n} 条？",
    askAt: "往 {connection} 里的同一个地方加这 {n} 条？",
    go: "加这 {n} 条",
    lead: "{n} 条，都加到「{where}」：",
    leadAt: "{n} 条，都加到 {connection} 里的同一个地方：",
    open: "每一条的全文，打开 Ducter 就能看。",
    place: "地方",
    account: "用这个账号",
    colon: "：",
    all: "往「{where}」里加了 {n} 条",
    allAt: "往 {connection} 里加了 {n} 条",
    some: "往「{where}」里加 {n} 条，写好了 {went} 条",
    someAt: "往 {connection} 里加 {n} 条，写好了 {went} 条",
  },
  en: {
    ask: "Add these {n} entries to “{where}”?",
    askAt: "Add these {n} entries to one place in {connection}?",
    go: "Add all {n}",
    lead: "{n} entries for “{where}”:",
    leadAt: "{n} entries for one place in {connection}:",
    open: "Open Ducter to read each one in full.",
    place: "Place",
    account: "From the account",
    colon: ": ",
    all: "Added {n} entries to “{where}”",
    allAt: "Added {n} entries in {connection}",
    some: "{went} of {n} entries added to “{where}”",
    someAt: "{went} of {n} entries added in {connection}",
  },
};

/** The card's own words: the question, its Go, and the facts a name can't carry. */
export function listAsk(lang: LangTag | undefined, v: { n: number; where?: string; connection: string; place: string; /** `where` isn't all of its name. */ cut?: boolean; account?: string }): { ask: string; goLabel: string; facts: GoesOut["facts"] } {
  const w = words(WORDS, lang);
  return {
    ask: fill(v.where ? w.ask : w.askAt, { n: v.n, where: v.where ?? "", connection: v.connection }),
    goLabel: fill(w.go, { n: v.n }),
    facts: [...(v.where && !v.cut ? [] : [{ label: w.place, value: v.place }]), ...(v.account ? [{ label: w.account, value: v.account }] : [])],
  };
}

/**
 * The whole card as plain text, for a chat app or an app that doesn't draw the list yet: how many and where, every
 * title, what the service doesn't say, and the question last, where a card said short shows it.
 */
export function listText(lang: LangTag | undefined, v: { list: WriteListAsk; ask: string; connection: string }): string {
  const w = words(WORDS, lang);
  const { n, where, items, facts, note } = v.list;
  const more = items.some((x) => x.goes.text || x.goes.facts.length);
  return [
    fill(where ? w.lead : w.leadAt, { n, where: where ?? "", connection: v.connection }),
    items.map((x, i) => `${i + 1}. ${x.title}`).join("\n"),
    (facts ?? []).map((f) => `${f.label}${w.colon}${f.value}`).join("\n"),
    [more ? w.open : "", note ?? ""].filter(Boolean).join("\n"),
    v.ask,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** A batch in one line, for Done for you: never more than was written. */
export function listLine(lang: LangTag | undefined, v: { n: number; went: number; where?: string; connection: string }): string {
  const w = words(WORDS, lang);
  const all = v.went === v.n;
  return fill(all ? (v.where ? w.all : w.allAt) : v.where ? w.some : w.someAt, { n: v.n, went: v.went, where: v.where ?? "", connection: v.connection });
}

const STOPS: Record<ListHeld, string> = {
  errors: "two in a row didn't go, so Ducter stopped there",
  gone: "the connection is gone or no longer allows it",
  account: "another account answers there now than the one on the card, or Ducter couldn't tell which",
  late: "Ducter was away too long to go on by itself",
  stopped: "the user stopped it",
  said: "the user took the permission back or said something that puts it off; go by their newest words",
  unread: "what the user said meanwhile couldn't be read; asked for again, the rest goes on a card if it still can't be",
  cut: "Ducter restarted in the middle, and doesn't go on by itself",
};

/** For a model: what came of a batch. It opens with how many were written, and says "all" only when it was all. */
export function listTold(l: Pick<ListRecord, "n" | "titles" | "came" | "stopped">): string {
  const came = l.came ?? [];
  const t = tallyOf(came, l.n);
  const names = (...s: ItemCame["s"][]) => came.flatMap((x, i) => (s.includes(x.s) ? [`"${l.titles[i] ?? `no. ${i + 1}`}"${x.why ? ` (it answered: ${x.why})` : ""}`] : [])).join("; ");
  if (t.went === l.n) return `All ${l.n} were written, each once.`;
  return [
    `NOT all done: ${t.went} of ${l.n} written${t.went ? `: ${names("done")}` : ""}.`,
    t.refused ? `${t.refused} refused, not there: ${names("failed")}.` : "",
    t.unsure ? `${t.unsure} unclear, may or may not be there: ${names("lost", "unsure")}. Ducter never writes those again by itself: look there first, and ask again only for what is missing.` : "",
    t.left ? `${t.left} never begun${l.stopped ? ` (${STOPS[l.stopped]})` : ""}: ${names("left")}.` : "",
    "Say the numbers as they are; never that it is all done.",
  ]
    .filter(Boolean)
    .join(" ");
}
