// D1100 (design/link.md): what keeps two computers one task through a cut, on disk.
// - the journal: every frame a session here says, numbered per session, kept until the home has it;
// - the ledger: every request with an effect, by its id, so asking again never runs it twice.
// One SQLite file, owner-only. Used by a worker (its sessions, the home's requests) and by the home
// (its agents' tool calls).
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

/** What a session may keep unread before it is closed: a home away for long, never a normal cut. */
export const JOURNAL_MAX_BYTES = 256 * 1024 * 1024;
/** An answer nobody fetched is kept this long (a home that was away overnight still hears it). */
export const ANSWER_KEEP_MS = 24 * 60 * 60_000;
/** An answer larger than this is not kept on disk; only that the request finished. */
export const ANSWER_MAX_BYTES = 4 * 1024 * 1024;

export interface NumberedFrame {
  n: number;
  frame: Record<string, unknown>;
}

export interface Journal {
  /** The frame's number in its session (1, 2, 3 …), once it is written down. */
  append(key: string, frame: object): number;
  /** The frames after `n`, oldest first. */
  since(key: string, n: number, limit?: number): NumberedFrame[];
  /** The home has everything up to `n`. */
  ack(key: string, n: number): void;
  /** Every session not forgotten yet: running, or ended with words the home doesn't have. */
  keys(): string[];
  /** The last number given out in a session (0: it said nothing yet). */
  last(key: string): number;
  /** Bytes a session keeps for the home. */
  bytes(key: string): number;
  forget(key: string): void;
}

/** What became of a request. `interrupted`: it started, and the process that ran it is gone. */
export type Outcome = { state: "new" } | { state: "running" } | { state: "done"; answer: unknown } | { state: "interrupted" };

export interface Ledger {
  /** Writes the request down as started when it is new; else says what became of it. */
  begin(id: string, what: string): Outcome;
  done(id: string, answer: unknown): void;
  forget(id: string): void;
}

export interface LinkStore {
  journal: Journal;
  ledger: Ledger;
  close(): void;
}

export function openLinkStore(path: string, o: { now?: () => number; boot?: string; /** How long an answer nobody fetched is kept. */ keepMs?: number } = {}): LinkStore {
  const now = o.now ?? Date.now;
  const keep = o.keepMs ?? ANSWER_KEEP_MS;
  const boot = o.boot ?? crypto.randomUUID();
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new Database(path, { create: true });
  // Sessions' words: owner-only before WAL is on, so its side files get the same mode (as the Log's).
  if (path !== ":memory:")
    for (const f of [path, `${path}-wal`, `${path}-shm`])
      try {
        if (existsSync(f)) chmodSync(f, 0o600);
      } catch {
        /* not ours to change */
      }
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS frames (key TEXT NOT NULL, n INTEGER NOT NULL, frame TEXT NOT NULL, PRIMARY KEY (key, n)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS heads (key TEXT PRIMARY KEY, n INTEGER NOT NULL, bytes INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, what TEXT NOT NULL, boot TEXT NOT NULL, at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, answer TEXT) WITHOUT ROWID;
  `);
  db.prepare("DELETE FROM requests WHERE at < ?").run(now() - keep);

  const head = db.prepare("SELECT n, bytes FROM heads WHERE key = ?");
  const putHead = db.prepare("INSERT INTO heads (key, n, bytes) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET n = excluded.n, bytes = excluded.bytes");
  const putFrame = db.prepare("INSERT INTO frames (key, n, frame) VALUES (?, ?, ?)");
  const append = db.transaction((key: string, text: string) => {
    const h = head.get(key) as { n: number; bytes: number } | null;
    const n = (h?.n ?? 0) + 1;
    putFrame.run(key, n, text);
    putHead.run(key, n, (h?.bytes ?? 0) + text.length);
    return n;
  });
  const ack = db.transaction((key: string, n: number) => {
    const freed = (db.query("SELECT COALESCE(SUM(LENGTH(frame)), 0) AS b FROM frames WHERE key = ? AND n <= ?").get(key, n) as { b: number }).b;
    db.prepare("DELETE FROM frames WHERE key = ? AND n <= ?").run(key, n);
    db.prepare("UPDATE heads SET bytes = MAX(0, bytes - ?) WHERE key = ?").run(freed, key);
  });

  let swept = now();
  const sweep = () => {
    if (now() - swept < Math.min(keep / 2, 60 * 60_000)) return;
    swept = now();
    db.prepare("DELETE FROM requests WHERE at < ?").run(now() - keep);
  };

  return {
    journal: {
      append: (key, frame) => append(key, JSON.stringify(frame)),
      since: (key, n, limit = 500) =>
        (db.query("SELECT n, frame FROM frames WHERE key = ? AND n > ? ORDER BY n LIMIT ?").all(key, n, limit) as { n: number; frame: string }[]).map((r) => ({ n: r.n, frame: JSON.parse(r.frame) })),
      ack: (key, n) => void ack(key, n),
      keys: () => (db.query("SELECT key FROM heads").all() as { key: string }[]).map((r) => r.key),
      last: (key) => (head.get(key) as { n: number } | null)?.n ?? 0,
      bytes: (key) => (head.get(key) as { bytes: number } | null)?.bytes ?? 0,
      forget(key) {
        db.prepare("DELETE FROM frames WHERE key = ?").run(key);
        db.prepare("DELETE FROM heads WHERE key = ?").run(key);
      },
    },
    ledger: {
      begin(id, what) {
        sweep();
        const r = db.query("SELECT boot, done, answer FROM requests WHERE id = ?").get(id) as { boot: string; done: number; answer: string | null } | null;
        if (!r) {
          db.prepare("INSERT INTO requests (id, what, boot, at) VALUES (?, ?, ?, ?)").run(id, what, boot, now());
          return { state: "new" };
        }
        if (r.done) return { state: "done", answer: r.answer === null ? undefined : JSON.parse(r.answer) };
        return { state: r.boot === boot ? "running" : "interrupted" };
      },
      done(id, answer) {
        const text = answer === undefined ? null : JSON.stringify(answer);
        db.prepare("UPDATE requests SET done = 1, answer = ? WHERE id = ?").run(text && text.length > ANSWER_MAX_BYTES ? null : text, id);
      },
      forget: (id) => void db.prepare("DELETE FROM requests WHERE id = ?").run(id),
    },
    close: () => db.close(),
  };
}

/**
 * The requests that only read: they may be asked twice, and fail at once when the link goes. Any
 * other request counts as having an effect (deny by default: a new one is safe before anyone thinks
 * of this list).
 */
export const READS: ReadonlySet<string> = new Set([
  "plan", "changes", "copyFacts", "branchRules", "remoteBranch", "folderChanges", "folderInfo", "repos", "clones", "browse",
  // Ducter's own browser, driven step by step from the home: a step that waited would act on another page.
  "chromeLaunch", "cdpSend", "chromeQuit", "browserReady",
  "models", "inventory", "accountUsage", "files_look", "files_pack", "shown", "shownAhead", "wb", "wbFetch", "check", "attach",
]);
