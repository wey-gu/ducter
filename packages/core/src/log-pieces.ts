// D1227: long reads of the Log in small pieces, so that everything else runs in between.
import type { LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";

/** Awaited between two steps of a long piece of work: lets everything else run once this has gone on for a moment. */
export function pauses(ms = 8): () => Promise<void> {
  let from = performance.now();
  return async () => {
    if (performance.now() - from < ms) return;
    await new Promise<void>((r) => setImmediate(r));
    from = performance.now();
  };
}

/** The first event from that time on. */
export function seqAt(log: Pick<LogStore, "read" | "head">, iso: string): number {
  let [a, b] = [1, log.head() + 1];
  while (a < b) {
    const mid = (a + b) >> 1;
    if ((log.read({ fromSeq: mid, limit: 1 })[0]?.ts ?? "~") < iso) a = mid + 1;
    else b = mid;
  }
  return a;
}

const STEP = 500;
const PAGE = 100;
/**
 * Every event of these kinds from there to the Log's end, oldest first, and what is written meanwhile. What it costs goes by
 * what it finds, not by how long the Log is (D1316): each kind is read by its own index, a page at a time, and a task's own
 * events from one to the next.
 */
export async function* inPieces(log: Pick<LogStore, "read" | "head">, q: { stream?: string; kinds: LogEvent["kind"][]; text?: string; from: number }, pause = pauses()): AsyncGenerator<LogEvent> {
  const { from, ...how } = q;
  if (how.stream || how.text || how.kinds.includes("task_event")) {
    let step = STEP;
    for (let at = from; at <= log.head(); ) {
      const end = log.head() + 1;
      const next = how.stream ? log.read({ stream: how.stream, kinds: how.kinds, fromSeq: at, limit: 1 })[0]?.seq : at;
      at = Math.min((next ?? end) + step, end);
      const t = performance.now();
      const got = next === undefined ? [] : log.read({ ...how, fromSeq: next, beforeSeq: at, limit: step });
      const ms = performance.now() - t;
      step = ms > 4 ? Math.max(STEP, step >> 1) : ms < 1 ? Math.min(100 * STEP, step * 2) : step; // a stretch with little in it is passed in few reads
      yield* got;
      await pause();
    }
    return;
  }
  for (let at = from; at <= log.head(); ) {
    const end = log.head() + 1;
    const lanes = [...new Set(how.kinds)].map((kind) => ({ kind, at, rows: [] as LogEvent[], i: 0, over: false }));
    for (let n = 1; ; n++) {
      let first: (typeof lanes)[0] | undefined;
      for (const l of lanes) {
        if (l.i === l.rows.length && !l.over) {
          l.rows = log.read({ kinds: [l.kind], fromSeq: l.at, beforeSeq: end, limit: PAGE });
          l.i = 0;
          l.over = l.rows.length < PAGE;
          l.at = (l.rows.at(-1)?.seq ?? end) + 1;
          await pause();
        }
        if (l.i < l.rows.length && (!first || l.rows[l.i]!.seq < first.rows[first.i]!.seq)) first = l;
      }
      if (!first) break;
      yield first.rows[first.i++]!;
      if (n % PAGE === 0) await pause();
    }
    at = end;
  }
}

/** One going-through: what it made, how far it has read, and the age of the Log it read. Another age is another one, never this one begun again. */
interface Fill<T> {
  it: T;
  upTo: number;
  age: string | undefined;
  going?: Promise<void>;
}
/**
 * What a part knows from every event of these kinds, and goes on knowing (D1318): gone through in pieces the first time, then only
 * what was written since. Begun anew when something already in the Log was changed (a forget, another program's write). Whoever asks
 * gets one that has read all there was when they asked, of a Log that is still that one: never one half made, whoever else asks meanwhile.
 */
export function grown<T>(log: Pick<LogStore, "read" | "head" | "age">, q: { kinds: LogEvent["kind"][]; from?: number }, begin: () => T, add: (to: T, e: LogEvent) => void): (pause?: () => Promise<void>) => Promise<T> {
  let fill: Fill<T> | undefined;
  const more = async (f: Fill<T>, pause?: () => Promise<void>) => {
    const head = log.head();
    for await (const e of inPieces(log, { kinds: q.kinds, from: f.upTo + 1 }, pause)) {
      if (log.age?.() !== f.age) return;
      add(f.it, e);
      f.upTo = e.seq;
    }
    if (log.age?.() === f.age) f.upTo = Math.max(f.upTo, head);
  };
  return async (pause) => {
    for (const asked = log.head(); ; ) {
      const age = log.age?.();
      if (!fill || fill.age !== age) fill = { it: begin(), upTo: (q.from ?? 0) - 1, age };
      const f = fill;
      if (!f.going && f.upTo >= asked) return f.it;
      await (f.going ??= more(f, pause).finally(() => (f.going = undefined)));
    }
  };
}
