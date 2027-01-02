// D1311 (#1054): which writes may stand on one card, and how each is shown there. The screen is the one
// that says what may be allowed at all (write-reach.ts): an action that adds and nothing else, each entry
// one thing, all to one place code can read. Anything it can't read is a no, and is asked one by one. An
// entry is drawn from its own input: what a Go writes is on the card, whoever wrote the question.
import type { GoesOut } from "@ducter/protocol/src/connection-files.ts";
import { fileSpots } from "@ducter/protocol/src/connection-files.ts";
import type { WriteFacts } from "@ducter/protocol/src/internal.ts";
import { cutAtWord } from "@ducter/protocol/src/names.ts";
import { words, type LangTag } from "@ducter/protocol/src/lang.ts";
import { LIST_CHARS, LIST_MAX, LIST_MIN, type WriteListItem } from "@ducter/protocol/src/write-list.ts";
import { stableJson, standable } from "./connections.ts";
import { aboutShape, addsSeveral, canBeSeen, fieldAt, holdsWords, isItemList, isName, isOwnKeys, placesOf, plainId, reachesByInput, wordsOf, type WritePlace } from "./write-reach.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const lengthOf = (v: unknown, depth = 0): number => (typeof v === "string" ? v.length : depth > 24 || !v || typeof v !== "object" ? 0 : Object.values(v).reduce((n: number, x) => n + lengthOf(x, depth + 1), 0));

/** Why these can't be one card, for the model; undefined: they can. */
export function whyNotList(facts: WriteFacts, inputs: readonly unknown[]): string | undefined {
  if (inputs.length < LIST_MIN || inputs.length > LIST_MAX) return `a list holds ${LIST_MIN} to ${LIST_MAX} writes, and this one has ${inputs.length}`;
  if (!standable(facts) || !facts.adds) return `${facts.action} isn't known to only add: it may reach people, change or remove what is there, or nobody can tell`;
  const no = (i: number, why: string) => `number ${i + 1} ${why}`;
  let place: WritePlace | undefined;
  let account: string | undefined;
  const had = new Map<string, number>();
  for (const [i, x] of inputs.entries()) {
    if (!isObj(x)) return no(i, "isn't a JSON object");
    if (fileSpots(x).length) return no(i, "carries a file, and a file goes out only on its own card");
    if (reachesByInput(x, true)) return no(i, "mentions someone or has a field Ducter doesn't know");
    if (addsSeveral(x)) return no(i, "adds several things by itself, so nobody could count them");
    const at = placesOf(x);
    if (at.length !== 1) return no(i, at.length ? "names more than one place" : "names no place Ducter can read");
    // The same words in two fields (a folder and a database both named Work) are two places.
    if (i && (at[0]!.value !== place!.value || at[0]!.at !== place!.at)) return no(i, "goes to another place than the first, or says it in another field");
    place = at[0];
    const as = typeof x.connection === "string" ? x.connection.trim().toLowerCase() : ""; // oo's own way to name an account
    if (i && as !== account) return no(i, "goes to another account than the first");
    account = as;
    if (!listItem(x).title) return no(i, "has nothing in it to show");
    const same = had.get(stableJson(x));
    if (same !== undefined) return no(i, `is the same as number ${same + 1}: send each entry once`);
    had.set(stableJson(x), i);
  }
  if (lengthOf(inputs) > LIST_CHARS) return `together they are over ${LIST_CHARS} characters, more than anyone looks through on one card`;
}

const TITLE_MAX = 200;
const LABELS = { zh: { yes: "是", no: "否", and: "、" }, en: { yes: "Yes", no: "No", and: ", " } };
const sentence = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** One entry as its card shows it: its title whole, then everything else its input holds but the field that says the place, which the card says once. */
export function listItem(input: unknown, lang?: LangTag): WriteListItem {
  const L = words(LABELS, lang);
  const places = placesOf(input);
  const facts: GoesOut["facts"] = [];
  const text: string[] = [];
  let name = "";
  const fact = (label: string, value: string) => {
    const had = facts.find((f) => f.label === label);
    if (had) had.value += L.and + value;
    else facts.push({ label, value });
  };
  const say = (v: string | number | boolean) => (v === true ? L.yes : v === false ? L.no : String(v));
  /** The words of rich text, in order, and apart from them whatever else its pieces hold (a link), but for bold and its like. */
  const rich = (v: unknown, path: string[], own: string | undefined): string => {
    if (typeof v === "string") return v;
    if (typeof v === "number" || typeof v === "boolean") return say(v);
    if (Array.isArray(v)) return v.map((x) => rich(x, path, own)).join("");
    if (!isObj(v)) return "";
    let out = "";
    for (const [k, x] of Object.entries(v)) {
      if (["text", "content", "plain_text"].includes(k.toLowerCase())) out += rich(x, path, own);
      else if (k.toLowerCase() === "annotations" && isObj(x)) walk(Object.fromEntries(Object.entries(x).filter(([, on]) => typeof on !== "boolean")), [...path, k], own);
      else walk(x, [...path, k], own);
    }
    return out;
  };
  const walk = (v: unknown, path: string[], own: string | undefined): void => {
    if (v === null || v === undefined || v === "") return;
    const key = path.at(-1) ?? "";
    const low = key.toLowerCase();
    const inOwn = own !== undefined;
    if (Array.isArray(v) && isItemList(low) && ["title", "rich_text", "richtext"].includes(low)) {
      const said = rich(v, path, own);
      if (!said) return;
      if (low === "title" && !name) name = said;
      else if (inOwn) fact(own, said);
      else text.push(said);
      return;
    }
    if (Array.isArray(v)) return v.forEach((x) => walk(x, path, own));
    if (isObj(v)) return Object.entries(v).forEach(([k, x]) => walk(x, [...path, k], own ?? (isOwnKeys(low) ? k : undefined)));
    const val = v as string | number | boolean;
    if (!inOwn && typeof val !== "boolean" && places.some((p) => p.at === fieldAt(path) && p.value === plainId(val))) return;
    if (aboutShape(low, val)) return; // `type: paragraph`: what kind of field the next one is
    if (!inOwn && typeof val === "string" && holdsWords(low)) return void text.push(val);
    if (!name && typeof val === "string" && ((path.length === 1 && isName(low)) || (inOwn && isOwnKeys((path.at(-2) ?? "").toLowerCase()) && (isName(low) || low === "title")))) return void (name = val);
    fact(own ?? (sentence(path.flatMap(wordsOf).join(" ")) || key), say(val));
  };
  for (const [k, x] of Object.entries(isObj(input) ? input : {})) walk(x, [k], undefined);
  const body = () => text.join("\n").trim();
  const whole = name.replace(/\s+/g, " ").trim();
  if (canBeSeen(whole) && [...whole].length <= TITLE_MAX) return { title: whole, goes: { facts, text: body() } };
  // No name of its own, or a very long one: its first words stand for it, and all of them are inside.
  if (whole) text.unshift(name.trim());
  const first = body().split("\n").find(canBeSeen)?.trim() ?? facts.find((f) => canBeSeen(f.value))?.value ?? "";
  const cs = [...first.replace(/\s+/g, " ")];
  return { title: cs.length > 80 ? `${cs.slice(0, 79).join("").trimEnd()}…` : cs.join(""), goes: { facts, text: body() } };
}

/** A place said by its name in the input itself ("Reading list", "Notes/Books"), not by an id. */
export const namedPlace = (place: string): string | undefined => (/^[\w-]*\d[\w-]*$/.test(place) || /^https?:/.test(place) || !canBeSeen(place) ? undefined : place);

/** In columns: a wide character takes two. */
const PLACE_MAX = 60;
/** A place's name as the question quotes it: one short line that can't end the quotation itself. */
export function quotable(name: string): string {
  return cutAtWord(name.replace(/[\p{C}\s]+/gu, " ").replace(/["“”„‟«»「」『』]/gu, "'"), PLACE_MAX);
}
