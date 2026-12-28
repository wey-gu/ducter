// D1212 (design/backup.md): a backup as pieces, in any store that can put, get, list and delete (backup-store.ts).
//
//   key.json      the backup's own key, locked with the passphrase; key-copy.json is the same once more
//   p/<name>      a piece: a stretch of the Log, or up to 8 MB of a file; named by its content, written once
//   m/<n>-<who>   one backup: which pieces make it up. Written last, so what a kill leaves is only spare pieces
//
// A piece's name is a keyed hash, so the store's owner can't test it for a file they know, and an unchanged piece
// is found there and not sent again. Everything is sealed before it leaves, together with its own name: a store that
// changes a piece, or gives one for another, is noticed. Nothing here needs a store's conditional writes.
//
// The place is the truth (`Shelf`): nothing is deleted on the word of anything else, only names of our own form are
// ours, and what a list names is read back in turn (`check`) and mended from here while the source still exists.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scryptSync } from "node:crypto";
import { StoreError } from "./backup-store.ts";
import { normalizePassphrase, type BundleItem } from "./move-bundle.ts";

export interface Entry {
  name: string;
  at: number;
  /** Its sealed bytes. Absent: the place can't say without fetching it. */
  size?: number;
}
export interface PieceStore {
  put(name: string, bytes: Uint8Array): Promise<void>;
  get(name: string): Promise<Uint8Array | undefined>;
  list(prefix: string): Promise<Entry[]>;
  del(name: string): Promise<void>;
}

export const PIECE_BYTES = 8 * 1024 * 1024;
export const KEY_FILE = "key.json";
/** The one thing nothing else there can stand in for. */
export const KEY_COPY = "key-copy.json";
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
/** A source file that isn't there any more. */
export class GoneError extends Error {}
/** A source file that is there and can't be read: this computer's trouble, never the place's. */
export class UnreadError extends Error {}
/** It was written while it was read, twice: parts of it may be of two moments. */
class MixedError extends Error {
  constructor(readonly as: FilePart) {
    super("changed while it was read");
  }
}
/** The place gave bytes that aren't what was sealed, twice, or none. Its message is the name that was asked for. */
export class DamagedError extends Error {}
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
export const idOf = (master: Buffer) => part(master, "id").toString("hex").slice(0, 32);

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

/** One passphrase's way to the key. `n`: the later it was made, the higher. */
export interface Lock {
  n: number;
  N: number;
  r: number;
  p: number;
  salt: string;
  key: string;
}
/** key.json: whose backups these are, and every passphrase that opens them: one, or while a new one isn't written down yet, that and the one before. */
export interface KeyFile {
  id: string;
  locks: Lock[];
}
/** No file asks for more work than this. */
const MOST_LOCKS = 8;
const sumOf = (f: KeyFile) => createHash("sha256").update(JSON.stringify([f.id, f.locks])).digest("hex");
export function packKeys(f: KeyFile): Buffer {
  const { id } = f;
  const locks = [...f.locks].sort((a, b) => b.n - a.n || (a.salt < b.salt ? 1 : -1)).slice(0, MOST_LOCKS);
  return Buffer.from(JSON.stringify({ v: 1, id, locks, sum: sumOf({ id, locks }) }));
}
/** Undefined: cut short, written over, or never one. What is wrong is the file then, never a passphrase. */
export function readKeyFile(file: Uint8Array | undefined): KeyFile | undefined {
  if (!file) return undefined;
  try {
    const f = JSON.parse(Buffer.from(file).toString("utf8")) as KeyFile & { sum?: unknown };
    return typeof f.id === "string" && Array.isArray(f.locks) && f.sum === sumOf(f) ? { id: f.id, locks: f.locks } : undefined;
  } catch {
    return undefined;
  }
}
export const isKeyFile = (file: Uint8Array): boolean => Boolean(readKeyFile(file));
/** Locked in this file: this very key? */
export const isKeyOf = (master: Buffer, file: Uint8Array): boolean => readKeyFile(file)?.id === idOf(master);
/** The passphrase only opens the key, so a new one can be made while Ducter still runs, and nothing is sent again. `beside`: the ways that go on opening it. `before`: every way there was, so that this one counts as newer than each. */
export function lockMaster(master: Buffer, passphrase: string, beside: Lock[] = [], before = beside): { file: Buffer; lock: Lock } {
  const salt = randomBytes(16);
  const { N, r, p } = SCRYPT;
  const key = scryptSync(normalizePassphrase(passphrase), salt, 32, SCRYPT);
  const lock: Lock = { n: Math.max(0, ...before.map((x) => x.n)) + 1, N, r, p, salt: salt.toString("base64"), key: encrypt(key, KEY_FILE, master).toString("base64") };
  return { file: packKeys({ id: idOf(master), locks: [lock, ...beside] }), lock };
}
/** `mine`, and what was made after them elsewhere: with an older copy of this home, the passphrase the person has now is only in the place. */
export function joinLocks(mine: Lock[], there: Lock[]): Lock[] {
  const top = Math.max(0, ...mine.map((x) => x.n));
  const out = [...mine];
  for (const x of there) if (x.n >= top && !out.some((y) => y.salt === x.salt)) out.push(x);
  return out;
}
export const openMaster = (file: Uint8Array | undefined, passphrase: string): Buffer | undefined => openLock(file, passphrase)?.master;
/** The key, and which lock it was that opened. Undefined: another passphrase, or not a key file. */
export function openLock(file: Uint8Array | undefined, passphrase: string): { master: Buffer; lock: Lock } | undefined {
  for (const l of readKeyFile(file)?.locks.slice(0, MOST_LOCKS) ?? [])
    try {
      // The file comes from the store: it may not ask for more work than ours does.
      if (l.N > SCRYPT.N || l.r > SCRYPT.r || l.p > SCRYPT.p) continue;
      const key = scryptSync(normalizePassphrase(passphrase), Buffer.from(l.salt, "base64"), 32, { N: l.N, r: l.r, p: l.p, maxmem: SCRYPT.maxmem });
      return { master: decrypt(key, KEY_FILE, Buffer.from(l.key, "base64")), lock: l };
    } catch {}
  return undefined;
}

export const pieceName = (key: BackupKey, plain: Uint8Array): string => `p/${createHmac("sha256", key.name).update(plain).digest("hex")}`;
/** The same bytes under other names: for a bucket whose lock keeps a piece that went bad under its first. */
const NAMES = 4;
const nameOf = (key: BackupKey, first: string, nth: number) => (nth ? `p/${createHmac("sha256", key.name).update(`${first} ${nth}`).digest("hex")}` : first);
const isLocked = (e: unknown) => e instanceof StoreError && e.why === "locked";
export function seal(key: BackupKey, name: string, plain: Uint8Array): Buffer {
  const small = Bun.zstdCompressSync(plain as Uint8Array<ArrayBuffer>, { level: 3 });
  const packed = small.length < plain.length * 0.95;
  return encrypt(key.seal, name, Buffer.concat([Buffer.from([packed ? 1 : 0]), packed ? small : plain]));
}
export function unseal(key: BackupKey, name: string, bytes: Uint8Array): Buffer {
  const b = decrypt(key.seal, name, bytes);
  return b[0] === 1 ? Buffer.from(Bun.zstdDecompressSync(b.subarray(1) as Uint8Array<ArrayBuffer>)) : b.subarray(1);
}

/** Something that answers every name (a network's sign-in page, a store that is broken) has nothing to say about any of them. */
export async function askAbsent(store: PieceStore, name: string): Promise<void> {
  if (await store.get(name)) throw new StoreError("unreachable", "it answers for names nobody ever gave it");
}
const absentList = () => backupName(99_999_999, randomBytes(6).toString("hex"));

/** A row of the Log as it is stored: [seq, ts, persona, stream, origin, kind, body, supersedes]. */
export type LogRow = [number, string, string, string, string, string, string, number | null];
export interface LogPart {
  from: number;
  to: number;
  piece: string;
  /** Bytes of it as it is stored. */
  sealed: number;
  /** Bytes of it, open. */
  size: number;
  /** Full: never sent again. The last one grows until it is. */
  full?: boolean;
  /** Entries whose words left it after it was made: its own Log didn't know yet. Whoever comes back from it goes on forgetting them. */
  forgot?: number[];
  /** The pieces it was before that. A list that names one of them, and only shows up later, takes this one instead. */
  was?: string[];
}
export interface FilePart {
  path: string;
  size: number;
  /** Its size and time where it was read: the same again, it isn't read again. */
  stamp?: string;
  /** Saved sign-ins, open: locked again where they arrive. */
  saved?: boolean;
  pieces: string[];
  /** Bytes of each as it is stored. */
  sealed: number[];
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
  /** What couldn't be read when it was made ("folder/": all of it): in `files` as it last was, or not at all. */
  skipped?: string[];
  /** What went bad in the place later, and was no longer here either: not in `files` any more. */
  lost?: string[];
}

export interface SourceFile {
  path: string;
  size: number;
  stamp?: string;
  saved?: boolean;
  /** Empty: there is no more of it. */
  read(offset: number, length: number): Promise<Uint8Array>;
  /** After the last read: was it one and the same file all the while? The next read begins anew. */
  same?(): boolean;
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
  /** Files and folders ("folder/") that couldn't even be looked at. Known once `files` has ended. */
  unread?(): string[];
  /** Of all the files, for the bar. */
  size: number;
}
/** An event by what never changes in it: its words can be forgotten. */
export const lineOf = (seq: number, ts: string, origin: string, kind: string) => createHash("sha256").update(`${seq}\n${ts}\n${origin}\n${kind}`).digest("hex").slice(0, 32);

export const backupName = (n: number, writer: string) => `m/${String(n).padStart(8, "0")}-${writer}`;
/** Only these are ours: whatever else lies there is neither counted, read nor deleted. */
const LIST = /^m\/\d{8}-[0-9a-f]{12}$/;
const PIECE = /^p\/[0-9a-f]{64}$/;
export const ours = (name: string) => LIST.test(name) || PIECE.test(name);
export const numberOf = (list: string) => Number(list.slice(2, 10));
export const writerOf = (list: string) => list.slice(11);
const DAY = 86_400_000;
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Made by a newer Ducter: nothing of it is touched. */
export class NewerError extends Error {
  constructor() {
    super("newer");
  }
}
export function openList(key: BackupKey, name: string, bytes: Uint8Array): Backup {
  const b = JSON.parse(unseal(key, name, bytes).toString("utf8")) as Backup;
  if (b.v !== 1) throw new NewerError();
  return b;
}
/** What is stored under a name, opened. Bytes that don't open are asked for once more before the place is blamed. */
async function opened<T>(store: PieceStore, name: string, open: (bytes: Uint8Array) => T): Promise<T | undefined> {
  for (let again = false; ; again = true) {
    const bytes = await store.get(name);
    try {
      if (bytes) return open(bytes);
    } catch (e) {
      if (e instanceof NewerError) throw e;
    }
    if (again) {
      if (!bytes) return undefined;
      throw new DamagedError(name);
    }
  }
}
export async function readBackup(store: PieceStore, key: BackupKey, name: string): Promise<Backup> {
  const b = await opened(store, name, (bytes) => openList(key, name, bytes));
  if (!b) throw new DamagedError(name);
  return b;
}
/** A piece as it was, or a DamagedError: missing, damaged, or another one in its place. */
export async function readPiece(store: PieceStore, key: BackupKey, name: string): Promise<Buffer> {
  const plain = await opened(store, name, (bytes) => unseal(key, name, bytes));
  if (!plain) throw new DamagedError(name);
  return plain;
}
const isGood = (store: PieceStore, key: BackupKey, name: string) =>
  readPiece(store, key, name).then(
    () => true,
    (e) => (e instanceof DamagedError ? false : Promise.reject(e)),
  );

/** Lists seen before, on this computer: a shortcut and never a proof. One counts only while the place still says the same time and size of it. */
export interface ListCache {
  get(e: Entry): Uint8Array | undefined;
  keep(e: Entry, bytes: Uint8Array): void;
  /** Whatever was kept under this name, to mend the one in the place with. */
  last(name: string): Uint8Array | undefined;
  names(): string[];
  drop(name: string): void;
}
export interface Listed {
  name: string;
  b: Backup;
}

/** What the place holds, as it says itself in this run. */
export class Shelf {
  /** Every backup that can be read, the newest first. */
  lists: Listed[] = [];
  /** Lists that don't open. */
  damaged: Entry[] = [];
  readonly pieces = new Map<string, Entry>();
  /** What was put or read in this run: good. */
  readonly fresh = new Set<string>();
  /** Pieces put in this run and not yet seen to be there. */
  private sent = new Set<string>();
  private readonly sizes = new Map<string, Set<number>>();
  /** Lists that named what was replaced meanwhile: right here, not yet there. */
  readonly healed = new Set<string>();
  /** Lists written in this run: one that arrived damaged is written again. */
  private readonly written = new Map<string, Backup>();
  constructor(
    readonly store: PieceStore,
    readonly key: BackupKey,
    readonly now: () => number = Date.now,
    private readonly cache?: ListCache,
  ) {}
  /** `known`: names that must be there even if the place's own listing is late. */
  async open(known: string[] = []): Promise<this> {
    await this.look(known);
    this.pieces.clear();
    for (const x of await this.store.list("p/")) if (PIECE.test(x.name)) this.pieces.set(x.name, x);
    return this;
  }
  async look(known: string[] = []): Promise<void> {
    const there = new Map((await this.store.list("m/")).filter((x) => LIST.test(x.name)).map((x) => [x.name, x]));
    const late = new Set<string>();
    for (const name of [...known, ...(this.cache?.names() ?? []), ...this.lists.map((x) => x.name)]) if (LIST.test(name) && !there.has(name)) late.add(name), there.set(name, { name, at: this.now() });
    this.lists = [];
    this.damaged = [];
    for (const e of [...there.values()].sort((a, b) => (a.name < b.name ? 1 : -1))) {
      let b: Backup | undefined;
      const had = late.has(e.name) ? undefined : this.cache?.get(e);
      try {
        if (had) b = openList(this.key, e.name, had);
      } catch (x) {
        if (x instanceof NewerError) throw x;
        this.cache?.drop(e.name);
      }
      if (!b)
        try {
          let raw: Uint8Array | undefined;
          b = await opened(this.store, e.name, (bytes) => ((raw = bytes), openList(this.key, e.name, bytes)));
          if (!b) {
            this.cache?.drop(e.name);
            continue;
          }
          this.fresh.add(e.name);
          if (!late.has(e.name)) this.cache?.keep(e, raw!);
        } catch (x) {
          if (!(x instanceof DamagedError)) throw x;
          if (late.has(e.name)) await askAbsent(this.store, absentList());
          b = this.written.get(e.name);
          if (!b) {
            this.damaged.push(e);
            continue;
          }
          await this.putList(e.name, b);
          continue;
        }
      this.add(e.name, b);
    }
    this.heal();
  }
  /** What was forgotten took stretches away that a list the place showed only later still names: it takes what they became. */
  private heal(): void {
    const parts = this.lists.flatMap(({ b }) => b.log.parts);
    const now = new Map<string, LogPart>(); // what the newest says it became
    for (const p of parts) for (const x of p.was ?? []) if (x !== p.piece && !now.has(x)) now.set(x, p);
    if (!now.size) return;
    for (const { name, b } of this.lists)
      for (const p of b.log.parts) {
        let as = now.get(p.piece);
        for (let i = 0; as && as.piece !== p.piece && now.get(as.piece) && i < parts.length; i++) as = now.get(as.piece);
        if (!as || as.piece === p.piece || as.from !== p.from || as.to !== p.to) continue;
        Object.assign(p, { piece: as.piece, sealed: as.sealed, forgot: as.forgot, was: as.was });
        this.healed.add(name);
      }
  }
  /** Is a list there under this name? One the listing left out is on the shelf from then on. */
  async met(name: string): Promise<boolean> {
    if (this.lists.some((x) => x.name === name) || this.damaged.some((x) => x.name === name)) return true;
    try {
      if (!(await this.store.get(name))) return false;
      this.add(name, await readBackup(this.store, this.key, name));
      this.heal();
      return true;
    } catch (e) {
      if (!(e instanceof DamagedError)) throw e;
      await askAbsent(this.store, absentList());
      this.damaged.push({ name, at: this.now() });
      return true;
    }
  }
  /** Everything sent is in the place, by its own listing or by its name: a store that says yes and keeps nothing is found out tonight. */
  async arrived(): Promise<void> {
    if (!this.sent.size) return;
    const there = new Map((await this.store.list("p/")).map((x) => [x.name, x]));
    for (const name of this.sent) {
      const e = there.get(name);
      if (e && (e.size === undefined || this.sizes.get(name)!.has(e.size))) continue;
      if (!(await isGood(this.store, this.key, name))) throw new StoreError("failed", "it didn't keep what it was given");
    }
    this.sent = new Set();
  }
  private add(name: string, b: Backup): void {
    this.lists.push({ name, b });
    this.lists.sort((x, y) => (x.name < y.name ? 1 : -1));
    for (const p of [...b.log.parts, ...[b.tables, ...b.files].flatMap((f) => f.pieces.map((piece, i) => ({ piece, sealed: f.sealed[i]! })))]) this.size(p.piece, p.sealed);
  }
  private size(name: string, n: number): void {
    const had = this.sizes.get(name);
    if (had) had.add(n);
    else this.sizes.set(name, new Set([n]));
  }
  /** There, and as long as it was when it was sent. */
  fits(name: string): boolean {
    const e = this.pieces.get(name);
    return Boolean(e && (e.size === undefined || !this.sizes.get(name) || this.sizes.get(name)!.has(e.size)));
  }
  /** A piece that is there under its name: its size when that is known to be right. */
  known(name: string, sealed: () => number): number | undefined {
    const e = this.pieces.get(name);
    if (!e) return undefined;
    const sizes = this.sizes.get(name);
    if (e.size === undefined) return sizes ? [...sizes][0] : sealed();
    // Sent by a night that was killed before its list: nothing says how long it has to be but the piece itself.
    return sizes?.has(e.size) || sealed() === e.size ? e.size : undefined;
  }
  async put(name: string, bytes: Uint8Array): Promise<void> {
    await this.store.put(name, bytes);
    this.pieces.set(name, { name, at: this.now(), size: bytes.length });
    this.size(name, bytes.length);
    this.fresh.add(name);
    this.sent.add(name);
  }
  /** These bytes as a piece there: one that is there and good, or sent now (`sent`). `bad`: known not to be good. */
  async keep(plain: Uint8Array, bad: Record<string, unknown>): Promise<{ piece: string; sealed: number; sent: boolean }> {
    const first = pieceName(this.key, plain);
    for (let nth = 0; ; nth++) {
      const piece = nameOf(this.key, first, nth);
      let bytes: Buffer | undefined;
      const sealed = () => (bytes ??= seal(this.key, piece, plain)).length;
      const size = bad[piece] ? undefined : this.known(piece, sealed);
      if (size !== undefined) return { piece, sealed: size, sent: false };
      sealed();
      try {
        await this.put(piece, bytes!);
      } catch (e) {
        if (isLocked(e) && nth + 1 < NAMES) continue; // it can't be written over: beside it then
        throw e;
      }
      delete bad[piece];
      return { piece, sealed: bytes!.length, sent: true };
    }
  }
  async putList(name: string, b: Backup): Promise<number> {
    const bytes = seal(this.key, name, Buffer.from(JSON.stringify(b)));
    await this.store.put(name, bytes);
    this.lists = this.lists.filter((x) => x.name !== name);
    this.damaged = this.damaged.filter((x) => x.name !== name);
    this.add(name, b);
    this.written.set(name, b);
    this.healed.delete(name);
    this.fresh.add(name);
    return bytes.length;
  }
  async del(name: string): Promise<void> {
    await this.store.del(name);
    this.pieces.delete(name);
    this.sent.delete(name);
    this.lists = this.lists.filter((x) => x.name !== name);
    this.damaged = this.damaged.filter((x) => x.name !== name);
    this.cache?.drop(name);
  }
  /** A list that doesn't open, from what was kept of it here: only when all it names is still there. */
  async mendList(name: string): Promise<boolean> {
    const had = this.cache?.last(name);
    try {
      const b = had && openList(this.key, name, had);
      if (!b || !piecesOf(b).every((p) => this.pieces.has(p))) return false;
      await this.putList(name, b);
      return true;
    } catch (e) {
      if (had && !(e instanceof NewerError)) this.cache?.drop(name);
      return false;
    }
  }
}
/** What a stretch was before it became `piece`: a home put back from an older copy can make it that again. */
const grewFrom = (p: LogPart, piece: string) => [...new Set([...(p.was ?? []), p.piece])].filter((x) => x !== piece);
const piecesOf = (b: Backup): string[] => [...b.log.parts.map((p) => p.piece), ...b.files.flatMap((f) => f.pieces), ...b.tables.pieces];
const logOf = (b: Backup): string[] => b.log.parts.map((p) => p.piece);
export const isPast = (b: Backup, log: Pick<BackupSource["log"], "line">) => b.log.events === 0 || log.line(b.log.events) === b.log.last;
/** The Log's small tables, as a person is told of them. */
export const TABLES = "ducter.db";

/**
 * Another night's piece of the same stretch, for one that went bad: a later night's holds all of it, an earlier one's its
 * beginning. Only of the same writer, and while its Log only grew: after a power cut the same numbers can be other entries.
 */
export function standIns(lists: Listed[], of: Backup, p: LogPart): LogPart[] {
  const his = lists.filter((x) => x.b.writer === of.writer).sort((a, b) => a.b.n - b.b.n);
  const grew = (x: Backup) => {
    const between = his.filter(({ b }) => b.n >= Math.min(x.n, of.n) && b.n <= Math.max(x.n, of.n));
    return between.every(({ b }, i) => !i || b.log.events >= between[i - 1]!.b.log.events);
  };
  const all = his.filter(({ b }) => b.n !== of.n && grew(b)).flatMap(({ b }) => b.log.parts.filter((q) => q.from === p.from && q.piece !== p.piece));
  return [...new Map(all.map((q) => [q.piece, q])).values()].sort((x, y) => Math.min(y.to, p.to) - Math.min(x.to, p.to));
}

/** What each backup lacks, as the place stands: `missing` entries of the Log, `without` files. `broken`: nothing of its Log can come back. Only what doesn't look right is read. */
export async function whole(shelf: Shelf): Promise<{ name: string; b: Backup; broken: boolean; missing: number; without: string[] }[]> {
  const asked = new Map<string, Promise<boolean>>();
  const good = async (name: string) => {
    if (shelf.fits(name)) return true;
    if (!asked.has(name)) asked.set(name, isGood(shelf.store, shelf.key, name));
    return asked.get(name)!;
  };
  const all = async (names: string[]) => {
    for (const n of names) if (!(await good(n))) return false;
    return true;
  };
  const out = [];
  for (const { name, b } of shelf.lists) {
    const without = withoutOf(b);
    for (const f of b.files) if (!(await all(f.pieces))) without.push(f.path);
    if (!(await all(b.tables.pieces))) without.push(TABLES);
    let missing = 0;
    for (const p of b.log.parts) {
      if (await good(p.piece)) continue;
      let to = p.from - 1;
      for (const q of standIns(shelf.lists, b, p))
        if (await good(q.piece)) {
          to = Math.min(q.to, p.to); // the first that is good holds the most
          break;
        }
      missing += p.to - to;
    }
    out.push({ name, b, broken: b.log.events > 0 && missing >= b.log.events, missing, without });
  }
  return out;
}
/** Files a backup says itself it doesn't have. */
export const withoutOf = (b: Backup): string[] => [...(b.lost ?? []), ...(b.skipped ?? []).filter((p) => !b.files.some((f) => isIn(f.path, p)))];
/** `p`: a file, a folder ("folder/"), or a link whose end isn't there now, so nobody knows which. */
const isIn = (path: string, p: string) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`);

export type BackupResult =
  | { ok: true; name: string; backup: Backup; sent: number; pieces: number; /** Files the one before had, and that aren't here any more. `of`: how many it had. */ away: { paths: string[]; of: number } }
  /** Another Ducter with the same key goes on there. Nothing was written. */
  | { ok: false; error: "another"; backup: Backup };

export interface Work {
  shelf: Shelf;
  source: BackupSource;
  now: number;
  /** Known to be damaged there: they don't count as sent. */
  seen: Seen;
  pieceBytes?: number;
  /** Waited for after each thing. */
  rest?: () => Promise<void>;
  /** `done` of `size` bytes looked through. */
  said?: (done: number, size: number) => void;
}

/** When a Ducter began in a place: the highest number there, and the time. Both, as the place's listing can be late. */
export interface Began {
  n: number;
  at: number;
}
/** Another Ducter's newest one, when it was made since this one began there. */
export async function anotherAt(newestFirst: string[], open: (name: string) => Backup | undefined | Promise<Backup | undefined>, me: { writer: string; began?: Began; now: number }, line: BackupSource["log"]["line"]): Promise<Backup | undefined> {
  // A clock that was ahead when it began says nothing about when that was.
  const began = me.began && me.began.at <= me.now ? me.began.at : -Infinity;
  for (const name of newestFirst) {
    if (writerOf(name) === me.writer || numberOf(name) <= (me.began?.n ?? 0)) return undefined;
    const b = await open(name);
    if (b) return isPast(b, { line }) || Date.parse(b.at) <= began ? undefined : b;
  }
  return undefined;
}

/**
 * One backup. Killed anywhere, the next one finds the pieces already there. It goes on from the newest one that is
 * this Log's own past: after a power cut or an older copy of this folder that isn't the newest there, and the newer
 * ones stay. Only one of another writer since it `began` there means that two are at it (anotherAt). `last`: the last name written here, should the place's listing be late. `same`: the one whose
 * stretches this Log is known to agree with; going on from any other, each is made from the Log again and only its
 * name compared, as what was forgotten in one of them needn't be in the other.
 */
export async function writeBackup(o: Work & { writer: string; began?: Began; last?: string; same?: string }): Promise<BackupResult> {
  const { shelf, source, seen } = o;
  const { key } = shelf;
  const most = o.pieceBytes ?? PIECE_BYTES;
  const other = await anotherAt(shelf.lists.map((x) => x.name), (name) => shelf.lists.find((x) => x.name === name)!.b, o, source.log.line);
  if (other) return { ok: false, error: "another", backup: other };
  const { b: before, name: from } = shelf.lists.find((x) => isPast(x.b, source.log)) ?? {};

  const good = (name: string) => shelf.fits(name) && !seen.bad[name];
  let sent = 0;
  let pieces = 0;
  let done = 0;
  const all = source.log.size + source.size;
  const did = (bytes: number) => o.said?.(Math.min((done += bytes), all), all);
  const keep = async (plain: Uint8Array): Promise<{ piece: string; sealed: number }> => {
    const { piece, sealed, sent: now } = await shelf.keep(plain, seen.bad);
    if (now) (sent += sealed), pieces++;
    did(0);
    await o.rest?.();
    return { piece, sealed };
  };
  const file = async (f: SourceFile): Promise<FilePart> => {
    for (let again = false; ; again = true) {
      const out: FilePart = { path: f.path, size: 0, ...(f.stamp ? { stamp: f.stamp } : {}), ...(f.saved ? { saved: true } : {}), pieces: [], sealed: [] };
      let same = false;
      try {
        for (let b: Uint8Array | undefined; !b || b.length === most; ) {
          b = await f.read(out.size, most);
          if (b.length < most) same = f.same?.() ?? true;
          if (!b.length) break;
          const { piece, sealed } = await keep(b);
          out.pieces.push(piece);
          out.sealed.push(sealed);
          out.size += b.length;
        }
      } finally {
        if (!same) f.same?.();
      }
      if (same) return out;
      if (again) throw new MixedError(out);
    }
  };

  const { seq: head, tables } = source.log.head();
  const changed = source.log.changed;
  const parts: LogPart[] = [];
  const logShare = source.log.size / Math.max(1, head);
  /** One piece from `from`: up to `to` when its ends are already set, else until it is full. */
  const cut = async (from: number, to?: number): Promise<LogPart> => {
    const { lines, size, last } = linesOf(source.log.rows, from, to ?? head, to === undefined ? most : Infinity);
    return { from, to: last, ...(await keep(Buffer.from(lines.join("\n")))), size, ...(to !== undefined || size >= most ? { full: true } : {}) };
  };
  for (const p of before?.log.parts ?? []) {
    if (!p.full) break;
    // Ends stay where they were, so one changed row costs one piece.
    const forgot = changed.some((s) => s >= p.from && s <= p.to);
    const now = from === o.same && good(p.piece) && !forgot ? p : await cut(p.from, p.to);
    parts.push(forgot && from === o.same && now.piece !== p.piece ? { ...now, was: grewFrom(p, now.piece) } : now);
    did((p.to - p.from + 1) * logShare);
  }
  for (let from = (parts.at(-1)?.to ?? 0) + 1; from <= head; from = parts.at(-1)!.to + 1) {
    parts.push(await cut(from));
    did((parts.at(-1)!.to - from + 1) * logShare);
  }

  const known = new Map(before?.files.map((f) => [f.path, f]));
  const files = new Map<string, FilePart>();
  const skipped: string[] = [];
  /** As it last was, if that is still there. */
  const asItWas = (was: FilePart | undefined) => was && was.pieces.every(good) && !files.has(was.path) && files.set(was.path, was);
  for (const f of source.files()) {
    const was = known.get(f.path);
    try {
      files.set(f.path, was && f.stamp && was.stamp === f.stamp && was.pieces.every(good) ? was : await file(f));
    } catch (e) {
      if (e instanceof UnreadError) skipped.push(f.path), asItWas(was);
      else if (e instanceof MixedError) skipped.push(f.path), asItWas(was) || files.set(f.path, e.as); // better than nothing, and it is said
      else if (!(e instanceof GoneError)) throw e; // taken away while it was read: as if it had been a moment before
    }
    did(f.size);
  }
  for (const p of source.unread?.() ?? []) {
    skipped.push(p);
    for (const was of known.values()) if (isIn(was.path, p)) asItWas(was);
  }

  const small = await file(tables); // a copy of our own: nobody writes it
  const bytes = [...files.values(), small, ...parts].reduce((n, x) => n + x.size, 0);
  // Never over another one, whatever the listing left out; and what it names is needed too.
  let n = Math.max(0, ...[...shelf.lists, ...shelf.damaged].map((x) => numberOf(x.name)), o.last && LIST.test(o.last) ? numberOf(o.last) : 0) + 1;
  while (await shelf.met(backupName(n, o.writer))) n++;
  await shelf.arrived();
  const backup: Backup = { v: 1, n, at: new Date(o.now).toISOString(), writer: o.writer, about: source.about, bytes, tables: small, log: { events: head, ...(source.log.file ? { file: source.log.file } : {}), last: source.log.line(head) ?? "", parts }, files: [...files.values()], ...(skipped.length ? { skipped: skipped.slice(0, 1000) } : {}) };
  const name = backupName(n, o.writer);
  sent += await shelf.putList(name, backup);
  // Good only once the place gives it back by its name.
  if (!(await opened(shelf.store, name, (bytes) => openList(key, name, bytes)).catch((e) => (e instanceof DamagedError ? undefined : Promise.reject(e))))) throw new StoreError("failed", "it didn't keep the backup's own list");
  const away = [...known.keys()].filter((p) => !files.has(p) && !skipped.some((x) => isIn(p, x)));
  return { ok: true, name, backup, sent, pieces, away: { paths: away, of: known.size } };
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

/** The kind of an entry that couldn't be brought back: it holds its number, and nothing reads it. */
export const MISSING = "missing";
const hasHole = (rows: BackupSource["log"]["rows"], from: number, to: number): boolean => {
  for (let at = from; at <= to; at += 200) if (rows(at, Math.min(200, to - at + 1)).some((r) => r[5] === MISSING)) return true;
  return false;
};

// ---------- reading back ----------

/** Every piece is read again within this many days, oldest reading first (backups that run once a day: 30 with room to spare). */
export const READ_DAYS = 25;
/** Seen damaged on this many different days, it stays so. */
export const BAD_DAYS = 3;
/** A request costs something too, however small the piece. */
const ASK = 50_000;
/** What was read back, on this computer. Lost, it begins again. */
export interface Seen {
  /** The last time anything was. */
  at?: number;
  read: Record<string, number>;
  /** Damaged in the place and not to be mended from here so far: the days it was seen so. */
  bad: Record<string, string[]>;
  /** What this Ducter knows to be there, and since when nothing of it has gone from sight but by its own hand (`sureOf`). */
  sure?: { since: number; /** The last look. */ at?: number; nights: number; day: string; lists: string[]; gone: string[] };
  /** When each of those lists was made. */
  made?: Record<string, string>;
  /** Lists that went from sight and not by this Ducter's hand: the days it was seen so. `told`: since when they are said to be gone. */
  away?: Record<string, { at: string; days: string[]; told?: number }>;
}
/** A place that shows less than it holds (a drive still fetching, a listing that is late) looks like one that lost it. */
export const HIDDEN = { days: 30, nights: 7, step: 5 };
/** Nothing went from sight for so long, seen on so many nights: what the place doesn't show isn't there. */
export const isSure = (s: Seen, now: number) => Boolean(s.sure && s.sure.nights >= HIDDEN.nights && now - s.sure.since >= HIDDEN.days * DAY);
/** A place this Ducter made itself, empty: nothing can be hidden in it. */
export const madeHere = (): Seen => ({ ...newSeen(), sure: { since: 0, nights: HIDDEN.nights, day: "", lists: [], gone: [] } });
/** Tonight's look at the place: what is out of sight for the first time begins the count anew. */
function look(seen: Seen, shelf: Shelf, now: number): void {
  const there = new Set([...shelf.lists, ...shelf.damaged].map((x) => x.name));
  const named = new Set(shelf.lists.flatMap(({ b }) => piecesOf(b)));
  const gone = [...(seen.sure?.lists ?? []), ...(seen.sure?.gone ?? []).filter((x) => LIST.test(x))].filter((x) => !there.has(x)).concat([...named].filter((p) => !shelf.pieces.has(p) && !shelf.fresh.has(p)));
  const was = seen.sure;
  const away = { ...seen.away };
  for (const x of was?.lists ?? []) if (!there.has(x) && seen.made?.[x]) away[x] ??= { at: seen.made[x], days: [] };
  for (const x of Object.keys(away)) if (there.has(x)) delete away[x];
    else if (!away[x]!.days.includes(dayOf(now))) away[x] = { ...away[x]!, days: [...away[x]!.days, dayOf(now)].slice(-BAD_DAYS) };
  seen.away = away;
  seen.made = Object.fromEntries([...shelf.lists.map((x) => [x.name, x.b.at]), ...shelf.damaged.map((x) => [x.name, seen.made?.[x.name] ?? new Date(x.at).toISOString()])]);
  const calm = was && gone.every((x) => was.gone.includes(x));
  // Counted from look to look and never more than some days at once: a clock that jumps isn't time that went by.
  const went = was?.at === undefined ? undefined : was.at - was.since + Math.min(Math.max(0, now - was.at), HIDDEN.step * DAY);
  const day = dayOf(now);
  seen.sure = { since: !calm ? now : went === undefined ? Math.min(was.since, now) : now - went, at: now, nights: calm ? was.nights + Number(was.day !== day) : 0, day, lists: [...there], gone: [...new Set(gone)] };
}
export const newSeen = (): Seen => ({ read: {}, bad: {} });

/**
 * Some of what the lists name is read back, what came longest ago first and the Log's stretches before files; whatever
 * doesn't look right or was bad before, always. A bad one is made again from here when the same bytes are still here.
 */
export async function check(o: Work & { save?: () => void }): Promise<{ read: number; mended: number }> {
  const { shelf, source, seen, now } = o;
  const most = o.pieceBytes ?? PIECE_BYTES;
  const bad = (name: string) => void (seen.bad[name] = [...new Set([...(seen.bad[name] ?? []), dayOf(now)])]);
  let mended = 0;
  for (const e of [...shelf.damaged]) (await shelf.mendList(e.name)) ? (delete seen.bad[e.name], mended++) : bad(e.name);

  interface Item {
    name: string;
    cost: number;
    log?: boolean;
    parts: LogPart[];
    files: { path: string; i: number }[];
  }
  const items = new Map<string, Item>();
  const item = (name: string, sealed: number) => items.get(name) ?? items.set(name, { name, cost: sealed + ASK, parts: [], files: [] }).get(name)!;
  for (const { name, b } of shelf.lists) {
    item(name, 0).log = true;
    for (const p of b.log.parts) {
      const it = item(p.piece, p.sealed);
      it.log = true;
      if (!it.parts.some((x) => x.from === p.from && x.to === p.to)) it.parts.push(p);
    }
    for (const f of [b.tables, ...b.files]) f.pieces.forEach((p, i) => ((it) => it.files.some((x) => x.path === f.path && x.i === i) || it.files.push({ path: f.path, i }))(item(p, f.sealed[i]!)));
  }
  for (const name of Object.keys(seen.read)) if (!items.has(name)) delete seen.read[name];
  // One that no list names now may be needed again: then it is sent, not trusted.
  for (const name of Object.keys(seen.bad)) if (!items.has(name) && !shelf.pieces.has(name) && !shelf.damaged.some((x) => x.name === name)) delete seen.bad[name];
  for (const name of shelf.fresh) if (items.has(name)) (seen.read[name] = now), delete seen.bad[name];

  let sources: Map<string, SourceFile> | undefined;
  const remake = async (it: Item): Promise<Uint8Array | undefined> => {
    const same = (b: Uint8Array) => ((first) => Array.from({ length: NAMES }, (_, i) => nameOf(shelf.key, first, i)).includes(it.name))(pieceName(shelf.key, b)) ? b : undefined;
    for (const p of it.parts)
      try {
        const got = same(Buffer.from(linesOf(source.log.rows, p.from, p.to, Infinity).lines.join("\n")));
        if (got) return got;
      } catch {} // this Log doesn't go that far
    for (const { path, i } of it.files)
      try {
        const f = (sources ??= new Map([...source.files()].map((x) => [x.path, x]))).get(path);
        const got = f && same(await f.read(i * most, most).finally(() => f.same?.()));
        if (got) return got;
      } catch (e) {
        if (!(e instanceof UnreadError || e instanceof GoneError)) throw e;
      }
    return undefined;
  };

  /**
   * A stretch whose own bytes nobody has any more, in a backup of this Log's past: the same entries as they are now,
   * without what was forgotten since. So also when forgetting took it, and the place hadn't shown that it was still needed.
   */
  const rewrite = async (name: string): Promise<boolean> => {
    const of = shelf.lists.filter(({ b }) => b.log.parts.some((p) => p.piece === name));
    if (!of.every(({ b }) => isPast(b, source.log))) return false;
    // This Log came back without that stretch: what is in the place may yet be read again, and mustn't become a hole too.
    if (of.some(({ b }) => b.log.parts.some((p) => p.piece === name && hasHole(source.log.rows, p.from, p.to)))) return false;
    for (const { name: list, b } of of) {
      for (const p of b.log.parts) {
        if (p.piece !== name) continue;
        const now = Buffer.from(linesOf(source.log.rows, p.from, p.to, Infinity).lines.join("\n"));
        const { piece, sealed } = await shelf.keep(now, seen.bad);
        Object.assign(p, { piece, sealed, was: grewFrom(p, piece) });
      }
      await shelf.putList(list, b);
    }
    return true;
  };

  const last = (it: Item) => ((t) => (t > now ? 0 : t))(seen.read[it.name] ?? 0);
  const must = (it: Item) => Boolean(seen.bad[it.name] || (it.name.startsWith("p/") && !shelf.fits(it.name)));
  const due = [...items.values()].filter((it) => !shelf.fresh.has(it.name) || must(it)).sort((a, b) => Number(must(b)) - Number(must(a)) || last(a) - last(b) || Number(Boolean(b.log)) - Number(Boolean(a.log)));
  const days = seen.at === undefined || seen.at > now ? 1 : (now - seen.at) / DAY;
  let left = [...items.values()].reduce((n, x) => n + x.cost, 0) * Math.min(1, days / READ_DAYS);
  let read = 0;
  for (const it of due) {
    if (!must(it) && (left -= it.cost) < -it.cost) break; // the one that goes over is still read
    read++;
    const list = shelf.lists.find((x) => x.name === it.name);
    if (list) {
      const ok = await readBackup(shelf.store, shelf.key, it.name).then(() => true, (e) => (e instanceof DamagedError ? false : Promise.reject(e)));
      if (!ok) await shelf.putList(it.name, list.b), mended++;
    } else if (!(await isGood(shelf.store, shelf.key, it.name))) {
      const plain = await remake(it);
      if (!plain && it.parts.length && (await rewrite(it.name))) {
        mended++;
        delete seen.bad[it.name];
        await o.rest?.();
        continue;
      }
      if (!plain) {
        bad(it.name);
        await o.rest?.();
        continue;
      }
      try {
        await shelf.put(it.name, seal(shelf.key, it.name, plain));
      } catch (e) {
        if (!isLocked(e)) throw e;
        bad(it.name); // the bucket's lock keeps it as it is; tonight's backup names good bytes beside it
        await o.rest?.();
        continue;
      }
      mended++;
    }
    shelf.fresh.add(it.name);
    seen.read[it.name] = now;
    delete seen.bad[it.name];
    if (read % 64 === 0) o.save?.();
    await o.rest?.();
  }
  seen.at = now;
  o.save?.();
  return { read, mended };
}

// ---------- what leaves ----------

/** An error that means "not yet": a bucket's own lock. */
type Later = (e: unknown) => boolean;
const writeHealed = async (shelf: Shelf) => {
  for (const { name, b } of [...shelf.lists]) if (shelf.healed.has(name)) await shelf.putList(name, b);
};
const gone = async (shelf: Shelf, name: string, later?: Later) => {
  try {
    await shelf.del(name);
    return true;
  } catch (e) {
    if (later?.(e)) return false;
    throw e;
  }
};

/**
 * What the person had forgotten leaves the older backups too: every stretch with such a row is written again without
 * it, each list that named it as well, and the old pieces go at once, also those no list names. Killed anywhere, it is
 * done again from the start. False: something still holds it, because it can't be read or deleted just now, or a list the
 * place doesn't show yet may name it; ask again.
 */
export async function forgetRows(o: Work & { seqs: number[]; later?: Later }): Promise<boolean> {
  const { shelf, source } = o;
  const bodies = new Map<number, LogRow>();
  for (const s of o.seqs) for (const r of source.log.rows(s, 1)) if (r[0] === s) bodies.set(s, r);
  if (!bodies.size) return true;
  for (const e of [...shelf.damaged]) await shelf.mendList(e.name);
  await writeHealed(shelf);
  let all = !shelf.damaged.length;
  const same = (is: LogRow, was: LogRow | undefined) => was?.[0] === is[0] && was[1] === is[1] && was[5] === is[5];
  const linesIn = (b: Uint8Array) => Buffer.from(b).toString("utf8").split("\n").map((l) => JSON.parse(l) as LogRow);
  const anew = new Map<string, { piece: string; sealed: number; forgot: number[] } | undefined>();
  for (const { name, b } of [...shelf.lists]) {
    let touched = false;
    for (const p of b.log.parts) {
      const mine = [...bodies.keys()].filter((s) => s >= p.from && s <= p.to);
      if (!mine.length) continue;
      const as = `${p.from}-${p.to}-${p.piece}`;
      if (!anew.has(as)) {
        let rows: LogRow[] | undefined;
        try {
          // From the piece itself, not from this Log: an older backup can be of a way this Ducter didn't go on.
          rows = linesIn(await readPiece(shelf.store, shelf.key, p.piece));
        } catch (e) {
          if (!(e instanceof DamagedError)) throw e;
          if (hasHole(source.log.rows, p.from, p.to)) {
            // It is unreadable, and this Log never had it: it holds nothing forgotten when it was already made without that.
            if (mine.every((s) => p.forgot?.includes(s))) continue;
          } else if (isPast(b, source.log)) rows = linesOf(source.log.rows, p.from, p.to, Infinity).lines.map((l) => JSON.parse(l) as LogRow);
        }
        const out = rows ? mine.filter((s) => same(bodies.get(s)!, rows[s - p.from])) : [];
        for (const s of out) rows![s - p.from] = bodies.get(s)!;
        if (rows) {
          const plain = Buffer.from(rows.map((r) => JSON.stringify(r)).join("\n"));
          const { piece, sealed } = await shelf.keep(plain, {});
          anew.set(as, { piece, sealed, forgot: out });
        } else anew.set(as, undefined);
        await o.rest?.();
      }
      const now = anew.get(as);
      if (!now) all = false; // it goes with its list, once that is sure (clear)
      else if (now.piece !== p.piece) Object.assign(p, now, { forgot: [...new Set([...(p.forgot ?? []), ...now.forgot])], was: grewFrom(p, now.piece) }), (touched = true);
    }
    if (touched) await shelf.putList(name, b), await o.rest?.();
  }
  if (shelf.damaged.length) return false; // what it names isn't known
  const used = new Set(shelf.lists.flatMap(({ b }) => piecesOf(b)));
  const old = new Set([...[...anew.keys()].map((as) => as.split("-")[2]!), ...shelf.lists.flatMap(({ b }) => b.log.parts.flatMap((p) => p.was ?? []))]);
  // The old ones by their names too: the place's listing can be late.
  for (const name of new Set([...shelf.pieces.keys(), ...old])) {
    if (used.has(name)) continue;
    // What a night that was cut off left can hold it too.
    let has = old.has(name);
    if (!has)
      try {
        has = linesIn(await readPiece(shelf.store, shelf.key, name)).some((r) => Array.isArray(r) && bodies.has(r[0]) && same(bodies.get(r[0])!, r) && r[6] !== bodies.get(r[0])![6]);
      } catch (e) {
        if (!(e instanceof DamagedError || e instanceof SyntaxError)) throw e;
      }
    if (has && ((!old.has(name) && !isSure(o.seen, o.now)) || !(await gone(shelf, name, o.later)))) all = false;
    await o.rest?.();
  }
  return all;
}

/** The Log's stretches in order. `rows` absent: that one can't be read, nor any other night's piece of it. `bad`: pieces that were found damaged on the way. */
export async function* logRows(store: PieceStore, key: BackupKey, b: Backup, lists: Listed[] = [], bad: string[] = []): AsyncGenerator<{ from: number; to: number; size: number; rows?: LogRow[] }> {
  const rowsOf = async (p: LogPart): Promise<LogRow[] | undefined> => {
    try {
      const rows = (await readPiece(store, key, p.piece)).toString("utf8").split("\n").map((l) => JSON.parse(l) as LogRow);
      // The Log has no holes: neither may what comes back.
      if (rows.length === p.to - p.from + 1 && rows.every((r, i) => r[0] === p.from + i)) return rows;
    } catch (e) {
      if (!(e instanceof DamagedError || e instanceof SyntaxError)) throw e;
    }
    bad.push(p.piece);
    return undefined;
  };
  const isLast = (r: LogRow) => r[0] !== b.log.events || lineOf(r[0], r[1], r[4], r[5]) === b.log.last;
  let next = 1;
  for (const p of b.log.parts) {
    if (p.from !== next || p.to < p.from) throw new DamagedError("a hole");
    next = p.to + 1;
    let rows = await rowsOf(p);
    for (const q of rows ? [] : standIns(lists, b, p)) {
      const some = (await rowsOf(q))?.slice(0, p.to - p.from + 1);
      if (some?.length && isLast(some.at(-1)!)) {
        rows = some;
        break;
      }
    }
    const to = rows ? rows.at(-1)![0] : p.from - 1;
    if (rows) yield { from: p.from, to, size: to === p.to ? p.size : 0, rows };
    if (to < p.to) yield { from: to + 1, to: p.to, size: p.size };
  }
  if (next !== b.log.events + 1) throw new DamagedError("too short");
}

/**
 * Which backups stay: the newest of each of the last days, weeks and months that have one. Those dated after `now` are
 * thinned the same way by themselves: whether the clock was ahead then or is behind now, nobody can tell from here, so
 * neither takes the other's days.
 */
export function kept(at: { name: string; at: number }[], many = { days: 7, weeks: 4, months: 6 }, now = Infinity): Set<string> {
  const out = new Set<string>();
  const newest = at.filter((x) => x.at <= now).sort((a, b) => b.at - a.at);
  const ahead = at.filter((x) => x.at > now);
  if (ahead.length) for (const x of kept(ahead, many)) out.add(x);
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

/** The newest backup of a way this Ducter didn't go on (it was started from an older one, or lost its last hours) stays this long. */
export const GIVEN_UP = 28 * DAY;
/** An unnamed piece younger than this stays: a backup being written, or one that was killed, may count on it. Older ones only when the place is known to show all it has (isSure). */
export const SPARE = 7 * DAY;

/**
 * Old backups, then the pieces no backup left names, all by what the place itself says now. A list that doesn't open
 * stops it until it was seen so on several days; then it goes, and with it nothing that could have come back. A piece
 * that is bad for good takes its file out of the lists that name it, or the backup when it can't come back without.
 * What only isn't there is another matter: it may be on its way still, so nothing goes for it, nor any piece whose list
 * could be, until nothing has gone from sight for a month (isSure). `out` and `lost`: said meanwhile.
 */
export async function clear(o: Work & { later?: Later; save?: () => void; many?: Parameters<typeof kept>[1] }): Promise<{ backups: number; pieces: number; gone: string[]; out: string[]; lost: string[]; again: { files: string[]; backups: string[] } }> {
  const { shelf, seen, now } = o;
  await shelf.look(seen.sure?.lists); // another may have written since, and this night's own is read from the place too
  await writeHealed(shelf);
  look(seen, shelf, now);
  const sure = isSure(seen, now);
  const said = (name: string) => (seen.bad[name]?.length ?? 0) >= BAD_DAYS;
  const forGood = (name: string) => said(name) && (sure || !seen.sure!.gone.includes(name));
  /** Taken away by us: written down first, so that a kill in between doesn't make it look lost. */
  const drop = async (names: string[]) => {
    seen.sure!.lists = seen.sure!.lists.filter((x) => !names.includes(x));
    if (names.length) o.save?.();
    let n = 0;
    for (const name of names) (await gone(shelf, name, o.later)) ? n++ : seen.sure!.lists.push(name), await o.rest?.();
    return n;
  };
  // Gone from sight, and not by us: waited for as long as a damaged one is, then said.
  const away = Object.values(seen.away ?? {});
  const vanished = away.filter((x) => x.days.length >= BAD_DAYS && now - (x.told ??= now) < 29 * DAY);
  // Bad, and not on enough days yet to say so for good.
  const looks = (name: string) => Boolean(seen.bad[name] && !said(name));
  const again = {
    files: [...new Set(shelf.lists.flatMap(({ b }) => b.files.filter((f) => f.pieces.some(looks)).map((f) => f.path)))],
    backups: [...away.filter((x) => x.days.length < BAD_DAYS).map((x) => x.at), ...shelf.damaged.filter((e) => looks(e.name)).map((e) => new Date(e.at).toISOString()), ...shelf.lists.filter(({ b }) => logOf(b).some(looks) && !logOf(b).some(said)).map(({ b }) => b.at)].sort(),
  };
  const lost = vanished.map((x) => x.at);
  for (const e of [...shelf.damaged]) if (forGood(e.name) && (await drop([e.name]))) lost.push(new Date(e.at).toISOString());
  if (shelf.damaged.length) return o.save?.(), { backups: 0, pieces: 0, gone: lost, out: [], lost: [], again };

  const top = shelf.lists[0]?.name;
  const out: string[] = [];
  const files = new Set<string>();
  for (const { name, b } of [...shelf.lists]) {
    if (name === top) continue; // tonight's
    const log = logOf(b);
    if (log.length && log.every(forGood)) {
      if (await drop([name])) lost.push(b.at);
      continue;
    }
    if (log.some(said)) out.push(b.at); // it stays, and comes back without that stretch
    const tables = b.tables.pieces.some(forGood);
    if (b.tables.pieces.some(said)) files.add(TABLES);
    for (const f of b.files) if (f.pieces.some(said)) files.add(f.path);
    const without = b.files.filter((f) => f.pieces.some(forGood));
    if (!without.length && !tables) continue;
    if (tables) (b.bytes -= b.tables.size), (b.tables = { ...b.tables, size: 0, pieces: [], sealed: [] });
    b.files = b.files.filter((f) => !without.includes(f));
    b.lost = [...(b.lost ?? []), ...without.map((f) => f.path), ...(tables ? [TABLES] : [])];
    b.bytes -= without.reduce((n, f) => n + f.size, 0);
    await shelf.putList(name, b);
    await o.rest?.();
  }

  // One that doesn't look whole now holds no better one's place, and is not taken for good yet either.
  const broken = new Set(shelf.lists.filter(({ b }) => logOf(b).some(looks)).map((x) => x.name));
  const stay = kept(shelf.lists.filter((x) => !broken.has(x.name)).map((x) => ({ name: x.name, at: Date.parse(x.b.at) })), o.many, now);
  for (const x of broken) stay.add(x);
  if (top) stay.add(top); // whatever the clock said
  const past = shelf.lists.filter(({ b }) => isPast(b, o.source.log));
  const writers = new Set<string>();
  for (const x of shelf.lists) {
    if (past.includes(x) || writers.has(writerOf(x.name))) continue;
    writers.add(writerOf(x.name));
    const since = Math.min(...past.filter((y) => y.name > x.name).map((y) => Date.parse(y.b.at)));
    if (now - since < GIVEN_UP || since === Infinity) stay.add(x.name);
  }
  // The backups first: a kill in between leaves spare pieces, never a backup without its own.
  const backups = await drop(shelf.lists.map((x) => x.name).filter((x) => !stay.has(x)));
  let n = 0;
  const used = new Set(shelf.lists.flatMap(({ b }) => piecesOf(b)));
  // What forgetting replaced goes in any case: a list that still names it takes what it became (heal).
  const old = new Set(shelf.lists.flatMap(({ b }) => b.log.parts.flatMap((p) => p.was ?? [])));
  for (const x of [...shelf.pieces.values()]) if (!used.has(x.name) && (old.has(x.name) || (sure && (x.at < now - SPARE || seen.bad[x.name]))) && (await gone(shelf, x.name, o.later))) n++, await o.rest?.();
  o.save?.();
  return { backups, pieces: n, gone: lost, out, lost: [...files], again };
}
