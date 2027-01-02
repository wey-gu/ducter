// D1326: finding words in the whole Log. Two lists, fused (protocol's search.ts): the newest that hold every word, and the best by
// BM25 that hold any. Both are found from the indexes alone; a row is fetched only to look for a short word in it, and for the few
// kept in the end. In `LIKE`, one word of two letters made the whole query go through every text there is, each its own trip to the
// disk (a small server, 2027-01-02: 92 s in which the home answered nobody).
import { bigramQuery, fuseRanks } from "@ducter/protocol/src/search.ts";
import type { LogReader } from "./log-reader.ts";

/** Per list, before the two are fused. */
export const CANDIDATES = 50;
/** Short words no index knows ("PR", 的): so many texts are gone through, newest first, and the answer says how far back that was. A
 *  text is a trip to the disk, 0.23 ms on a small server: under 5 s of the asker's own time, and none of anybody else's. */
const TEXTS_MAX = 20_000;
const TEXTS_MS = 10_000;
/** So many texts, or rows, in one statement: what a stop waits for. */
const AT_ONCE = 500;

const CJK = /^[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]$/u;
const LETTER = /^\p{L}$/u;
const chars = (t: string) => [...t];
/** Two characters of Chinese, Japanese or Korean: one entry of the bigram index, found there exactly where the text has them. */
const isPair = (t: string) => ((c) => c.length === 2 && c.every((x) => CJK.test(x) && LETTER.test(x)))(chars(t));
/** The trigram index knows É as é, LIKE doesn't. */
const folds = (t: string) => /[^\x00-\x7f]/.test(t) && t.toLowerCase() !== t.toUpperCase();
const like = (t: string) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const quoted = (t: string) => `"${t.replaceAll('"', '""')}"`;

export interface SearchAsk {
  stream?: string;
  limit?: number;
  beforeSeq?: number;
  /** Whoever asked is gone: nothing more is read, and it is over at once. */
  signal?: AbortSignal;
  /** The person waits for it (their own Find, what a message of theirs recalls): before any tool's, between two of its statements. */
  first?: boolean;
}
export interface SearchGot<R> {
  rows: R[];
  /** Words too short for an index: it looked only so far back, to this time. Older ones may be there. */
  backTo?: string;
}
export interface SearchLimits {
  texts?: number;
  ms?: number;
}

export function createSearch<R extends { seq: number }>(d: { reader: LogReader; head: () => number } & SearchLimits) {
  /** The person's, asked and not yet answered: a tool's search reads nothing until they are. */
  let waiting = 0;
  let free = Promise.withResolvers<void>();
  type All = LogReader["all"];
  const IN_STREAM = (id: string) => `AND EXISTS (SELECT 1 FROM events INDEXED BY events_stream WHERE stream = ? AND seq = ${id})`;

  /** The newest events that hold every word. */
  async function exact(all: All, terms: string[], q: SearchAsk, stop: () => void): Promise<{ seqs: number[]; backTo?: string }> {
    const long = terms.filter((t) => chars(t).length >= 3);
    const pairs = terms.filter(isPair);
    const short = terms.filter((t) => chars(t).length < 3 && !isPair(t));
    /** What only the text itself can say. */
    const inText = short.length || (pairs.length && long.some(folds)) ? [...short, ...long.filter(folds)] : [];
    let from = 1;
    let to = Math.min(q.beforeSeq ?? Number.MAX_SAFE_INTEGER, d.head() + 1);
    if (q.stream) {
      const [r] = await all<{ a: number | null; b: number }>("SELECT min(seq) AS a, max(seq) AS b FROM events INDEXED BY events_stream WHERE stream = ?", [q.stream]);
      if (!r?.a) return { seqs: [] };
      (from = r.a), (to = Math.min(to, r.b + 1));
    }
    const ofStream = q.stream ? [q.stream] : [];
    /** Those the indexes know of in a stretch, newest first. */
    const known = (lo: number, hi: number): Promise<{ seq: number }[]> => {
      const pair = pairs.map(quoted).join(" AND ");
      if (long.length)
        return all(
          `SELECT rowid AS seq FROM events_fts WHERE events_fts MATCH ? AND rowid >= ? AND rowid < ? ${pair ? "AND rowid IN (SELECT rowid FROM events_bg WHERE events_bg MATCH ? AND rowid >= ? AND rowid < ?)" : ""} ${q.stream ? IN_STREAM("events_fts.rowid") : ""} ORDER BY rowid DESC LIMIT ?`,
          [long.map(quoted).join(" AND "), lo, hi, ...(pair ? [pair, lo, hi] : []), ...ofStream, AT_ONCE],
        );
      if (pair) return all(`SELECT rowid AS seq FROM events_bg WHERE events_bg MATCH ? AND rowid >= ? AND rowid < ? ${q.stream ? IN_STREAM("events_bg.rowid") : ""} ORDER BY rowid DESC LIMIT ?`, [pair, lo, hi, ...ofStream, AT_ONCE]);
      return q.stream
        ? all("SELECT seq FROM events INDEXED BY events_stream WHERE stream = ? AND seq >= ? AND seq < ? ORDER BY seq DESC LIMIT ?", [q.stream, lo, hi, AT_ONCE])
        : Promise.resolve(Array.from({ length: Math.min(AT_ONCE, hi - lo) }, (_, i) => ({ seq: hi - 1 - i })));
    };
    const seqs: number[] = [];
    const began = performance.now();
    let texts = 0;
    for (let step = 20_000; to > from && seqs.length < CANDIDATES; ) {
      stop();
      const lo = Math.max(from, to - step);
      const t = performance.now();
      let got = (await known(lo, to)).map((r) => r.seq);
      const ms = performance.now() - t;
      to = got.length === AT_ONCE ? got.at(-1)! : lo;
      step = ms > 50 ? Math.max(5_000, step >> 1) : ms < 10 ? step * 2 : step; // a stretch with little in it is passed in few reads
      if (inText.length && got.length) {
        texts += got.length;
        const has = await all<{ seq: number }>(`SELECT id AS seq FROM events_fts_content WHERE id IN (SELECT value FROM json_each(?)) AND ${inText.map(() => "c0 LIKE ? ESCAPE '\\'").join(" AND ")} ORDER BY id DESC`, [JSON.stringify(got), ...inText.map(like)]);
        got = has.map((r) => r.seq);
      }
      seqs.push(...got);
      if (seqs.length < CANDIDATES && to > from && (texts >= (d.texts ?? TEXTS_MAX) || (texts && performance.now() - began >= (d.ms ?? TEXTS_MS)))) {
        const [at] = await all<{ ts: string }>("SELECT ts FROM events WHERE seq >= ? ORDER BY seq LIMIT 1", [to]);
        return { seqs, ...(at ? { backTo: at.ts } : {}) };
      }
    }
    return { seqs: seqs.slice(0, CANDIDATES) };
  }

  /** The best by BM25, any word: scored from the index, with no event read for it. */
  async function ranked(all: All, query: string, q: SearchAsk): Promise<number[]> {
    const match = bigramQuery(query);
    if (!match) return [];
    try {
      const rows = await all<{ seq: number }>(
        `SELECT rowid AS seq FROM events_bg WHERE events_bg MATCH ? ${q.stream ? IN_STREAM("events_bg.rowid") : ""} ${q.beforeSeq != null ? "AND rowid < ?" : ""} ORDER BY bm25(events_bg) LIMIT ?`,
        [match, ...(q.stream ? [q.stream] : []), ...(q.beforeSeq != null ? [q.beforeSeq] : []), CANDIDATES],
      );
      return rows.map((r) => r.seq);
    } catch {
      return []; // a query FTS5 can't parse: the exact list still answers
    }
  }

  async function find(query: string, q: SearchAsk): Promise<SearchGot<R>> {
    const terms = query.trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return { rows: [] };
    const stop = () => q.signal?.throwIfAborted();
    const all: All = async (sql, args) => {
      while (!q.first && waiting) await free.promise;
      stop();
      return d.reader.all(sql, args);
    };
    const { seqs, backTo } = await exact(all, terms, q, stop);
    stop();
    const best = await ranked(all, query, q);
    stop();
    const found = [...new Set([...seqs, ...best])];
    const cut = backTo ? { backTo } : {};
    if (!found.length) return { rows: [], ...cut };
    // Fused by reciprocal rank, with recency as a light third list; the person's own words get a boost.
    const theirs = new Set((await all<{ seq: number }>("SELECT seq FROM events INDEXED BY events_kind WHERE kind = 'user_msg' AND seq IN (SELECT value FROM json_each(?))", [JSON.stringify(found)])).map((r) => r.seq));
    const order = fuseRanks(
      [
        { seqs, weight: 1 },
        { seqs: best, weight: 1 },
        { seqs: [...found].sort((a, b) => b - a), weight: 0.3 },
      ],
      (seq) => (theirs.has(seq) ? 1.15 : 1),
    ).slice(0, q.limit ?? 20);
    const by = new Map((await all<R>("SELECT * FROM events WHERE seq IN (SELECT value FROM json_each(?))", [JSON.stringify(order)])).map((r) => [r.seq, r]));
    return { rows: order.flatMap((s) => by.get(s) ?? []), ...cut };
  }

  /** When `signal` ends, so does the wait: a statement that is running isn't waited for. */
  const orGone = <T>(p: Promise<T>, signal?: AbortSignal): Promise<T> =>
    !signal
      ? p
      : new Promise((ok, no) => {
          const gone = () => no(signal.reason);
          if (signal.aborted) return gone();
          signal.addEventListener("abort", gone, { once: true });
          p.then(ok, no).finally(() => signal.removeEventListener("abort", gone));
        });
  const last: { first: Promise<unknown>; then: Promise<unknown> } = { first: Promise.resolve(), then: Promise.resolve() };
  /** One at a time, the person's own first: two at once only make each other's disk slower. */
  return (query: string, q: SearchAsk = {}): Promise<SearchGot<R>> => {
    const lane = q.first ? "first" : "then";
    if (q.first) waiting++;
    const mine = last[lane].then(() => (q.signal?.throwIfAborted(), find(query, q)));
    last[lane] = mine.catch(() => {}).then(() => {
      if (!q.first || --waiting) return;
      free.resolve();
      free = Promise.withResolvers();
    });
    return orGone(mine, q.signal);
  };
}
