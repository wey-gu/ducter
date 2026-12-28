// D1221: how many of a change's lines stand open on its card, and where a long one is cut. The lines
// themselves are the card's own data (keep.words.lines, keep.set.edits). The Mac's autoask.go is the same.

/** How many of these lines stand open on the card before the rest is behind a count: four, fewer when they are long. */
export function openLines(lines: { text: string }[]): number {
  let room = 2 * ASK_COLS;
  let n = 0;
  while (n < Math.min(4, lines.length) && (n === 0 || room > 0)) room -= Math.min(ASK_COLS, cols(lines[n++]!.text));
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
