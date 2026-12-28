// D1211 (design/move.md §3): work stays with its folder when Ducter moves. Everything the Log says happened on
// "local" up to a move happened on the computer Ducter left, which goes on as one of its computers. That is said
// once, as a row beside the events, and every event is read through it (log.ts): no event is rewritten, and no
// reader knows about moves. The rows travel with the Log, so several moves in a row add up, and one that comes
// back to a computer finds its own places "local" again.
import { constants, Database } from "bun:sqlite";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export interface HomeMove {
  /** The last event written before it. */
  seq: number;
  /** The computer Ducter left, as a device of the one it went to. */
  from: string;
  /** Its data folder there. */
  dir: string;
  /** What the computer it went to was called until then, when that one had done tasks for it. */
  to?: string;
  /** From a backup file, on another computer: there is no session or folder of a place-less task to go back to. */
  copy?: boolean;
}

/** In the order they happened. */
export function readMoves(db: Database): HomeMove[] {
  if (!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'home_moves'").get()) return [];
  const rows = db.query("SELECT seq, device, dir, came_to, copy FROM home_moves ORDER BY n").all() as { seq: number; device: string; dir: string; came_to: string | null; copy: number }[];
  return rows.map((r) => ({ seq: r.seq, from: r.device, dir: r.dir, ...(r.came_to ? { to: r.came_to } : {}), ...(r.copy ? { copy: true } : {}) }));
}
/** Said in a Log nobody has open, before its folder counts. */
export function addMove(path: string, m: Omit<HomeMove, "seq">): void {
  const db = new Database(path, constants.SQLITE_OPEN_READWRITE);
  try {
    db.exec("PRAGMA synchronous = FULL; CREATE TABLE IF NOT EXISTS home_moves (n INTEGER PRIMARY KEY, seq INTEGER NOT NULL, device TEXT NOT NULL, dir TEXT NOT NULL, came_to TEXT, copy INTEGER NOT NULL DEFAULT 0)");
    db.query("INSERT INTO home_moves (seq, device, dir, came_to, copy) SELECT COALESCE(MAX(seq), 0), ?, ?, ?, ? FROM events").run(m.from, m.dir, m.to ?? null, m.copy ? 1 : 0);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** A repository or a folder: always on some computer, the home's own when it names none. */
const isSpot = (v: Record<string, unknown>) => (v.kind === "repo" && typeof v.repoPath === "string") || (v.kind === "folder" && typeof v.path === "string");
/** A project known only by where it is (folder-info.ts projectKeyOf). */
const KEY = /^folder:([^:]+):/;

/** The same value with every computer in it named as `name` says. */
function renamed(v: unknown, name: (device: string) => string): unknown {
  if (typeof v === "string") return v.startsWith("folder:") ? v.replace(KEY, (_, d: string) => `folder:${name(d)}:`) : v;
  if (Array.isArray(v)) return v.map((x) => renamed(x, name));
  if (!isObject(v)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k.startsWith("folder:") ? (renamed(k, name) as string) : k] = (k === "device" || k === "deviceId") && typeof x === "string" ? name(x || "local") : renamed(x, name);
  if (isSpot(v) && !v.device && name("local") !== "local") out.device = name("local");
  // Here again: said as every place here is, with no computer.
  if ((isSpot(v) || v.kind === "none") && out.device === "local" && v.device !== "local") delete out.device;
  return out;
}

/** Reads one stored event as it is meant today. Undefined: it never moved. */
export function movedReader(moves: HomeMove[]): ((seq: number, kind: string, json: string) => unknown) | undefined {
  const last = moves.at(-1);
  if (!last) return undefined;
  const until = Math.max(...moves.map((m) => m.seq));
  const ids = moves.flatMap((m) => (m.to ? [m.to] : []));
  const marks = ['"local"', "folder:local:", ...ids];
  return (seq, kind, json) => {
    const body: unknown = JSON.parse(json);
    if (seq > until || !isObject(body)) return body;
    // An agent's own steps are its words, not Ducter's: only the runner's say where something ran.
    if (kind === "task_event" && body.from !== "runner") return body;
    const spot = kind === "task_open" || json.includes('"repoPath"') || json.includes('"path"');
    if (!spot && !marks.some((m) => json.includes(m))) return body;
    const name = (device: string) => {
      let d = device;
      for (const m of moves) if (m.seq >= seq) d = d === "local" ? m.from : d === m.to ? "local" : d;
      return d;
    };
    const out = renamed(body, name) as Record<string, unknown>;
    // A task with no folder of the person's has its files and its session on that computer too.
    if (kind === "task_open" && isObject(out.place) && isObject(body.place) && !isSpot(out.place) && (body.place.device || "local") === "local") out.place = placeless(out.place, String(body.taskId ?? ""), moves.filter((m) => m.seq >= seq));
    return out;
  };
}
function placeless(place: Record<string, unknown>, taskId: string, moves: HomeMove[]): Record<string, unknown> {
  let at: HomeMove | undefined; // undefined: the home's own
  for (const m of moves) {
    if (!at) at = m.copy ? undefined : m;
    else if (m.to === at.from) at = undefined;
  }
  const { device: _, ...rest } = place;
  return at ? { ...rest, device: at.from, dir: `${at.dir}/scratch/${taskId}` } : rest.kind === "browser" ? { ...rest, device: "local" } : rest;
}

/** The person's own lists beside the Log (projects, rules, groups): files, so they are said anew, once, as they arrive. */
export function renameInFiles(dir: string, m: Pick<HomeMove, "from" | "to">, write: (path: string, body: unknown) => void): void {
  const name = (d: string) => (d === "local" ? m.from : d === m.to ? "local" : d);
  for (const f of readdirSync(dir)) {
    const path = join(dir, f);
    if (!f.endsWith(".json") || !statSync(path).isFile()) continue;
    let was: unknown;
    try {
      was = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      continue; // not one of these
    }
    const now = renamed(was, name);
    // D204: the Ducter folder per computer, by its id.
    if (f === "settings.json" && isObject(now) && isObject(now.folderPaths)) now.folderPaths = Object.fromEntries(Object.entries(now.folderPaths).map(([k, v]) => [name(k), v]));
    if (JSON.stringify(now) !== JSON.stringify(was)) write(path, now);
  }
}
