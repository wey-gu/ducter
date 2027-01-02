// D1326: a second, read-only way into the Log, on a thread of its own: what may go through a lot of the file is read there, so the
// home goes on answering meanwhile. The thread knows nothing but "run this SELECT": what to ask, and when to stop, is decided here.
import type { Database } from "bun:sqlite";

export interface LogReader {
  /** One read, in turn. Short ones: a statement that has begun can't be stopped. */
  all<T>(sql: string, args: (string | number)[]): Promise<T[]>;
  close(): void;
}

// As text, so the one compiled file holds it: a thread of its own needs a file of its own, and the program has only one (Bun 1.4).
const THREAD = `
import { Database } from "bun:sqlite";
let db;
self.onmessage = ({ data: { id, path, sql, args } }) => {
  try {
    if (!db) { db = new Database(path, { readonly: true }); db.exec("PRAGMA query_only = ON; PRAGMA busy_timeout = 5000; PRAGMA cache_size = -8192;"); }
    self.postMessage({ id, rows: db.query(sql).all(...args) });
  } catch (err) { self.postMessage({ id, error: String(err?.message ?? err) }); }
};`;
/** A thread nobody asked anything for this long is let go, with its memory. */
const IDLE_MS = 60_000;

export function openReader(path: string): LogReader {
  let thread: Worker | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let [n, closed] = [0, false];
  const asked = new Map<number, { ok: (rows: never[]) => void; no: (err: Error) => void }>();
  const end = (why: string) => {
    clearTimeout(idle);
    thread?.terminate();
    thread = undefined;
    for (const a of asked.values()) a.no(new Error(why));
    asked.clear();
  };
  const begin = (): Worker => {
    const url = URL.createObjectURL(new Blob([THREAD], { type: "text/javascript" }));
    const w = new Worker(url);
    w.unref();
    w.onmessage = ({ data }: MessageEvent<{ id: number; rows?: never[]; error?: string }>) => {
      const a = asked.get(data.id);
      asked.delete(data.id);
      if (data.error !== undefined) a?.no(new Error(data.error));
      else a?.ok(data.rows!);
      if (asked.size || thread !== w) return;
      w.unref();
      clearTimeout(idle);
      idle = setTimeout(() => end("the reader rests"), IDLE_MS);
      idle.unref?.();
    };
    w.onerror = (e) => thread === w && end(`the Log's reader stopped: ${e.message}`);
    return w;
  };
  return {
    all: (sql, args) =>
      new Promise((ok, no) => {
        if (closed) return no(new Error("the Log is closed"));
        clearTimeout(idle);
        const w = (thread ??= begin());
        w.ref(); // a program that waits for an answer stays for it
        asked.set(++n, { ok: ok as (rows: never[]) => void, no });
        w.postMessage({ id: n, path, sql, args });
      }),
    close() {
      closed = true;
      end("the Log is closed");
    },
  };
}

/** The same over a connection that is already there: a Log in memory has no file another thread could open. */
export const readerOn = (db: Database): LogReader => ({
  all: async <T>(sql: string, args: (string | number)[]) => {
    await new Promise<void>((r) => setImmediate(r));
    return db.query(sql).all(...args) as T[];
  },
  close() {},
});
