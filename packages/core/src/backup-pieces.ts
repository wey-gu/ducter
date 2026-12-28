// D1212, a draft (design/backup.md): a backup as pieces, in any store that can put, get, list and delete. Not wired
// into the product yet.
//
//   key.json      the backup's own key, locked with the passphrase
//   p/<name>      a piece: a stretch of the Log, or up to 8 MB of a file; named by its content, written once
//   m/<n>-<who>   one backup: which pieces make it up. Written last, so what a kill leaves is only spare pieces
//
// A piece's name is a keyed hash, so the store's owner can't test it for a file they know, and an unchanged piece
// is found there and not sent again. Everything is sealed before it leaves, together with its own name: a store that
// changes a piece, or gives one for another, is noticed. Nothing here needs a store's conditional writes.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, scryptSync } from "node:crypto";
import { normalizePassphrase } from "./move-bundle.ts";

export interface PieceStore {
  put(name: string, bytes: Uint8Array): Promise<void>;
  get(name: string): Promise<Uint8Array | undefined>;
  list(prefix: string): Promise<{ name: string; at: number }[]>;
  del(name: string): Promise<void>;
}

export const PIECE_BYTES = 8 * 1024 * 1024;
const KEY_FILE = "key.json";
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const IV = 12;
const TAG = 16;

export interface BackupKey {
  seal: Buffer;
  name: Buffer;
}
const part = (master: Buffer, what: string) => Buffer.from(hkdfSync("sha256", master, "", `ducter-backup-v1 ${what}`, 32));
export const newMaster = (): Buffer => randomBytes(32);
export const keyFrom = (master: Buffer): BackupKey => ({ seal: part(master, "seal"), name: part(master, "name") });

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
  return Buffer.from(JSON.stringify({ v: 1, N, r, p, salt: salt.toString("base64"), key: encrypt(key, KEY_FILE, master).toString("base64") }));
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
  /** Full: never sent again. The last one grows until it is. */
  full?: boolean;
}
export interface FilePart {
  path: string;
  size: number;
  mtime: number;
  pieces: string[];
}
export interface Backup {
  v: 1;
  n: number;
  at: string;
  /** Which running Ducter wrote it: made anew when one starts from a backup. */
  writer: string;
  log: { events: number; last: string; parts: LogPart[] };
  files: FilePart[];
}

export interface BackupSource {
  log: {
    /** The last event, and a hash of the one at `seq`: whether a backup is this Log's own past. */
    head(): number;
    hashAt(seq: number): string | undefined;
    /** At most `limit` rows from `from` on, in order. Each call is its own short read. */
    rows(from: number, limit: number): LogRow[];
    /** Rows changed after they were written (log.ts forgetIn). */
    changed?(): number[];
  };
  files(): Iterable<{ path: string; size: number; mtime: number; read(offset: number, length: number): Promise<Uint8Array> }>;
}

export const backupName = (n: number, writer: string) => `m/${String(n).padStart(8, "0")}-${writer}`;
const byName = (a: { name: string }, b: { name: string }) => (a.name < b.name ? -1 : 1);

export async function readBackup(store: PieceStore, key: BackupKey, name: string): Promise<Backup> {
  const bytes = await store.get(name);
  if (!bytes) throw new Error("missing");
  return JSON.parse(unseal(key, name, bytes).toString("utf8")) as Backup;
}

export type BackupResult =
  | { ok: true; name: string; backup: Backup; sent: number; pieces: number }
  /** What is there is not this Log's past: two Ducters, or an older copy of one. Nothing was written. */
  | { ok: false; error: "another"; backup: Backup };

/**
 * One backup. Killed anywhere, the next one finds the pieces already there. `after` is the backup this Ducter was
 * started from, when the person chose an older one than the newest; `rest` is waited for after each piece.
 */
export async function writeBackup(o: { store: PieceStore; key: BackupKey; writer: string; source: BackupSource; now?: number; after?: string; pieceBytes?: number; rest?: () => Promise<void> }): Promise<BackupResult> {
  const { store, key, source } = o;
  const most = o.pieceBytes ?? PIECE_BYTES;
  const all = (await store.list("m/")).sort(byName);
  const newest = all.at(-1)?.name;
  const n = newest ? Number(newest.slice(2, 10)) + 1 : 1;
  const mine = o.after && newest && !all.some((x) => x.name.endsWith(`-${o.writer}`)) ? o.after : newest;
  const before = mine ? await readBackup(store, key, mine) : undefined;
  if (before && before.log.events > 0 && source.log.hashAt(before.log.events) !== before.log.last) return { ok: false, error: "another", backup: before };

  const there = new Set((await store.list("p/")).map((x) => x.name));
  let sent = 0;
  let pieces = 0;
  const keep = async (plain: Uint8Array): Promise<string> => {
    const name = pieceName(key, plain);
    if (!there.has(name)) {
      const bytes = seal(key, name, plain);
      await store.put(name, bytes);
      there.add(name);
      sent += bytes.length;
      pieces++;
      await o.rest?.();
    }
    return name;
  };

  const head = source.log.head();
  const changed = source.log.changed?.() ?? [];
  const parts: LogPart[] = [];
  /** One piece from `from`: up to `to` when its ends are already set, else until it is full. */
  const cut = async (from: number, to?: number): Promise<LogPart> => {
    const lines: string[] = [];
    let size = 0;
    let at = from;
    while (at <= (to ?? head) && (to !== undefined || size < most)) {
      const rows = source.log.rows(at, 200);
      if (!rows.length) break;
      for (const r of rows) {
        if (r[0] > (to ?? head) || (to === undefined && size >= most)) break;
        const line = JSON.stringify(r);
        lines.push(line);
        size += Buffer.byteLength(line) + 1;
        at = r[0] + 1;
      }
    }
    return { from, to: at - 1, piece: await keep(Buffer.from(lines.join("\n"))), ...(to !== undefined || size >= most ? { full: true } : {}) };
  };
  for (const p of before?.log.parts ?? []) {
    if (!p.full) break;
    // Ends stay where they were, so one changed row costs one piece.
    parts.push(there.has(p.piece) && !changed.some((s) => s >= p.from && s <= p.to) ? p : await cut(p.from, p.to));
  }
  for (let from = (parts.at(-1)?.to ?? 0) + 1; from <= head; from = parts.at(-1)!.to + 1) parts.push(await cut(from));

  const known = new Map(before?.files.map((f) => [f.path, f]));
  const files: FilePart[] = [];
  for (const f of source.files()) {
    const was = known.get(f.path);
    if (was && was.size === f.size && was.mtime === f.mtime && was.pieces.every((p) => there.has(p))) {
      files.push(was);
      continue;
    }
    const out: FilePart = { path: f.path, size: 0, mtime: f.mtime, pieces: [] };
    for (let at = 0; at < f.size; at += most) {
      const b = await f.read(at, Math.min(most, f.size - at));
      if (!b.length) break;
      out.pieces.push(await keep(b));
      out.size += b.length;
    }
    files.push(out);
  }

  const backup: Backup = { v: 1, n, at: new Date(o.now ?? Date.now()).toISOString(), writer: o.writer, log: { events: head, last: source.log.hashAt(head) ?? "", parts }, files };
  const name = backupName(n, o.writer);
  const bytes = seal(key, name, Buffer.from(JSON.stringify(backup)));
  await store.put(name, bytes);
  return { ok: true, name, backup, sent: sent + bytes.length, pieces };
}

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
 * one that was killed, may count on it. Every backup is read first; one that can't be read stops it, with nothing deleted.
 */
export async function sweep(o: { store: PieceStore; key: BackupKey; now: number; spare?: number; many?: Parameters<typeof kept>[1] }): Promise<{ backups: number; pieces: number }> {
  const all = await o.store.list("m/");
  const read = await Promise.all(all.map(async (x) => ({ name: x.name, b: await readBackup(o.store, o.key, x.name) })));
  const stay = kept(read.map((x) => ({ name: x.name, at: Date.parse(x.b.at) })), o.many);
  const used = new Set(read.filter((x) => stay.has(x.name)).flatMap(({ b }) => [...b.log.parts.map((p) => p.piece), ...b.files.flatMap((f) => f.pieces)]));
  const pieces = await o.store.list("p/");
  // The backups first: a kill in between leaves spare pieces, never a backup without its own.
  const old = all.filter((x) => !stay.has(x.name));
  for (const x of old) await o.store.del(x.name);
  const spare = pieces.filter((x) => !used.has(x.name) && x.at < o.now - (o.spare ?? 7 * 86_400_000));
  for (const x of spare) await o.store.del(x.name);
  return { backups: old.length, pieces: spare.length };
}
