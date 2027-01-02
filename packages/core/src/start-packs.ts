// D1329: what a start reads whole, kept together. A start needs whole histories (every task's states, every card, every line said to a
// task): half a million small rows, and on the disk each page of them lies somewhere else. The same rows are written down together, packed,
// while Ducter works, and a start reads those and only the newest events from the Log.
//
// They are in the Log's own database, not beside it. So there is no other file that could be older, of another home, left behind by a move
// or half written: a stop in the middle leaves the last whole state, as with any event. And the database itself takes them away in the very
// transaction that changes, deletes or puts back an event, whichever Ducter does it. A pack that is there is right; one that isn't, or that
// another version made, or that can't be read, is not used: the start reads the Log as it always did.
//
// What is packed isn't a list to keep up: it is what the last start asked for.
import type { Database } from "bun:sqlite";
import type { Row } from "./log-start.ts";
import { schemaOf } from "./log-lines.ts";

/** A kind's whole history, or every task's own lines. */
export type Shape = string;
export const LINES_SHAPE: Shape = "task_event~lines";

/** Changes when what is in a pack is written another way: others are then not read. */
const FORM = 1;
/** So many events after the last time, what is new is added. */
const EVERY = 2_000;
/** A piece holds about so many bytes before it is packed: what one write to the Log takes stays small. */
const PIECE = 1 << 20;
/** More than so many small pieces at the end become one again. */
const SMALL = 96 << 10;
const SMALL_MAX = 16;

const N = "UPDATE events_packs_state SET n = n + 1, upto = 0;";
const GONE = `BEGIN DELETE FROM events_packs; ${N} END`;
const SCHEMA: Record<string, string> = {
  // `from_` < its events <= `upto`. The words last: a look at the others doesn't go through them.
  events_packs: "CREATE TABLE events_packs (shape TEXT NOT NULL, upto INTEGER NOT NULL, from_ INTEGER NOT NULL, form TEXT NOT NULL, rows INTEGER NOT NULL, sum INTEGER NOT NULL, size INTEGER NOT NULL, bytes BLOB NOT NULL)",
  events_packs_by: "CREATE UNIQUE INDEX events_packs_by ON events_packs(shape, upto, from_, form, rows, sum, size)",
  // `n`: how often the past was changed. `upto`: the newest event in any pack. `schema`: SQLite's own count of changes to the tables and
  // triggers when the packs were last known to be right: had a trigger been away for a while, it is another.
  events_packs_state: "CREATE TABLE events_packs_state (one INTEGER PRIMARY KEY CHECK (one = 1), n INTEGER NOT NULL, upto INTEGER NOT NULL, schema INTEGER NOT NULL)",
  events_packs_change: `CREATE TRIGGER events_packs_change AFTER UPDATE ON events ${GONE}`,
  events_packs_drop: `CREATE TRIGGER events_packs_drop AFTER DELETE ON events ${GONE}`,
  // An event put in among those that are packed (a backup's, found later), or in the place of one.
  events_packs_among: `CREATE TRIGGER events_packs_among AFTER INSERT ON events WHEN NEW.seq <= (SELECT upto FROM events_packs_state) ${GONE}`,
};

// Plain words for a thread of its own (as log-reader.ts says). It only reads the Log and packs; what it made goes back to the one that
// writes, which says when the next may come.
const THREAD = `
import { Database } from "bun:sqlite";
const index = (xs) => { const at = new Map(), all = []; const of = xs.map((x) => { let i = at.get(x); if (i === undefined) at.set(x, (i = all.length)), all.push(x); return i; }); return [all, of]; };
let db, go;
self.onmessage = async ({ data }) => {
  if (data.go !== undefined) return go?.(data.go);
  const { path, jobs, most, rest } = data;
  try {
    db = new Database(path, { readonly: true });
    db.exec("PRAGMA query_only = ON; PRAGMA busy_timeout = 5000; PRAGMA cache_size = -4096;");
    for (const j of jobs) {
      for (let from = j.from, more = true; more; ) {
        const t = performance.now();
        const got = [];
        const state = db.transaction(() => {
          const s = db.query("SELECT n, (SELECT COALESCE(MAX(seq), 0) FROM events) AS head FROM events_packs_state").get();
          let size = 0;
          more = false;
          for (const r of db.query(j.sql).iterate(...j.args, from, -1)) { got.push(r); if ((size += r.body.length + 100) >= most) { more = true; break; } }
          return s;
        })();
        const upto = more ? got.at(-1).seq : state.head;
        const meta = { seq: got.map((r, i) => r.seq - (i ? got[i - 1].seq : 0)), ts: got.map((r) => r.ts), persona: index(got.map((r) => r.persona)), stream: index(got.map((r) => r.stream)), origin: index(got.map((r) => r.origin)), sup: got.map((r) => r.supersedes ?? 0), len: got.map((r) => r.body.length) };
        const raw = Buffer.from(JSON.stringify(meta) + "\\n" + got.map((r) => r.body).join(""));
        const bytes = Bun.zstdCompressSync(raw, { level: 3 });
        const next = new Promise((ok) => (go = ok));
        self.postMessage({ shape: j.shape, from, upto, n: state.n, rows: got.length, sum: Bun.hash.crc32(bytes), bytes, first: from === j.from });
        if (!(await next)) return;
        from = upto;
        if (rest) await Bun.sleep(Math.max(100, Math.min(5000, rest * (performance.now() - t))));
      }
    }
    self.postMessage({ done: true });
  } catch (err) { self.postMessage({ done: true, error: String(err?.message ?? err) }); } finally { db?.close(); }
};`;

interface Made {
  shape: Shape;
  from: number;
  upto: number;
  n: number;
  rows: number;
  sum: number;
  bytes: Uint8Array;
  /** The first of a job: what was there from here on goes. */
  first: boolean;
}

export interface StartPacks {
  /** The whole of it as the Log has it now, or undefined: there is no pack of it. */
  read(shape: Shape): Row[] | undefined;
  /** A start asked for it: it is packed from now on. */
  wanted(shape: Shape): void;
  /** Ducter is up: pack what the start asked for, and go on. */
  begin(): void;
  /** What is packed is written now, whole. For tests and the lab. */
  now(rest?: number): Promise<void>;
  /** Something was forgotten: the database took the packs away, and the thread, which may have read it, ends. */
  forget(): void;
  close(): void;
}

/** A shape's rows after a place, in order: two more arguments, the place and how many. */
export interface ShapeSql {
  sql: string;
  args: string[];
  /** What decides which rows these are: packs made by another rule aren't read. */
  rule: string;
}

/** Whether the next start has packs to read: what an update reads ahead (D1205). */
export const packsIn = (db: Database): number => (db.query("SELECT 1 FROM sqlite_master WHERE name = 'events_packs'").get() ? (db.query("SELECT COUNT(*) AS n FROM events_packs").get() as { n: number }).n : 0);

/** `came`: the schema's count as the last Ducter left it. `through`: a change of the schema. `sql` undefined: it can't be asked now. */
export function openStartPacks(o: { db: Database; path: string; came: number; sql(shape: Shape): ShapeSql | undefined; through(change: () => void): void; head(): number; every?: number }): StartPacks | undefined {
  const { db } = o;
  const formOf = (s: ShapeSql) => `${FORM} ${Bun.hash(s.rule).toString(36)}`;
  const pieces = (shape: Shape) => db.query("SELECT from_, upto, form, rows, sum, size FROM events_packs INDEXED BY events_packs_by WHERE shape = ? ORDER BY upto").all(shape) as { from_: number; upto: number; form: string; rows: number; sum: number; size: number }[];
  const ours = () => {
    const now = new Map((db.query("SELECT name, sql FROM sqlite_master WHERE name GLOB 'events_packs*'").all() as { name: string; sql: string }[]).map((r) => [r.name, r.sql]));
    return Object.entries(SCHEMA).every(([name, sql]) => now.get(name) === sql);
  };
  const say = () => db.query("UPDATE events_packs_state SET schema = ?").run(schemaOf(db));
  const sayIfOurs = () => void (ours() && say());
  try {
    const same = ours();
    const state = same ? (db.query("SELECT schema FROM events_packs_state").get() as { schema: number } | null) : null;
    if (!state)
      o.through(() => {
        // Triggers first: one left without its table would refuse every write to the Log.
        for (const { type, name } of db.query("SELECT type, name FROM sqlite_master WHERE name GLOB 'events_packs*' AND sql IS NOT NULL ORDER BY type = 'trigger' DESC, type = 'index' DESC").all() as { type: string; name: string }[]) db.exec(`DROP ${type} ${name}`);
        for (const sql of Object.values(SCHEMA)) db.exec(sql);
        db.exec("INSERT INTO events_packs_state (one, n, upto, schema) VALUES (1, 0, 0, 0)");
      });
    else if (state.schema !== o.came) db.transaction(() => db.exec(`DELETE FROM events_packs; ${N}`)).immediate();
    say();
  } catch (err) {
    console.warn(`[log] what a start reads couldn't be kept together, so a start reads slower: ${(err as Error).message}`);
    return undefined;
  }
  const wanted = new Set<Shape>();

  const unpack = (shape: Shape, form: string): { rows: Row[]; upto: number } | undefined => {
    const all = db.query("SELECT from_, upto, form, rows, sum, bytes FROM events_packs WHERE shape = ? ORDER BY upto").iterate(shape) as IterableIterator<{ from_: number; upto: number; form: string; rows: number; sum: number; bytes: Uint8Array }>;
    const kind = shape.split("~")[0]!;
    const rows: Row[] = [];
    let seen: number | undefined;
    for (const p of all) {
      if (p.form !== form) return undefined; // another version's
      if (p.from_ !== (seen ?? 0) || Bun.hash.crc32(p.bytes) !== p.sum) throw new Error("it is damaged");
      const raw = Buffer.from(Bun.zstdDecompressSync(p.bytes));
      const cut = raw.indexOf(10);
      const m = JSON.parse(raw.toString("utf8", 0, cut)) as { seq: number[]; ts: string[]; persona: [string[], number[]]; stream: [string[], number[]]; origin: [string[], number[]]; sup: number[]; len: number[] };
      const text = raw.toString("utf8", cut + 1);
      if (m.seq.length !== p.rows) throw new Error("it is damaged");
      let [seq, pos] = [0, 0];
      for (let i = 0; i < p.rows; i++) {
        seq += m.seq[i]!;
        rows.push({ seq, ts: m.ts[i]!, persona: m.persona[0][m.persona[1][i]!]!, stream: m.stream[0][m.stream[1][i]!]!, origin: m.origin[0][m.origin[1][i]!]!, kind, body: text.slice(pos, (pos += m.len[i]!)), supersedes: m.sup[i] || null });
      }
      if (pos !== text.length) throw new Error("it is damaged");
      seen = p.upto;
    }
    return seen === undefined ? undefined : { rows, upto: seen };
  };

  /** One piece goes into the Log, if nothing of the past was changed since it was read, and it follows what is there. */
  const put = db.transaction((m: Made, form: string): boolean => {
    const s = ours() ? (db.query("SELECT n FROM events_packs_state").get() as { n: number } | null) : null;
    if (!s || s.n !== m.n) return false;
    if (m.first) db.query("DELETE FROM events_packs WHERE shape = ? AND from_ >= ?").run(m.shape, m.from);
    const before = (db.query("SELECT MAX(upto) AS u FROM events_packs INDEXED BY events_packs_by WHERE shape = ?").get(m.shape) as { u: number | null }).u ?? 0;
    if (before !== m.from) return false;
    db.query("INSERT INTO events_packs (shape, upto, from_, form, rows, sum, size, bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(m.shape, m.upto, m.from, form, m.rows, m.sum, m.bytes.length, m.bytes);
    db.query("UPDATE events_packs_state SET upto = MAX(upto, ?), schema = ?").run(m.upto, schemaOf(db));
    return true;
  });

  let thread: Worker | undefined;
  let end: (() => void) | undefined; // ends what the thread is at
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let notBefore = 0; // after one that failed (a full disk): in an hour, not every minute
  const write = (rest: number): Promise<void> => {
    if (closed || thread || !o.head()) return Promise.resolve();
    const forms = new Map<Shape, string>();
    const jobs = [...wanted].flatMap((shape) => {
      const ask = o.sql(shape);
      if (!ask) return [];
      const form = formOf(ask);
      forms.set(shape, form);
      const have = pieces(shape);
      const good = have.every((p, i) => p.form === form && p.from_ === (have[i - 1]?.upto ?? 0));
      if (good && have.length && have.at(-1)!.upto >= o.head()) return [];
      let from = good ? (have.at(-1)?.upto ?? 0) : 0;
      const big = have.findLastIndex((p) => p.size >= SMALL);
      if (good && have.length - big - 1 > SMALL_MAX) from = have[big + 1]!.from_;
      return [{ shape, sql: ask.sql, args: ask.args, from }];
    });
    if (!jobs.length) return Promise.resolve();
    const url = URL.createObjectURL(new Blob([THREAD], { type: "text/javascript" }));
    const w = (thread = new Worker(url));
    w.unref();
    return new Promise((ok) => {
      const over = (why?: string) => {
        if (thread === w) (thread = undefined), (end = undefined);
        w.terminate();
        URL.revokeObjectURL(url);
        if (why) (notBefore = Date.now() + 3_600_000), console.warn(`[log] what a start reads wasn't packed: ${why}`);
        ok();
      };
      end = over;
      w.onmessage = ({ data: d }: MessageEvent<Made | { done: true; error?: string }>) => {
        if (thread !== w) return; // ended meanwhile
        if ("done" in d) return over(d.error);
        try {
          const go = put.immediate(d, forms.get(d.shape)!);
          w.postMessage({ go });
          if (!go) over(); // something was forgotten meanwhile: begun anew the next time
        } catch (err) {
          over((err as Error).message);
        }
      };
      w.onerror = (e) => over(e.message);
      w.postMessage({ path: o.path, jobs, most: PIECE, rest });
    });
  };
  let lastHead = 0;
  const turn = () => {
    timer = setTimeout(async () => {
      try {
        if (Date.now() >= notBefore && (o.head() - lastHead >= (o.every ?? EVERY) || [...wanted].some((s) => o.sql(s) && !pieces(s).length))) (lastHead = o.head()), await write(4);
      } catch (err) {
        console.warn(`[log] what a start reads wasn't packed: ${(err as Error).message}`);
      }
      if (!closed) turn();
    }, 60_000);
    timer.unref?.();
  };

  return {
    read(shape) {
      const ask = o.sql(shape);
      if (!ask) return undefined;
      try {
        // Both in one view of the database: what is packed, and what came after it.
        return db.transaction(() => {
          const p = unpack(shape, formOf(ask));
          if (!p) return undefined;
          const kind = shape.split("~")[0]!;
          for (const r of db.query(ask.sql).all(...ask.args, p.upto, -1) as Row[]) p.rows.push(r.kind ? r : { ...r, kind });
          return p.rows;
        })();
      } catch (err) {
        console.warn(`[log] the pack of ${shape} isn't used: ${(err as Error).message}`);
        try {
          db.query("DELETE FROM events_packs WHERE shape = ?").run(shape);
        } catch {
          /* the Log can't be written now: it isn't used at the next start either */
        }
        return undefined;
      }
    },
    wanted: (shape) => void wanted.add(shape),
    begin() {
      try {
        // What no start asks for any more goes.
        for (const { shape } of db.query("SELECT DISTINCT shape FROM events_packs INDEXED BY events_packs_by").all() as { shape: string }[]) if (!wanted.has(shape)) db.query("DELETE FROM events_packs WHERE shape = ?").run(shape);
        sayIfOurs();
        lastHead = Math.min(o.head(), ...[...wanted].map((s) => pieces(s).at(-1)?.upto ?? 0));
      } catch (err) {
        console.warn(`[log] what a start reads wasn't packed: ${(err as Error).message}`);
      }
      if (!timer) turn();
    },
    now: (rest = 0) => write(rest),
    forget: () => end?.(),
    close() {
      closed = true;
      clearTimeout(timer);
      end?.();
      try {
        sayIfOurs(); // the tables of the other parts made since the start changed the count
      } catch {
        /* then the next start packs anew */
      }
    },
  };
}
