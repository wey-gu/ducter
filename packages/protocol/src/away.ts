// D1284: the lines of one 你不在的时候 / While you were away, as its rows: one per subject. The Mac's: away_rows.go.
import type { AwayLine } from "./index.ts";

export interface AwayAt {
  seq: number;
  ts: string;
  body: AwayLine;
}
export interface AwayRow {
  subject: string;
  title: string;
  taskId?: string;
  /** What stands, newest first: more than one when a newer line didn't cover an older one nobody had read. */
  stand: AwayAt[];
  /** What newer lines took the place of, newest first. */
  behind: AwayAt[];
  /** changed: a belief put right; done, failed: how it ended; said: worth a message of its own; none: a plain line. */
  mark?: "changed" | "done" | "failed" | "said";
}
/** Rows shown before 还有 n 件 / n more. */
export const AWAY_SHOWN = 5;
/** Read this long after its first line came: they had been away. Sooner, they were there, and there is no block. */
export const AWAY_GAP_MS = 5 * 60_000;

const RANK = { changed: 0, failed: 1, done: 2, said: 3 };

export function awayRows(lines: readonly AwayAt[]): AwayRow[] {
  const by = new Map<string, AwayAt[]>();
  for (const l of lines) by.set(l.body.subject, [...(by.get(l.body.subject) ?? []), l]);
  const rows = [...by.values()].map((ls): AwayRow => {
    const over = new Set(ls.flatMap((l) => l.body.over ?? []));
    const last = ls.at(-1)!;
    const stand = ls.filter((l) => !over.has(l.seq)).reverse();
    const own = stand.filter((l) => l.body.own);
    const end = last.body.end;
    const mark = own.some((l) => l.body.why === "change") ? "changed" : end ?? (own.length ? "said" : undefined);
    return { subject: last.body.subject, title: last.body.title, ...(last.body.taskId ? { taskId: last.body.taskId } : {}), stand, behind: ls.filter((l) => over.has(l.seq)).reverse(), ...(mark ? { mark } : {}) };
  });
  const rank = (r: AwayRow) => (r.mark ? RANK[r.mark] : 4);
  return rows.sort((a, b) => rank(a) - rank(b) || b.stand[0]!.seq - a.stand[0]!.seq);
}

/** The messages a block's lines stand for: not drawn beside it. */
export const awayOwn = (lines: readonly AwayAt[]): number[] => lines.flatMap((l) => l.body.own ?? []);

/** Whether a block that was read shows: they had been away. */
export const wasAway = (lines: readonly AwayAt[], readAt?: string): boolean => !!readAt && !!lines[0] && Date.parse(readAt) - Date.parse(lines[0].ts) >= AWAY_GAP_MS;

/** Its words as the row says them: worth a message of its own, the first paragraph whole; any other, its line. */
export const awayWords = (l: AwayAt): string => (l.body.own && l.body.text ? l.body.text.trim().split(/\n\s*\n/)[0]! : l.body.line);

/** What opening the row adds: the words it doesn't say yet. */
export function awayRest(l: AwayAt): string {
  const text = l.body.text?.trim() ?? "";
  const said = awayWords(l);
  return text.startsWith(said) ? text.slice(said.length).trim() : text;
}

export const lastOf = <T>(xs: readonly T[], is: (x: T) => boolean): T | undefined => {
  for (let i = xs.length - 1; i >= 0; i--) if (is(xs[i]!)) return xs[i];
  return undefined;
};
