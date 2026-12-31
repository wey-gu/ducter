// D1263 (design/tasks-page.md §4c): the story of an opened thing: the words the person typed, and what came of each.
// Pure, over the session's turns (D320): one that is held gives its words whole, one that isn't gives what the index
// carries of it (its opening words, a report's first line), so a long thing tells its whole story without loading it.
import type { MediaRef } from "@ducter/protocol";
import type { IndexTurn } from "@ducter/protocol/src/session.ts";
import type { Block, Turn } from "@ducter/protocol/src/transcript.ts";

export interface StoryItem {
  seq: number;
  /** said: typed by the person. go: their Go on a card. came: what came of it. */
  k: "said" | "go" | "came";
  text: string;
  media?: MediaRef[];
  /** A report: it may hold files. */
  report?: true;
  at?: string;
}

/** Words the person typed: said to it, or passed on whole by the partner; never a title or a note we made. */
const typed = (p: Block | undefined): p is Extract<Block, { k: "you" | "brief" | "partner" }> =>
  !!p && ((p.k === "you" && !p.agreed) || (p.k === "brief" && p.by === "you") || (p.k === "partner" && !!p.yours)) && !!(p.text.trim() || p.media?.length);

const same = (a: string, b: string) => a.replace(/[\s。.]+/g, "") === b.replace(/[\s。.]+/g, "");

/**
 * What they said, each followed by the last thing it came to before they spoke again: a report, else its last words.
 * `now` is what the head already says (the latest report's seq, and the sentence there): the story ends before it.
 */
export function storyItems(slots: readonly { it: IndexTurn; turn?: Turn }[], now: { seq?: number; says?: string; live?: boolean } = {}): StoryItem[] {
  const out: StoryItem[] = [];
  let report: StoryItem | undefined, voice: StoryItem | undefined;
  const flush = (last = false) => {
    const x = last ? (report ?? (now.live || now.seq !== undefined ? undefined : voice)) : (report ?? voice);
    if (x && x.seq !== now.seq && !(last && now.says && same(x.text, now.says))) out.push(x);
    report = voice = undefined;
  };
  for (const { it, turn } of slots) {
    const p = turn?.prompt ?? it.p;
    if (typed(p)) flush(), out.push({ seq: p.seq, k: "said", text: p.text, ...(p.media?.length ? { media: p.media } : {}), at: it.at });
    else if (p?.k === "go") flush(), out.push({ seq: p.seq, k: "go", text: p.label, at: it.at });
    if (turn) {
      for (const b of turn.body)
        if (b.k === "report" && b.text.trim() && b.seq !== now.seq) report = { seq: b.seq, k: "came", text: b.text, report: true, ...(b.media?.length ? { media: b.media } : {}) };
        else if (b.k === "voice" && b.text.trim()) voice = { seq: b.seq, k: "came", text: b.text };
    } else for (const m of it.marks ?? []) if (m.k === "report" && m.w && m.seq !== now.seq) report = { seq: m.seq, k: "came", text: m.w, report: true, at: m.at };
  }
  flush(true);
  return out;
}

/** In sight at first: how it began, and the latest of it. The middle is behind one line. */
export const STORY_LAST = 8;
export function storyFold(items: StoryItem[], whole: boolean): { first: StoryItem[]; hidden: number; rest: StoryItem[] } {
  if (whole || items.length <= STORY_LAST + 2) return { first: [], hidden: 0, rest: items };
  return { first: items.slice(0, 1), hidden: items.length - 1 - STORY_LAST, rest: items.slice(-STORY_LAST) };
}
