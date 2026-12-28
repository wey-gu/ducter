// D1212 (design/backup.md): a backup as pieces, in any store that can put, get, list and delete (backup-store.ts).
//
//   key.json      the backup's own key, locked with the passphrase
//   p/<name>      a piece: a stretch of the Log, or up to 8 MB of a file; named by its content, written once
//   m/<n>-<who>   one backup: which pieces make it up. Written last, so what a kill leaves is only spare pieces
//
// A piece's name is a keyed hash, so the store's owner can't test it for a file they know, and an unchanged piece
// is found there and not sent again. Everything is sealed before it leaves, together with its own name: a store that
// changes a piece, or gives one for another, is noticed. Nothing here needs a store's conditional writes.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scryptSync } from "node:crypto";
import { normalizePassphrase, type BundleItem } from "./move-bundle.ts";

export interface PieceStore {
  put(name: string, bytes: Uint8Array): Promise<void>;
  get(name: string): Promise<Uint8Array | undefined>;
  list(prefix: string): Promise<{ name: string; at: number }[]>;
  del(name: string): Promise<void>;
}

export const PIECE_BYTES = 8 * 1024 * 1024;
export const KEY_FILE = "key.json";
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
/** A source file that isn't there any more. */
export class GoneError extends Error {}
const IV = 12;
const TAG = 16;

export interface BackupKey {
  seal: Buffer;
  name: Buffer;
}
const part = (master: Buffer, what: string) => Buffer.from(hkdfSync("sha256", master, "", `ducter-backup-v1 ${what}`, 32));
export const newMaster = (): Buffer => randomBytes(32);
export const keyFrom = (master: Buffer): BackupKey => ({ seal: part(master, "seal"), name: part(master, "name") });
/** Says whose backups these are, to whoever has the key, and nothing else. */
const idOf = (master: Buffer) => part(master, "id").toString("hex").slice(0, 32);

function encrypt(key: Buffer, name: string, plain: Uint8Array): Buffer {
  const iv = randomBytes(IV);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(name));
  return Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]);
}
/** Throws when the bytes are not what was sealed under this name. */
function decrypt(key: Buffer, name: string, bytes: Uint8Array): Buffer {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < IV + TAG) throw new Error("damaged");
  const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, IV), { authTagLength: TAG });
  d.setAAD(Buffer.from(name));
  d.setAuthTag(b.subarray(-TAG));
  return Buffer.concat([d.update(b.subarray(IV, -TAG)), d.final()]);
}

/** The passphrase only opens the key, so a new one can be made while Ducter still runs, and nothing is sent again. */
export function lockMaster(master: Buffer, passphrase: string): Buffer {
  const salt = randomBytes(16);
  const { N, r, p } = SCRYPT;
  const key = scryptSync(normalizePassphrase(passphrase), salt, 32, SCRYPT);
  return Buffer.from(JSON.stringify({ v: 1, id: idOf(master), N, r, p, salt: salt.toString("base64"), key: encrypt(key, KEY_FILE, master).toString("base64") }));
}
/** Locked in this file: this very key? */
export function isKeyOf(master: Buffer, file: Uint8Array): boolean {
  try {
    return (JSON.parse(Buffer.from(file).toString("utf8")) as { id?: unknown }).id === idOf(master);
  } catch {
    return false;
  }
}
/** Undefined: another passphrase, or not a key file. */
export function openMaster(file: Uint8Array, passphrase: string): Buffer | undefined {
  try {
    const f = JSON.parse(Buffer.from(file).toString("utf8")) as { v: number; N: number; r: number; p: number; salt: string; key: string };
    // The file comes from the store: it may not ask for more work than ours does.
    if (f.v !== 1 || f.N > SCRYPT.N || f.r > SCRYPT.r || f.p > SCRYPT.p) return undefined;
    const key = scryptSync(normalizePassphrase(passphrase), Buffer.from(f.salt, "base64"), 32, { N: f.N, r: f.r, p: f.p, maxmem: SCRYPT.maxmem });
    return decrypt(key, KEY_FILE, Buffer.from(f.key, "base64"));
  } catch {
    return undefined;
  }
}

export const pieceName = (key: BackupKey, plain: Uint8Array): string => `p/${createHmac("sha256", key.name).update(plain).digest("hex")}`;
export function seal(key: BackupKey, name: string, plain: Uint8Array): Buffer {
  const small = Bun.zstdCompressSync(plain as Uint8Array<ArrayBuffer>, { level: 3 });
  const packed = small.length < plain.length * 0.95;
  return encrypt(key.seal, name, Buffer.concat([Buffer.from([packed ? 1 : 0]), packed ? small : plain]));
}
export function unseal(key: BackupKey, name: string, bytes: Uint8Array): Buffer {
  const b = decrypt(key.seal, name, bytes);
  return b[0] === 1 ? Buffer.from(Bun.zstdDecompressSync(b.subarray(1) as Uint8Array<ArrayBuffer>)) : b.subarray(1);
}

/** A row of the Log as it is stored: [seq, ts, persona, stream, origin, kind, body, supersedes]. */
export type LogRow = [number, string, string, string, string, string, string, number | null];
export interface LogPart {
  from: number;
  to: number;
  piece: string;
  /** Bytes of it, open. */
  size: number;
  /** Full: never sent again. The last one grows until it is. */
  full?: boolean;
}
export interface FilePart {
  path: string;
  size: number;
  /** Its size and time where it was read: the same again, it isn't read again. */
  stamp?: string;
  /** Saved sign-ins, open: locked again where they arrive. */
  saved?: boolean;
  pieces: string[];
}
/** Whose it is and what it was made with: what arriving needs to know, as in a bundle's manifest. */
export interface About {
  computer: string;
  os: string;
  partner: string;
  left: { dir: string; machine?: string };
  redo: BundleItem[];
  /** The Ducter that made it, and its Log's schema: an older one opens nothing. */
  version: string;
  schema: number;
}
export interface Backup {
  v: 1;
  n: number;
  at: string;
  /** Which running Ducter wrote it: made anew when one starts from a backup. */
  writer: string;
  about: About;
  /** Everything in it, open. */
  bytes: number;
  /** The Log's own small tables, read in the same moment as its last number. */
  tables: FilePart;
  /** `file`: how large the Log's whole file was, search and all: what it needs again. */
  log: { events: number; file?: number; last: string; parts: LogPart[] };
  files: FilePart[];
}

export interface SourceFile {
  path: string;
  size: number;
  stamp?: string;
  saved?: boolean;
  /** Empty: there is no more of it. */
  read(offset: number, length: number): Promise<Uint8Array>;
}
export interface BackupSource {
  about: About;
  log: {
    /** The last event, and the small tables as they were in that moment. */
    head(): { seq: number; tables: SourceFile };
    /** What the event at `seq` is known by (lineOf): whether a backup is this Log's own past. */
    line(seq: number): string | undefined;
    /** At most `limit` rows from `from` on, in order. Each call is its own short read. */
    rows(from: number, limit: number): LogRow[];
    /** About how large it is, for the bar. */
    size: number;
    file?: number;
    /** Rows changed after they were written, and not yet in the backups (log.ts forgetIn). */
    changed: number[];
  };
  files(): Iterable<SourceFile>;
  /** Of all the files, for the bar. */
  size: number;
}
/** An event by what never changes in it: its words can be forgotten. */
export const lineOf = (seq: number, ts: string, origin: string, kind: string) => createHash("sha256").update(`${seq}\n${ts}\n${origin}\n${kind}`).digest("hex").slice(0, 32);

export const backupName = (n: number, writer: string) => `m/${String(n).padStart(8, "0")}-${writer}`;
const byName = (a: { name: string }, b: { name: string }) => (a.name < b.name ? -1 : 1);

export async function readBackup(store: PieceStore, key: BackupKey, name: string): Promise<Backup> {
  const bytes = await store.get(name);
  if (!bytes) throw new Error("missing");
  const b = JSON.parse(unseal(key, name, bytes).toString("utf8")) as Backup;
  if (b.v !== 1) throw new NewerError();
  return b;
}
/** Made by a newer Ducter: nothing of it is touched. */
export class NewerError extends Error {
  constructor() {
    super("newer");
  }
}
/** Every one that can be read, the newest first. */
export async function readBackups(store: PieceStore, key: BackupKey, damaged?: (name: string) => void): Promise<{ name: string; b: Backup }[]> {
  const out: { name: string; b: Backup }[] = [];
  for (const x of (await store.list("m/")).sort(byName).reverse()) {
    const bytes = await store.get(x.name);
    try {
      if (bytes) out.push({ name: x.name, b: await readBackup({ ...store, get: async () => bytes }, key, x.name) });
    } catch (e) {
      if (e instanceof NewerError) throw e;
      damaged?.(x.name);
    }
  }
  return out;
}

export type BackupResult =
  | { ok: true; name: string; backup: Backup; sent: number; pieces: number }
  /** What is there is not this Log's past: two Ducters, or an older copy of one. Nothing was written. */
  | { ok: false; error: "another"; backup: Backup };

/**
 * One backup. Killed anywhere, the next one finds the pieces already there. `after` is the backup this Ducter was
 * started from, when the person chose an older one than the newest; `rest` is waited for after each piece.
 */
export async function writeBackup(o: { store: PieceStore; key: BackupKey; writer: string; source: BackupSource; now?: number; after?: string; pieceBytes?: number; rest?: () => Promise<void>; said?: (done: number, size: number) => void }): Promise<BackupResult> {
  const { store, key, source } = o;
  const most = o.pieceBytes ?? PIECE_BYTES;
  const all = (await store.list("m/")).sort(byName);
  const n = all.length ? Number(all.at(-1)!.name.slice(2, 10)) + 1 : 1;
  const from = o.after && !all.some((x) => x.name.endsWith(`-${o.writer}`)) ? all.findIndex((x) => x.name === o.after) + 1 : 0;
  let before: Backup | undefined;
  // One that can't be read any more is passed over: the one before it still says whose these are.
  for (const x of all.slice(0, from || all.length).reverse()) {
    const bytes = await store.get(x.name);
    if (!bytes) continue;
    try {
      before = await readBackup({ ...store, get: async () => bytes }, key, x.name);
      break;
    } catch (e) {
      if (e instanceof NewerError) throw e;
    }
  }
  if (before && before.log.events > 0 && source.log.line(before.log.events) !== before.log.last) return { ok: false, error: "another", backup: before };

  const there = new Set((await store.list("p/")).map((x) => x.name));
  let sent = 0;
  let pieces = 0;
  let done = 0;
  const whole = source.log.size + source.size;
  const did = (bytes: number) => o.said?.(Math.min((done += bytes), whole), whole);
  const keep = async (plain: Uint8Array): Promise<string> => {
    const name = pieceName(key, plain);
    if (!there.has(name)) {
      const bytes = seal(key, name, plain);
      await store.put(name, bytes);
      there.add(name);
      sent += bytes.length;
      pieces++;
    }
    await o.rest?.();
    return name;
  };
  const file = async (f: SourceFile): Promise<FilePart> => {
    const out: FilePart = { path: f.path, size: 0, ...(f.stamp ? { stamp: f.stamp } : {}), ...(f.saved ? { saved: true } : {}), pieces: [] };
    for (;;) {
      const b = await f.read(out.size, most);
      if (!b.length) return out;
      out.pieces.push(await keep(b));
      out.size += b.length;
      if (b.length < most) return out;
    }
  };

  const { seq: head, tables } = source.log.head();
  const changed = source.log.changed;
  const parts: LogPart[] = [];
  const logShare = source.log.size / Math.max(1, head);
  /** One piece from `from`: up to `to` when its ends are already set, else until it is full. */
  const cut = async (from: number, to?: number): Promise<LogPart> => {
    const { lines, size, last } = linesOf(source.log.rows, from, to ?? head, to === undefined ? most : Infinity);
    const piece = await keep(Buffer.from(lines.join("\n")));
    return { from, to: last, piece, size, ...(to !== undefined || size >= most ? { full: true } : {}) };
  };
  for (const p of before?.log.parts ?? []) {
    if (!p.full) break;
    // Ends stay where they were, so one changed row costs one piece.
    parts.push(there.has(p.piece) && !changed.some((s) => s >= p.from && s <= p.to) ? p : await cut(p.from, p.to));
    did((p.to - p.from + 1) * logShare);
  }
  for (let from = (parts.at(-1)?.to ?? 0) + 1; from <= head; from = parts.at(-1)!.to + 1) {
    parts.push(await cut(from));
    did((parts.at(-1)!.to - from + 1) * logShare);
  }

  const known = new Map(before?.files.map((f) => [f.path, f]));
  const files: FilePart[] = [];
  for (const f of source.files()) {
    const was = known.get(f.path);
    try {
      files.push(was && f.stamp && was.stamp === f.stamp && was.pieces.every((p) => there.has(p)) ? was : await file(f));
    } catch (e) {
      if (!(e instanceof GoneError)) throw e; // taken away while it was read: as if it had been a moment before
    }
    did(f.size);
  }

  const small = await file(tables);
  const bytes = [...files, small, ...parts].reduce((n, x) => n + x.size, 0);
  const backup: Backup = { v: 1, n, at: new Date(o.now ?? Date.now()).toISOString(), writer: o.writer, about: source.about, bytes, tables: small, log: { events: head, ...(source.log.file ? { file: source.log.file } : {}), last: source.log.line(head) ?? "", parts }, files };
  const name = backupName(n, o.writer);
  const list = seal(key, name, Buffer.from(JSON.stringify(backup)));
  await store.put(name, list);
  return { ok: true, name, backup, sent: sent + list.length, pieces };
}

/** Rows as a piece holds them, from `from` to `to` or until `most` bytes are there. */
function linesOf(rows: BackupSource["log"]["rows"], from: number, to: number, most: number): { lines: string[]; size: number; last: number } {
  const lines: string[] = [];
  let size = 0;
  let at = from;
  while (at <= to && size < most) {
    const got = rows(at, 200);
    if (!got.length || got[0]![0] !== at) throw new Error("the Log has a hole"); // never sent as if it were whole
    for (const r of got) {
      if (r[0] > to || size >= most) break;
      const line = JSON.stringify(r);
      lines.push(line);
      size += Buffer.byteLength(line) + 1;
      at = r[0] + 1;
    }
  }
  return { lines, size, last: at - 1 };
}

/**
 * What the person had forgotten leaves the older backups too: every stretch with such a row is written again without
 * it, each list that named it as well, and the old pieces go at once. Killed anywhere, it is done again from the start.
 */
export async function forgetRows(o: { store: PieceStore; key: BackupKey; seqs: number[]; log: Pick<BackupSource["log"], "rows" | "line">; rest?: () => Promise<void> }): Promise<{ lists: number; pieces: number }> {
  const { store, key } = o;
  const bodies = new Map<number, LogRow>();
  for (const s of o.seqs) for (const r of o.log.rows(s, 1)) if (r[0] === s) bodies.set(s, r);
  if (!bodies.size) return { lists: 0, pieces: 0 };
  const there = new Set((await store.list("p/")).map((x) => x.name));
  const anew = new Map<string, string>();
  const all = await readBackups(store, key);
  let lists = 0;
  for (const { name, b } of all) {
    let touched = false;
    for (const p of b.log.parts) {
      const mine = [...bodies.keys()].filter((s) => s >= p.from && s <= p.to);
      if (!mine.length) continue;
      const as = `${p.from}-${p.to}-${p.piece}`;
      let now = anew.get(as);
      if (!now) {
        // From the piece itself, not from this Log: an older backup can be of a way this Ducter didn't go on.
        const rows = (await readPiece(store, key, p.piece)).toString("utf8").split("\n").map((l) => JSON.parse(l) as LogRow);
        for (const s of mine) {
          const [is, was] = [bodies.get(s)!, rows[s - p.from]!];
          if (was[0] === s && was[1] === is[1] && was[5] === is[5]) rows[s - p.from] = is;
        }
        const plain = Buffer.from(rows.map((r) => JSON.stringify(r)).join("\n"));
        now = pieceName(key, plain);
        if (!there.has(now)) await store.put(now, seal(key, now, plain)), there.add(now);
        anew.set(as, now);
        await o.rest?.();
      }
      if (now !== p.piece) (p.piece = now), (touched = true);
    }
    if (touched) await store.put(name, seal(key, name, Buffer.from(JSON.stringify(b)))), lists++;
  }
  const used = new Set(all.flatMap(({ b }) => piecesOf(b)));
  let pieces = 0;
  for (const as of anew.keys()) {
    const old = as.split("-")[2]!;
    if (!used.has(old) && there.has(old)) await store.del(old), there.delete(old), pieces++;
  }
  return { lists, pieces };
}
const piecesOf = (b: Backup): string[] => [...b.log.parts.map((p) => p.piece), ...b.files.flatMap((f) => f.pieces), ...b.tables.pieces];

/** A piece as it was, or an error: missing, damaged, or another one in its place. */
export async function readPiece(store: PieceStore, key: BackupKey, name: string): Promise<Buffer> {
  const bytes = await store.get(name);
  if (!bytes) throw new Error("missing");
  return unseal(key, name, bytes);
}
export async function* logRows(store: PieceStore, key: BackupKey, b: Backup): AsyncGenerator<LogRow[]> {
  let next = 1;
  for (const p of b.log.parts) {
    const rows = (await readPiece(store, key, p.piece)).toString("utf8").split("\n").map((l) => JSON.parse(l) as LogRow);
    // The Log has no holes: neither may what comes back.
    if (rows[0]?.[0] !== next || rows.at(-1)?.[0] !== p.to || rows.length !== p.to - p.from + 1) throw new Error("damaged");
    next = p.to + 1;
    yield rows;
  }
  if (next !== b.log.events + 1) throw new Error("damaged");
}

/** Which backups stay: the newest of each of the last days, weeks and months that have one. */
export function kept(at: { name: string; at: number }[], many = { days: 7, weeks: 4, months: 6 }): Set<string> {
  const out = new Set<string>();
  const newest = [...at].sort((a, b) => b.at - a.at);
  const DAY = 86_400_000;
  for (const [of, most] of [[(t: number) => Math.floor(t / DAY), many.days], [(t: number) => Math.floor(t / DAY / 7), many.weeks], [(t: number) => new Date(t).toISOString().slice(0, 7), many.months]] as [(t: number) => number | string, number][]) {
    const seen = new Set<number | string>();
    for (const b of newest) {
      if (seen.has(of(b.at)) || seen.size >= most) continue;
      seen.add(of(b.at));
      out.add(b.name);
    }
  }
  if (newest[0]) out.add(newest[0].name);
  return out;
}

/**
 * Old backups, then the pieces no backup left names. A piece younger than `spare` stays: a backup being written, or
 * one that was killed, may count on it. Every backup is read first; one that can't be read just now stops it, with
 * nothing deleted.
 */
export async function sweep(o: { store: PieceStore; key: BackupKey; now: number; spare?: number; many?: Parameters<typeof kept>[1]; /** An error that means "not yet": a bucket's own lock. */ later?: (e: unknown) => boolean }): Promise<{ backups: number; pieces: number }> {
  const all = await o.store.list("m/");
  const read: { name: string; b: Backup }[] = [];
  const old = o.now - (o.spare ?? 7 * 86_400_000);
  for (const x of all) {
    const bytes = await o.store.get(x.name);
    if (!bytes) throw new Error("missing");
    try {
      read.push({ name: x.name, b: await readBackup({ ...o.store, get: async () => bytes }, o.key, x.name) });
    } catch (e) {
      // Damaged for a week: nothing can ever be brought back with it, so it holds nothing back either.
      if (e instanceof NewerError || x.at >= old) throw e;
    }
  }
  const stay = kept(read.map((x) => ({ name: x.name, at: Date.parse(x.b.at) })), o.many);
  const newest = all.map((x) => x.name).sort().at(-1);
  if (newest) stay.add(newest); // whatever the clock said
  const pieces = await o.store.list("p/");
  const gone = async (name: string) => {
    try {
      await o.store.del(name);
      return true;
    } catch (e) {
      if (o.later?.(e)) return false;
      throw e;
    }
  };
  // The backups first: a kill in between leaves spare pieces, never a backup without its own.
  const left = new Set(stay);
  let backups = 0;
  for (const x of all) if (!stay.has(x.name)) (await gone(x.name)) ? backups++ : left.add(x.name);
  const used = new Set(read.filter((x) => left.has(x.name)).flatMap(({ b }) => piecesOf(b)));
  let n = 0;
  for (const x of pieces) if (!used.has(x.name) && x.at < old && (await gone(x.name))) n++;
  return { backups, pieces: n };
}
