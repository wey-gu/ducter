// D1221: the cards that ask before an Auto may do more, read back into their lines, so the card can say
// first what it may now do and fold the rest. The home writes the card's words from a fixed form
// (packages/core/src/auto-words.ts, wordsCard); this reads that form and nothing else. Whatever it can't
// account for whole, or whose lines aren't the ones the card's own record names, is left as the home
// wrote it. The Mac's autoask.go reads it the same way; both are held to fixtures/auto-words.json.
import type { Bodies } from "@ducter/protocol";

export interface AskLine {
  line: string;
  under?: string;
  removed?: true;
}
export interface AutoAskWords {
  /** What it is about, in one sentence. */
  lead: string;
  /** The lines that let it do more; empty when the card doesn't single any out. */
  wide: AskLine[];
  rest: AskLine[];
  /** Said under the lines: only the layout differs, the file changed since. */
  notes: string[];
}

const FORMS = [
  {
    wider: /^「.+」的要求这样改，会让它自己多做一些事：$/s,
    plain: /^「.+」的要求要这样改：$/s,
    line: /^(加上|去掉)(?:（在“(.+?)”下面）)?：(.*)$/s,
    removed: "去掉",
    rest: "这次一起改的还有：",
    notes: ["字句没变，只有换行和空格不一样。", "这份文件在任务交上来之后又改过，上面是它现在的样子。"],
    ask: "照这样改吗？",
  },
  {
    wider: /^This change to what “.+” is told lets it do more by itself:$/s,
    plain: /^This is what would change in what “.+” is told:$/s,
    line: /^(Added|Removed)(?: \(under “(.+?)”\))?: (.*)$/s,
    removed: "Removed",
    rest: "The rest of this change:",
    notes: ["The words are the same; only line breaks and spaces differ.", "The file changed after the task handed it in; this is the file as it is now."],
    ask: "Change it?",
  },
];

const key = (l: AskLine) => `${l.removed ? "-" : "+"}${l.under ?? ""}\0${l.line}`;

export function autoAskWords(d: Pick<Bodies["decision"], "question" | "keep">): AutoAskWords | undefined {
  if (d.keep?.ask !== "words") return undefined;
  const [lead = "", ...parts] = d.question.split("\n\n");
  const f = FORMS.find((x) => x.wider.test(lead) || x.plain.test(lead));
  if (!f || parts.pop() !== f.ask) return undefined;
  const wider = f.wider.test(lead);
  const out: AutoAskWords = { lead, wide: [], rest: [], notes: [] };
  let into = wider ? out.wide : out.rest;
  for (const p of parts) {
    const m = f.line.exec(p);
    if (m) into.push({ line: m[3]!, ...(m[2] ? { under: m[2] } : {}), ...(m[1] === f.removed ? { removed: true as const } : {}) });
    else if (wider && into === out.wide && p === f.rest) into = out.rest;
    else if (f.notes.includes(p)) out.notes.push(p);
    // A limit or an end of several paragraphs is one line of the change.
    else if (into.length && !out.notes.length) into.at(-1)!.line += `\n\n${p}`;
    else return undefined;
  }
  // The lines that let it do more are the ones the card's record names: no more, no fewer.
  const [named, read] = [new Set(d.keep.words?.wide ?? []), new Set(out.wide.map(key))];
  if (named.size !== read.size || [...read].some((k) => !named.has(k))) return undefined;
  // What it may now do comes before what no longer holds; the rest stands heading by heading.
  const came = (a: AskLine, b: AskLine) => Number(!!a.removed) - Number(!!b.removed);
  out.wide.sort(came);
  const heads = [...new Set(out.rest.map((l) => l.under))];
  out.rest.sort((a, b) => heads.indexOf(a.under) - heads.indexOf(b.under) || came(a, b));
  return out;
}

/** How many of these lines stand open on the card before the rest is behind a count: four, fewer when they are long. */
export function openLines(lines: AskLine[]): number {
  let room = 2 * ASK_COLS;
  let n = 0;
  while (n < Math.min(4, lines.length) && (n === 0 || room > 0)) room -= Math.min(ASK_COLS, cols(lines[n++]!.line));
  return n;
}
/** Columns a line takes: two for a wide character, as in Chinese, else one. */
const wideChar = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u;
const cols = (s: string) => [...s].reduce((w, c) => w + (wideChar.test(c) ? 2 : 1), 0);
/** A line longer than this (a wide character, as in Chinese, is two) is cut, with the way to see it whole. */
export const ASK_COLS = 200;

/** A line cut at ASK_COLS, at a word's end where words have spaces; undefined when it is short enough. */
export function cutLine(s: string): string | undefined {
  let w = 0;
  let i = 0;
  for (const c of s) {
    w += wideChar.test(c) ? 2 : 1;
    if (w > ASK_COLS) {
      const cut = s.slice(0, i);
      const word = cut.lastIndexOf(" ");
      return `${(word > i * 0.8 ? cut.slice(0, word) : cut).trimEnd()}…`;
    }
    i += c.length;
  }
  return undefined;
}

/** What is asked, for a row that has one line for it. */
export const autoAskLead = (d: Pick<Bodies["decision"], "question" | "keep">): string | undefined =>
  d.keep?.ask === "words" || d.keep?.ask === "set" ? d.question.split("\n\n")[0]!.replace(/[：:]$/u, "") : undefined;
