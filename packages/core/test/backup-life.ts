// D1212: a long made-up life, at random and from a seed, over the real backup engine: many weeks of nights with words
// said and forgotten, files that come and go, new passphrases, places changed, moves there and back, older backups
// brought back, a second Ducter near the place, and what goes wrong in between. The place is a store in memory that
// can be killed at any request, fail, list late, and lose, cut, change or swap what it holds. Beside it runs a plain
// model of what was true each night. After every step, what must always hold is checked:
//   1. Every backup offered comes back whole and equal to that night, but for what was forgotten since.
//   2. What can't come back is known within SAID_DAYS of nights, and then mended, gone or said.
//   3. Nothing that isn't ours is touched, and no good backup is deleted unless the keeping rule says so.
//   4. Forgotten words are gone from the place the next good night; with something damaged there within a week, or it is said.
//   5. Every job ends in an outcome, only what really is in the way stops a night, and "another Ducter" is one.
//   6. The passphrase the person last wrote down opens the place, at every moment.
// A life is a list of steps that can each be left out, so a failure is cut down to the few that make it (`shortest`).
import { Database } from "bun:sqlite";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { bringBack, lookBack } from "../src/backup-back.ts";
import { confirmLock, type EngineOpts, flawsOf, newLock, readConfig, readMaster, readStatus, runBackup, setUpBackup, stopBackups, type Where } from "../src/backup-home.ts";
import { type Backup, type BackupKey, type Entry, isKeyFile, isKeyOf, keyFrom, openList, openMaster, type PieceStore, readKeyFile, seal, unseal } from "../src/backup-pieces.ts";
import { StoreError } from "../src/backup-store.ts";
import { openLog } from "../src/log.ts";
import { arrive, incomingOf, incomingStand, settleMove } from "../src/move-state.ts";

const DAY = 86_400_000;
/** What docs/backup.md says: everything there is read again within a month. */
export const SAID_DAYS = 30;
const LINK = "media/a.ln";
const PIECE = 1500;
const LIST = /^m\/\d{8}-[0-9a-f]{12}$/;
const OURS = /^(m\/\d{8}-[0-9a-f]{12}|p\/[0-9a-f]{64})$/;
/** Folders of files in a made-up home: `big` is a link to a larger disk, and in `apps` are names a move used to drop. */
const MINE = /^(media|big|apps)\//;
const slot = (r: number) => ((n) => (n < 7 ? `media/f${n}` : n < 9 ? `apps/d/f${n}.${n < 8 ? "log" : "lock"}` : `big/f${n}`))(Math.floor(r * 12));
const WHYS = ["unreachable", "not_there", "key_refused", "no_bucket", "full", "clock", "not_allowed", "another", "newer", "damaged", "no_space", "failed"];

// ---------- steps ----------

/** What goes wrong while a job runs, at its `at`th request. `kill`: before it was done, `cut`: after. `short`: half of it is there. */
export type Fault = { kind: "kill" | "cut" | "fail" | "short"; at: number } | { kind: "late" | "full" };
export type Step =
  | { do: "say"; n: number }
  /** `same`: other bytes, with the size and time of the ones before. */
  | { do: "file"; r: number; size: number; same?: boolean }
  /** A link inside a folder: it can't go along, and that has to be said. */
  | { do: "link" }
  | { do: "unfile" | "unread" | "forget"; r: number }
  | { do: "night"; hours: number; look?: number; fault?: Fault }
  | { do: "off"; days: number }
  /** What the place does to itself between two nights. */
  | { do: "hurt"; what: "cut" | "flip" | "lose" | "swap"; of: "p" | "m" | "key"; r: number }
  | { do: "cache"; how: "gone" | "bad" }
  /** The last entries are lost with the power; or the whole folder is as it was some days ago. */
  | { do: "powercut"; n: number }
  | { do: "keep" | "rollback" }
  /** `keeps`: it is shown, and the person never says that they wrote it down. */
  | { do: "relock"; keeps?: boolean; fault?: Fault }
  /** `fresh`: with a new key, which is taken only once its passphrase is written down (`keeps`: it never is). */
  | { do: "place"; r: number; fresh?: boolean; keeps?: boolean; fault?: Fault }
  | { do: "move"; stale: boolean }
  /** The computer is gone, and one of its backups is brought to a new one. */
  /** `hides`: for so many days the place shows only its newest backups, as a drive that is still fetching. */
  | { do: "restore"; r: number; hides?: number; fault?: Fault }
  /** The computer that was given up wakes and makes a night of its own; `picks`: is stopped, and chooses the same folder again. */
  | { do: "ghost"; picks: boolean }
  /** Somebody else's Ducter comes to the place, or makes a night there. */
  | { do: "neighbour" };

/** The same numbers for the same seed, on every computer. */
const COPY = { recursive: true, preserveTimestamps: true, dereference: true, filter: (x: string) => !x.endsWith(".ln") };
export function dice(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function lifeOf(seed: number, nights = 60): Step[] {
  const d = dice(seed);
  const n = (max: number) => Math.floor(d() * max);
  // Some lives are calm and some are not, so rare things are also seen alone.
  const rough = [0, 0.05, 0.15, 0.35][n(4)]!;
  const odd = [0.02, 0.06, 0.12][n(3)]!;
  // In some, one computer and one place see it through: what takes weeks to come out needs them.
  const stays = d() < 0.35;
  const big = stays ? 0 : odd;
  const fault = (): { fault?: Fault } => {
    if (d() >= rough) return {};
    const kind = (["kill", "cut", "cut", "fail", "short", "late", "late", "full"] as const)[n(8)]!;
    return { fault: kind === "late" || kind === "full" ? { kind } : { kind, at: 1 + Math.floor(d() ** 2 * 60) } };
  };
  const out: Step[] = [{ do: "say", n: 5 + n(30) }];
  for (let i = 0; i < nights; i++) {
    if (d() < 0.8) out.push({ do: "say", n: 1 + n(d() < 0.1 ? 60 : 8) });
    if (d() < 0.4) out.push({ do: "file", r: d(), size: [0, 300, 1500, 1501, 4000, 7000][n(6)]! + n(3), ...(d() < 0.1 ? { same: true } : {}) });
    if (d() < odd / 4) out.push({ do: "link" });
    if (d() < 0.15) out.push({ do: "unfile", r: d() });
    if (d() < odd) out.push({ do: "unread", r: d() });
    if (d() < odd) out.push({ do: "forget", r: d() });
    if (d() < rough / 2) out.push({ do: "hurt", what: (["cut", "flip", "lose", "swap"] as const)[n(4)]!, of: (["p", "p", "p", "m", "m", "key"] as const)[n(6)]!, r: d() });
    if (d() < rough / 4) out.push({ do: "cache", how: !stays && d() < 0.5 ? "gone" : "bad" });
    if (d() < odd / 3) out.push({ do: "powercut", n: 1 + n(12) });
    if (d() < odd / 2) out.push({ do: "keep" });
    if (d() < big / 4) out.push({ do: "rollback" });
    if (d() < odd / 2) out.push({ do: "relock", ...(d() < 0.3 ? { keeps: true } : {}), ...fault() });
    if (d() < big / 3) out.push({ do: "place", r: d(), ...(d() < 0.3 ? { fresh: true, ...(d() < 0.3 ? { keeps: true } : {}) } : {}), ...fault() });
    if (d() < big / 3) out.push({ do: "move", stale: d() < 0.5 });
    if (d() < big / 3) out.push({ do: "restore", r: d(), ...(d() < 0.5 ? { hides: 1 + n(25) } : {}), ...fault() });
    if (d() < odd / 3) out.push({ do: "ghost", picks: d() < 0.5 });
    if (d() < odd / 4) out.push({ do: "neighbour" });
    if (d() < 0.05) out.push({ do: "off", days: 1 + n(d() < 0.2 ? 45 : 6) });
    out.push({ do: "night", hours: 20 + n(8), ...(d() < 0.1 ? { look: d() } : {}), ...fault() });
  }
  return out;
}

// ---------- the place and the model ----------

class Kill extends Error {}
class Folder {
  /** `v`: anew with each change. */
  readonly all = new Map<string, { bytes: Uint8Array; at: number; v: number }>();
  /** Names something was done to, or that a late listing told wrongly. */
  readonly touched = new Set<string>();
  /** As a late listing still has it: without what the last night did. */
  old: Entry[] = [];
  readonly strangers = new Map<string, Uint8Array>();
  /** There, and not shown until then. */
  hidden = { names: new Set<string>(), until: 0 };
  private n = 0;
  constructor(readonly root: string) {
    // Somebody else's things, also where ours lie.
    for (const name of ["p/family.jpg", "m/desktop.ini", `p/${"c".repeat(64)} (1)`]) this.set(name, Buffer.from(`theirs ${name}`), 0), this.strangers.set(name, this.all.get(name)!.bytes);
  }
  set(name: string, bytes: Uint8Array, at: number) {
    this.hidden.names.delete(name);
    this.all.set(name, { bytes, at, v: ++this.n });
  }
  entries = () => [...this.all].map(([name, x]) => ({ name, at: x.at, size: x.bytes.length }));
}
interface Row {
  seq: number;
  ts: string;
  text: string;
}
interface Truth {
  rows: Row[];
  files: Map<string, Buffer>;
  /** Couldn't be read that night, and what each file had been before. */
  unread: Set<string>;
  before: Map<string, Buffer[]>;
  first: Backup;
  by: number;
}
interface Home {
  id: number;
  dir: string;
  rows: Row[];
  files: Map<string, Buffer>;
  before: Map<string, Buffer[]>;
  unread: Set<string>;
  forgot: Set<string>;
  linked: boolean;
  /** The passphrase the person has for it. */
  words?: string;
  /** Others' lists that were in a place when this one began there. */
  begun: Map<string, Set<string>>;
  refused: number;
  copy?: Pick<Home, "dir" | "rows" | "files" | "forgot" | "begun" | "words">;
}
const is = (r: { seq: number; ts: string }) => `${r.seq} ${r.ts}`;
const allOf = (b: Backup) => [...b.log.parts.map((p) => p.piece), ...b.tables.pieces, ...b.files.flatMap((x) => x.pieces)];

export class Broken extends Error {}
function must(ok: unknown, rule: number, what: string): asserts ok {
  if (!ok) throw new Broken(`rule ${rule}: ${what}`);
}

export class Life {
  readonly root = realpathSync(mkdtempSync(join(tmpdir(), "ducter-life-")));
  private now = Date.parse("2026-01-05T03:00:00Z");
  private readonly folders = new Map<string, Folder>();
  private home!: Home;
  private ghost?: Home;
  private other?: Home;
  private n = 0;
  /** What was true for each backup, by `<root> <name>`. */
  private readonly truths = new Map<string, Truth>();
  /** By folder: the passphrase the person last said they wrote down for it. */
  private readonly passwords = new Map<string, string>();
  private readonly tried = new Map<string, boolean>();
  private readonly everForgot = new Set<string>();
  /** Days of good nights over the same hurt thing; and over words that were to go. */
  private readonly ages = new Map<string, number>();
  private readonly words = new Map<string, number>();
  private wasHurt = false;
  private lastDay = 0;
  private readonly plains = new Map<string, { v: number; plain?: Buffer; list?: Backup }>();
  private readonly checked = new Map<string, string>();
  private deleting?: { home: Home; key: BackupKey };
  readonly seen: Record<string, number> = {};
  private count(what: string): void {
    this.seen[what] = (this.seen[what] ?? 0) + 1;
  }

  // ---------- the store, with a hand on it ----------

  private folder(root: string): Folder {
    if (!this.folders.has(root)) this.folders.set(root, new Folder(root));
    return this.folders.get(root)!;
  }
  /** Engine options for one job, with this fault. */
  private job(fault: Fault | undefined, end: (e: Kill) => void): EngineOpts {
    const nth = fault && "at" in fault ? fault.at : 0;
    let asked = 0;
    let dead = false;
    const never = () => new Promise<never>(() => {});
    const over = (_: PieceStore, where: Where): PieceStore => {
      const f = this.folder((where as { root: string }).root);
      const act = async <T>(put: [string, Uint8Array] | undefined, doing: () => T): Promise<T> => {
        if (dead) return never();
        const now = ++asked === nth;
        if (fault?.kind === "fail" && nth && asked >= nth) throw new StoreError("unreachable", "made up");
        if (now && fault!.kind === "short" && put) {
          // Half of it is there under its name, and nobody was told.
          f.set(put[0], put[1].subarray(0, put[1].length >> 1), this.now);
          f.touched.add(put[0]);
          return undefined as T;
        }
        if (now && (fault!.kind === "kill" || fault!.kind === "cut")) {
          if (fault!.kind === "cut") doing();
          dead = true;
          end(new Kill());
          return never();
        }
        return doing();
      };
      return {
        get: (name) => act(undefined, () => (f.hidden.names.has(name) ? undefined : f.all.get(name)?.bytes)),
        put: (name, bytes) =>
          act([name, bytes], () => {
            if (fault?.kind === "full" && !name.startsWith("key")) throw new StoreError("full", "made up");
            f.set(name, new Uint8Array(bytes), this.now);
          }),
        del: (name) => act(undefined, () => (this.mayGo(f, name), void f.all.delete(name))),
        list: (prefix) =>
          act(undefined, () => {
            const late = fault?.kind === "late";
            if (late) for (const x of f.old) if (!f.all.has(x.name)) f.touched.add(x.name);
            return (late ? f.old : f.entries()).filter((x) => x.name.startsWith(prefix) && !f.hidden.names.has(x.name));
          }),
      };
    };
    return { share: 1, pieceBytes: PIECE, places: { home: "/nonexistent", mounts: "" }, now: () => this.now, over };
  }
  /** Runs one, or kills it: then it never comes back, and only its lock is gone, as with a dead process. */
  private async done<T>(dir: string, fault: Fault | undefined, f: (o: EngineOpts) => Promise<T>): Promise<T | "killed"> {
    this.late = fault?.kind === "late";
    this.went = [];
    const killed = Promise.withResolvers<"killed">();
    const r = await Promise.race([f(this.job(fault, () => killed.resolve("killed"))), killed.promise]);
    if (r === "killed") this.count("killed"), [join(dir, "backup.lock"), join(dir, "backup-key.lock"), `${dir}.coming.lock`].forEach((x) => rmSync(x, { force: true }));
    if (this.wrong) throw this.wrong;
    return r;
  }

  // ---------- what may be deleted ----------

  private open(f: Folder, name: string, key: BackupKey): { plain?: Buffer; list?: Backup } | undefined {
    const x = f.all.get(name);
    if (!x) return undefined;
    const as = `${f.root} ${name}`;
    let had = this.plains.get(as);
    if (had?.v !== x.v) {
      had = { v: x.v };
      try {
        if (LIST.test(name)) had.list = openList(key, name, x.bytes);
        else had.plain = unseal(key, name, x.bytes);
      } catch {}
      this.plains.set(as, had);
    }
    return had;
  }
  private good = (f: Folder, name: string, key: BackupKey) => this.open(f, name, key)?.plain;
  /** Every list there that opens with this key, the newest first. What was forgotten took pieces away that a list may still
   *  name, as the place didn't show it that night: it reads as if it named what the others say they became. */
  private lists(f: Folder, key: BackupKey): { name: string; b: Backup }[] {
    const all = [...f.all.keys()]
      .filter((n) => LIST.test(n))
      .flatMap((name) => ((b) => (b ? [{ name, b }] : []))(this.open(f, name, key)?.list))
      .sort((a, b) => (a.name < b.name ? 1 : -1));
    const became = new Map(all.flatMap((x) => x.b.log.parts.flatMap((p) => (p.was ?? []).map((w) => [w, p] as const))));
    return !became.size ? all : all.map(({ name, b }) => ({ name, b: { ...b, log: { ...b.log, parts: b.log.parts.map((p) => {
      let to = became.get(p.piece);
      for (let i = 0; to && became.has(to.piece) && i < 50; i++) to = became.get(to.piece);
      return to && to.from === p.from && to.to === p.to && f.all.has(to.piece) ? { ...p, piece: to.piece } : p;
    }) } } }));
  }
  private isBroken = (f: Folder, key: BackupKey, b: Backup) => [...b.log.parts.map((p) => p.piece), ...b.tables.pieces].some((p) => !this.good(f, p, key));
  private isPast(h: Home, f: Folder, name: string): boolean {
    const t = this.truths.get(`${f.root} ${name}`);
    return Boolean(t && t.rows.length <= h.rows.length && t.rows.every((r, i) => is(h.rows[i]!) === is(r)));
  }
  /** The keeping rule, said once more in other words. */
  private mustStay(lists: { name: string; b: Backup }[], h: Home, f: Folder): Set<string> {
    const at = (x: { b: Backup }) => Date.parse(x.b.at);
    const by = [...lists].sort((a, b) => at(a) - at(b));
    const stay = new Set<string>(lists[0] ? [lists[0].name] : []);
    for (const [of, most] of [[(t: number) => `${Math.floor(t / DAY)}`, 7], [(t: number) => `${Math.floor(t / (7 * DAY))}`, 4], [(t: number) => new Date(t).toISOString().slice(0, 7), 6]] as [(t: number) => string, number][])
      [...new Map(by.map((x) => [of(at(x)), x.name]))].slice(-most).forEach(([, name]) => stay.add(name));
    for (const w of new Set(lists.map((x) => x.b.writer))) {
      const tip = lists.find((x) => x.b.writer === w && !this.isPast(h, f, x.name));
      if (!tip) continue;
      const since = Math.min(...lists.filter((x) => x.name > tip.name && this.isPast(h, f, x.name)).map(at));
      if (since === Infinity || this.now - since < 28 * DAY) stay.add(tip.name);
    }
    return stay;
  }
  private wrong?: Error;
  private late = false;
  /** Backups cleared by the job that runs now. */
  private went: { name: string; b: Backup }[] = [];
  /** Said when the job ends: what is thrown here would be taken for the place's own trouble. */
  private mayGo(f: Folder, name: string): void {
    try {
      this.shouldGo(f, name);
    } catch (e) {
      this.wrong ??= e as Error;
    }
  }
  private shouldGo(f: Folder, name: string): void {
    must(OURS.test(name), 3, `deleted ${name}, which isn't ours`);
    if (!f.all.has(name)) return;
    const { home, key } = this.deleting!;
    const lists = this.lists(f, key);
    if (name.startsWith("m/")) {
      const x = lists.find((l) => l.name === name);
      if (!x || this.isBroken(f, key, x.b)) return;
      // Which ones go was decided before the first of them went.
      const newest = (a: { name: string }, b: { name: string }) => (a.name < b.name ? 1 : -1);
      const all = [...lists, ...this.went].sort(newest);
      const whole = all.filter((l) => this.went.includes(l) || !this.isBroken(f, key, l.b));
      // One whose damage nobody could know of yet may still have been counted.
      const thought = [...new Set([...f.all.keys(), ...(this.late ? f.old.map((x) => x.name) : [])])].flatMap((n) => (LIST.test(n) ? ((b) => (b ? [{ name: n, b }] : []))(this.open(f, n, key)?.list ?? this.truths.get(`${f.root} ${n}`)?.first) : [])).concat(this.went).sort(newest);
      must([all, whole, thought, thought.filter((l) => !f.hidden.names.has(l.name))].some((x) => !this.mustStay(x, home, f).has(name)), 3, `deleted the good backup ${name}`);
      this.went.push(x);
      this.count("cleared");
      return;
    }
    if (!this.good(f, name, key)) return;
    const of = lists.find(({ b }) => allOf(b).includes(name));
    must(!of, 3, `deleted a piece that ${of?.name} needs`);
    // One that doesn't show yet named it: whatever becomes of the others, it has to be made whole again (rule 2).
    if ([...f.hidden.names].some((n) => LIST.test(n) && this.open(f, n, key)?.list?.log.parts.some((p) => p.piece === name))) f.touched.add(name), this.count("needed unseen");
  }

  // ---------- after each step ----------

  private keyOf = (h: Home) => ((m) => (m ? keyFrom(m) : undefined))(readMaster(h.dir));
  private at = (h: Home) => ((w) => (w ? this.folder((w as { root: string }).root) : undefined))(readConfig(h.dir)?.on?.where);
  private keyFiles = (f: Folder) => ["key.json", "key-copy.json"].flatMap((n) => ((b) => (b && isKeyFile(b) ? [b] : []))(f.all.get(n)?.bytes));
  private opens(f: Folder, words: string): boolean {
    return this.keyFiles(f).some((b) => {
      const as = `${words} ${Bun.hash(b)}`;
      if (!this.tried.has(as)) this.tried.set(as, Boolean(openMaster(b, words)));
      return this.tried.get(as);
    });
  }
  /** What the person has, when there is a key file it can open. */
  private passOf = (f: Folder) => (this.keyFiles(f).length ? this.passwords.get(f.root) : undefined);

  private sameWords(name: string, was: Row, text: string): void {
    // The older copy of a home that was put back says again what it had been told to forget since: that is what it is now.
    const says = was.text === "" && [this.home, this.other].some((h) => h?.rows[was.seq - 1]?.text === text);
    must(text === was.text || says || (text === "" && this.everForgot.has(is(was))), 1, `${name}: entry ${was.seq} says "${text.slice(0, 30)}" instead of "${was.text.slice(0, 30)}"`);
  }
  private sameLog(f: Folder, name: string, b: Backup, key: BackupKey): void {
    const { rows } = this.truths.get(`${f.root} ${name}`)!;
    let i = 0;
    for (const p of b.log.parts)
      for (const line of this.good(f, p.piece, key)!.toString("utf8").split("\n")) {
        const got = JSON.parse(line) as unknown[];
        const was = rows[i++];
        must(was && got[0] === was.seq && got[1] === was.ts, 1, `${name}: another entry where ${was?.seq} was`);
        this.sameWords(name, was, (JSON.parse(got[6] as string) as { text: string }).text);
      }
    must(i === rows.length && b.log.events === i, 1, `${name}: ${i} entries of ${rows.length}`);
  }
  /** The files a backup has are those of its night; what it is without was hurt, or couldn't be read. `said`: what it says it lacks. */
  private sameFiles(f: Folder, name: string, has: Map<string, Buffer | undefined>, said: Set<string>): void {
    const t = this.truths.get(`${f.root} ${name}`)!;
    for (const [path, bytes] of t.files) {
      const got = has.get(path);
      if (got?.equals(bytes)) continue;
      // One that hadn't changed isn't read at all, and then is like any other.
      const unread = t.unread.has(path) && said.has(path);
      if (got) must(unread && t.before.get(path)?.some((x) => x.equals(got)), 1, `${name}: ${path} isn't what it was`);
      else if (!unread) must(t.first.files.find((x) => x.path === path)?.pieces.some((p) => f.touched.has(p)), t.unread.has(path) ? 2 : 1, `${name}: ${path} is missing without a word, and nothing had happened to it`);
    }
    for (const path of has.keys()) if (MINE.test(path)) must(t.files.has(path), 1, `${name}: ${path} wasn't there that night`);
  }

  /** Everything that must hold now. `clean`: this home's night went through with nothing in its way. */
  check(clean = false): void {
    for (const f of this.folders.values()) for (const [name, bytes] of f.strangers) must(f.all.get(name)?.bytes === bytes, 3, `${name} isn't ours, and was changed or deleted`);
    for (const h of [this.home, this.other]) if (h) this.checkPlace(h, clean && h === this.home);
    for (const [root, words] of this.passwords) must(!this.passOf(this.folder(root)) || this.opens(this.folder(root), words), 6, "the passphrase the person has written down opens nothing any more");
  }
  private checkPlace(h: Home, clean: boolean): void {
    const [f, key] = [this.at(h), this.keyOf(h)];
    if (!f || !key) return;
    const hurt = new Set<string>();
    const hurtBy = (name: string, why: string) => (must(f.touched.has(name), 1, `${why}, and nothing had happened to it`), hurt.add(name));
    const lists = this.lists(f, key);
    for (const name of f.all.keys()) if (LIST.test(name) && !lists.some((x) => x.name === name)) hurtBy(name, `${name} doesn't open`);
    for (const { name, b } of lists) {
      const all = allOf(b);
      for (const p of all) if (!this.good(f, p, key)) hurtBy(p, `${name} names ${p.slice(0, 10)}, which isn't there or doesn't open`);
      const sig = [name, ...all].map((p) => f.all.get(p)?.v ?? 0).join();
      if (this.checked.get(`${f.root} ${name}`) === sig || this.isBroken(f, key, b)) continue;
      must(this.truths.has(`${f.root} ${name}`), 1, `${name} came from nowhere`);
      this.sameLog(f, name, b, key);
      const files = new Map(b.files.map((x) => [x.path, x.pieces.every((p) => this.good(f, p, key)) ? Buffer.concat(x.pieces.map((p) => this.good(f, p, key)!)) : undefined]));
      this.sameFiles(f, name, files, new Set([...(b.skipped ?? []), ...(b.lost ?? [])]));
      this.checked.set(`${f.root} ${name}`, sig);
    }
    if (!clean) return;
    const day = Math.floor(this.now / DAY);
    const passed = this.lastDay ? Math.min(2, Math.max(0, day - this.lastDay)) : 0;
    this.lastDay = day;
    const older = (of: Map<string, number>, now: Set<string>) => {
      for (const x of [...of.keys()]) if (!now.has(x)) of.delete(x);
      for (const x of now) of.set(x, of.has(x) ? of.get(x)! + passed : 0);
    };
    // Known within the days the page says: by then it is mended, or the backup is without it and says so.
    older(this.ages, hurt);
    for (const [name, age] of this.ages) must(age <= SAID_DAYS || this.said(h), 2, `${name.slice(0, 12)} has been bad for ${age} days of good nights, and nothing is said or done`);
    // Forgotten words.
    const left = new Set<string>();
    if (h.forgot.size)
      for (const name of f.all.keys()) {
        const plain = name.startsWith("p/") && this.good(f, name, key);
        if (!plain || plain[0] !== 91 || f.hidden.names.has(name)) continue; // "["
        for (const line of plain.toString("utf8").split("\n")) {
          const r = /^\[(\d+),"([^"]+)"/.exec(line);
          if (r && h.forgot.has(`${r[1]} ${r[2]}`) && !line.includes('{\\"text\\":\\"\\"}')) left.add(`${r[1]} ${r[2]}`);
        }
      }
    older(this.words, left);
    for (const [w, age] of this.words) {
      must(hurt.size || this.wasHurt || age > 7 || readStatus(h.dir).flaws?.kept, 4, `entry ${w.split(" ")[0]} was forgotten, and the place still has its words after a good night`);
      must(age <= 7 || flawsOf(readStatus(h.dir), this.now)?.kept, 4, `entry ${w.split(" ")[0]} was forgotten ${age} days ago, and the place still has its words, unsaid`);
    }
    this.wasHurt = hurt.size > 0;
  }
  private said = (h: Home) => ((x) => Boolean(x?.lost || x?.gone))(flawsOf(readStatus(h.dir), this.now));
  /** What is counted by nights begins again: another computer, another place, or its memory is gone. */
  private anew(): void {
    this.ages.clear();
    this.words.clear();
    this.wasHurt = true;
    this.lastDay = 0;
  }

  /** As a new computer sees it: every backup that isn't damaged is offered, and one of them comes back the same. */
  private async offered(r: number): Promise<void> {
    const [f, key] = [this.at(this.home), this.keyOf(this.home)];
    const pass = f && this.passOf(f);
    if (!f || !key || !pass) return;
    const lists = this.lists(f, key);
    const good = lists.filter(({ name, b }) => !f.hidden.names.has(name) && !this.isBroken(f, key, b));
    if (!good.length) return;
    const to = join(this.root, `try${++this.n}`);
    const o = this.job(undefined, () => {});
    const l = await lookBack(to, { folder: dirname(f.root) }, pass, o);
    must(l.ok, 1, `nothing is offered (${!l.ok && l.why})`);
    const all = [l, ...(l.more ?? [])];
    const of = (x: Folder) => all.find((y) => (y.at.where as { root: string }).root === x.root);
    // Every folder there that this passphrase opens, with every good backup in it.
    for (const x of this.folders.values()) {
      if (dirname(x.root) !== dirname(f.root) || !this.opens(x, pass)) continue;
      const its = this.lists(x, key).filter(({ name, b }) => !x.hidden.names.has(name) && !this.isBroken(x, key, b));
      for (const { name } of its) must(of(x)?.backups.some((b) => b.id.split("#")[0] === name), 1, `${name} is good and isn't offered`);
      if (its.length && x !== f) this.count("two folders");
    }
    const mine = of(f)!;
    const newest = [...f.all.keys()].filter((n) => LIST.test(n)).sort().at(-1)!;
    if (!mine.backups.some((x) => x.id.split("#")[0] === newest)) must(mine.unread, 2, "a newer one can't be read, and that isn't said");
    const one = good[Math.floor(r * good.length)]!;
    // Two of its names are none on this disk: as when it was made on one that tells more names apart.
    const x = structuredClone(one.b);
    const like = x.files.find((y) => y.path === "persona.json" && y.pieces.every((p) => this.good(f, p, key)));
    const odd = like ? [`media/${"n".repeat(300)}`, "persona.json/x"] : [];
    x.files.push(...odd.map((path) => ({ ...like!, path })));
    const list = seal(key, one.name, Buffer.from(JSON.stringify(x)));
    const bring = () => bringBack({ ...o, over: (_, w) => ((st) => ({ ...st, get: async (n) => (n === one.name ? list : st.get(n)) }))(o.over!(_, w)), dataDir: to, at: mine.at, passphrase: pass, id: one.name, machine: "another" });
    const b = await bring();
    must(b.ok, 1, `${one.name} is offered and doesn't come back: ${!b.ok && b.why}`);
    must((b.without?.n ?? 0) >= odd.length, 2, "two files have no name here, and that isn't said");
    this.sameHome(f, one.name, incomingOf(to), (b.without?.n ?? 0) - odd.length);
    // Let in, it is somebody's: the same again leaves it.
    arrive(to, this.now);
    const again = await bring();
    must(!again.ok && again.why === "not_empty" && incomingStand(to) === "arrived", 3, "one that was let in was replaced");
    rmSync(incomingOf(to), { recursive: true, force: true });
    this.count("brought back");
  }
  private sameHome(f: Folder, name: string, dir: string, without: number): { rows: Row[]; files: Map<string, Buffer> } {
    const db = new Database(join(dir, "ducter.db"));
    const rows = (db.query("SELECT seq, ts, body FROM events ORDER BY seq").all() as { seq: number; ts: string; body: string }[]).map((r) => ({ seq: r.seq, ts: r.ts, text: (JSON.parse(r.body) as { text: string }).text }));
    db.close();
    const t = this.truths.get(`${f.root} ${name}`)!;
    must(rows.length === t.rows.length, 1, `${name} came back with ${rows.length} entries of ${t.rows.length}`);
    rows.forEach((r, i) => {
      must(is(r) === is(t.rows[i]!), 1, `${name} came back with another entry ${r.seq}`);
      this.sameWords(name, t.rows[i]!, r.text);
    });
    const files = new Map(["media", "big", "apps/d"].flatMap((d) => (existsSync(join(dir, d)) ? readdirSync(join(dir, d)) : []).map((x) => [`${d}/${x}`, readFileSync(join(dir, d, x))] as const)));
    const missing = [...t.files.keys()].filter((p) => !files.has(p));
    must(missing.length <= without, 2, `${name} came back without ${missing.length} files and says ${without}`);
    this.sameFiles(f, name, files, new Set(t.unread));
    return { rows, files };
  }

  // ---------- the steps ----------

  private log = (h: Home) => openLog({ path: join(h.dir, "ducter.db"), persona: "p", clock: { now: () => (this.now += 7) } as never });
  private newHome(): Home {
    const dir = join(this.root, `home${++this.n}`);
    for (const d of ["media", "apps/d", "../far" + this.n]) mkdirSync(join(dir, d), { recursive: true });
    symlinkSync(join(this.root, `far${this.n}`), join(dir, "big"));
    writeFileSync(join(dir, "persona.json"), '{"name":"Stone"}');
    writeFileSync(join(dir, "device-name"), "made-up");
    const h: Home = { id: this.n, dir, rows: [], files: new Map(), before: new Map(), unread: new Set(), forgot: new Set(), linked: false, begun: new Map(), refused: 0 };
    this.say(h, 3);
    return h;
  }
  private say(h: Home, n: number): void {
    const log = this.log(h);
    for (let i = 0; i < n; i++) {
      const text = `words ${++this.n} ${"said ".repeat(this.n % 23)}`;
      const e = log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } } as never) as unknown as { seq: number; ts: string };
      h.rows.push({ seq: e.seq, ts: e.ts, text });
    }
    log.close();
  }
  private disk(r: number): string {
    const d = join(this.root, `disk${Math.floor(r * 3)}`);
    mkdirSync(d, { recursive: true });
    return d;
  }
  /** The person writes the passphrase down. */
  private knows(h: Home, passphrase: string | undefined): void {
    if (passphrase) confirmLock(h.dir), (h.words = passphrase);
    const f = this.at(h)!;
    this.passwords.set(f.root, h.words!);
    if (!h.begun.has(f.root)) h.begun.set(f.root, new Set([...f.all.keys()].filter((n) => LIST.test(n)))), h === this.home && this.anew();
  }
  /** Only a key of its own in it that it never took. */
  private undone = (h: Home, f: Folder) => ![...f.all.keys()].some((n) => OURS.test(n)) && this.keyFiles(f).some((b) => readConfig(h.dir)?.undone?.includes(readKeyFile(b)!.id));
  /** Is somebody else at it in this folder: another key, or a newer backup of another way since this one began there. */
  private taken(h: Home, f: Folder): boolean {
    const [lock, master] = [this.keyFiles(f)[0] ?? f.all.get("key.json")?.bytes, readMaster(h.dir)];
    if (!master) return Boolean(lock) || [...f.all.keys()].some((n) => OURS.test(n));
    if (lock && isKeyFile(lock) && !isKeyOf(master, lock)) return true;
    const key = keyFrom(master);
    const ours = [...f.all.keys()].filter((n) => OURS.test(n));
    if (!(lock && isKeyFile(lock)) && ours.length && !ours.some((n) => ((x) => x?.plain ?? x?.list)(this.open(f, n, key)))) return true;
    const top = this.lists(f, key)[0]?.name;
    return Boolean(top && this.truths.get(`${f.root} ${top}`)!.by !== h.id && !h.begun.get(f.root)?.has(top) && !this.isPast(h, f, top));
  }
  private async setUp(h: Home, disk: string, fault?: Fault, fresh?: boolean, keeps?: boolean): Promise<void> {
    const was = this.at(h);
    const taken = () => [...this.folders.values()].filter((f) => dirname(f.root) === disk && f.all.size > f.strangers.size && !this.undone(h, f) && this.taken(h, f));
    const others = taken();
    for (const beside of [false, true]) {
      const r = await this.done(h.dir, fault, (o) => setUpBackup(h.dir, { folder: disk }, { ...o, beside, ...(fresh ? { fresh } : {}) }));
      if (r === "killed") return must(this.at(h) === was, 5, "a place that was only half set up is the one now");
      if (r.ok && r.next) {
        must(this.at(h) === was, 6, "the place changed before anybody had written its passphrase down");
        if (keeps) return;
        this.knows(h, r.passphrase);
        must(this.at(h) !== was, 5, "the new place isn't the one, and its passphrase is written down");
        if (h === this.home) this.anew();
        return this.count("new keys");
      }
      if (r.ok) {
        const f = this.at(h)!;
        must(!others.includes(f), 5, "it took a folder another Ducter goes on in");
        if (!h.begun.has(f.root)) h.begun.set(f.root, new Set([...f.all.keys()].filter((n) => LIST.test(n))));
        this.knows(h, r.passphrase);
        if (h === this.home) this.anew();
        return;
      }
      must(WHYS.includes(r.why), 5, `setting up ended with ${r.why}`);
      if (r.why !== "another") return must(fault, 5, `setting up ended with ${r.why}, and nothing was in its way`);
      must(!beside && (others.length || fault), 5, `${beside ? "beside another one's" : "nobody else's folder"} is called another one's`);
      this.count("another's place");
    }
  }
  private async night(h: Home, fault?: Fault): Promise<boolean> {
    if (!this.at(h)) await this.setUp(h, this.disk(0));
    const f = this.at(h);
    if (!f) return false;
    const key = this.keyOf(h)!;
    const others = this.taken(h, f);
    const truth = { rows: h.rows.map((r) => ({ ...r })), files: new Map(h.files), unread: new Set(h.unread), before: new Map(h.before), by: h.id };
    for (const p of h.unread) chmodSync(join(h.dir, p), 0);
    this.deleting = { home: h, key };
    const had = new Set(f.all.keys());
    const old = f.entries();
    const r = await this.done(h.dir, fault, (o) => runBackup(h.dir, o));
    for (const p of h.unread) chmodSync(join(h.dir, p), 0o600);
    for (const name of f.all.keys())
      if (LIST.test(name) && !had.has(name)) {
        const b = this.open(f, name, key)?.list;
        // One that was lost and came back from what was kept of it is still that night's.
        if (b && this.truths.get(`${f.root} ${name}`)?.first.at === b.at) continue;
        if (b) this.truths.set(`${f.root} ${name}`, { ...truth, first: structuredClone(b) });
        else must(f.touched.has(name), 1, `${name} was written wrong`), this.halves.set(`${f.root} ${name}`, truth);
      }
    // One that arrived cut, and was mended later.
    for (const [as, t] of this.halves) {
      const b = as.startsWith(`${f.root} `) && this.open(f, as.slice(f.root.length + 1), key)?.list;
      if (b) this.truths.set(as, { ...t, first: structuredClone(b) }), this.halves.delete(as);
    }
    f.old = old;
    if (r === "killed") return false;
    if (!r.ok) {
      must(!("quiet" in r), 5, "a night that did nothing says it is fine");
      must(WHYS.includes(r.why) && readStatus(h.dir).trouble?.why === r.why, 5, `a night failed (${r.why}) and nothing shows it`);
      this.count(r.why === "another" ? "another" : "failed");
      if (r.why !== "another") return must(fault, 5, `a night ended with ${r.why}, and nothing was in its way`), false;
      must(others, 5, "its own backups are called another Ducter's");
      if (++h.refused > 1) (h.refused = 0), await this.setUp(h, dirname(f.root));
      return false;
    }
    must(!others || fault, 5, "it went on where another Ducter does");
    h.refused = 0;
    this.count("nights");
    const s = readStatus(h.dir);
    must(s.last?.name === r.name && !s.trouble, 5, "a night that worked isn't the last one");
    const skipped = this.truths.get(`${f.root} ${r.name}`)?.first.skipped?.length ?? 0;
    must(!h.linked || this.truths.get(`${f.root} ${r.name}`)?.first.skipped?.includes(LINK), 2, "a link that can't go along isn't said");
    must((flawsOf(s, this.now)?.skipped?.n ?? 0) === skipped, 2, `${skipped} files couldn't be read, and something else is said`);
    h.unread.clear();
    return !fault;
  }
  private readonly halves = new Map<string, Omit<Truth, "first">>();

  async step(s: Step): Promise<void> {
    this.home ??= this.newHome();
    const h = this.home;
    this.now += 60_000;
    for (const f of this.folders.values()) if (f.hidden.names.size && this.now > f.hidden.until) f.hidden.names.clear(), (this.wasHurt = true);
    let clean = false;
    const some = () => ("r" in s ? [...h.files.keys()][Math.floor(s.r * h.files.size)] : undefined);
    const was = (path: string) => h.files.has(path) && h.before.set(path, [...(h.before.get(path) ?? []), h.files.get(path)!]);
    switch (s.do) {
      case "say":
        this.say(h, s.n);
        break;
      case "file": {
        const path = slot(s.r);
        const d = dice(++this.n);
        const like = s.same && h.files.has(path) ? statSync(join(h.dir, path)) : undefined;
        const bytes = Buffer.from(Array.from({ length: like?.size ?? s.size }, () => Math.floor(d() * 256)));
        was(path);
        h.files.set(path, bytes);
        h.unread.delete(path);
        writeFileSync(join(h.dir, path), bytes);
        for (const at of [like ? like.mtimeMs / 1000 : this.now / 1000]) utimesSync(join(h.dir, path), at, at);
        break;
      }
      case "unfile": {
        const path = some();
        if (!path) break;
        was(path);
        h.files.delete(path);
        h.unread.delete(path);
        rmSync(join(h.dir, path));
        break;
      }
      case "link":
        if (!h.linked) symlinkSync(join(h.dir, "persona.json"), join(h.dir, LINK));
        h.linked = true;
        break;
      case "unread":
        if (some() && process.getuid?.() !== 0) h.unread.add(some()!);
        break;
      case "forget": {
        const r = h.rows[Math.floor(s.r * h.rows.length)]!;
        const log = this.log(h);
        log.forgetIn!(r.seq, { text: "" } as never);
        log.close();
        r.text = "";
        h.forgot.add(is(r));
        this.everForgot.add(is(r));
        this.count("forgotten");
        break;
      }
      case "off":
        this.now += s.days * DAY;
        break;
      case "night":
        this.now += s.hours * 3_600_000;
        clean = await this.night(h, s.fault);
        break;
      case "hurt": {
        const f = this.at(h);
        const names = [...(f?.all.keys() ?? [])].filter((x) => (s.of === "key" ? x.startsWith("key") : OURS.test(x) && x.startsWith(s.of)));
        const at = Math.floor(s.r * names.length);
        if (!f || !names[at]) break;
        const [name, x] = [names[at]!, f.all.get(names[at]!)!];
        f.touched.add(name);
        this.count(`hurt ${s.of}`);
        if (s.what === "lose") f.all.delete(name);
        else if (s.what === "cut") f.set(name, x.bytes.subarray(0, Math.floor(x.bytes.length * s.r)), x.at);
        else if (s.what === "flip") f.set(name, Uint8Array.from(x.bytes, (b, i) => (i === x.bytes.length >> 1 ? b ^ 4 : b)), x.at);
        else f.set(name, f.all.get(names[(at + 1) % names.length]!)!.bytes, x.at);
        break;
      }
      case "cache": {
        const work = join(h.dir, "backup-work");
        if (!existsSync(work)) break;
        if (s.how === "gone") rmSync(work, { recursive: true }), this.anew();
        else for (const d of readdirSync(work)) if (d.startsWith("lists-")) for (const x of readdirSync(join(work, d))) writeFileSync(join(work, d, x), "not a list any more");
        break;
      }
      case "powercut": {
        // A disk loses the end, in order: with nothing forgotten in it.
        const last = Math.max(1, ...h.rows.flatMap((r, i) => (h.forgot.has(is(r)) ? [i + 1] : [])));
        const to = h.forgot.size ? h.rows.length : Math.max(last, h.rows.length - s.n);
        const db = new Database(join(h.dir, "ducter.db"));
        for (const [t, n] of [["events", "seq"], ["events_fts", "rowid"], ["events_bg", "rowid"]]) db.query(`DELETE FROM ${t} WHERE ${n} > ?`).run(to);
        db.close();
        h.rows.length = to;
        this.say(h, 1);
        this.count("power cuts");
        break;
      }
      case "keep":
        if (h.copy) rmSync(h.copy.dir, { recursive: true, force: true });
        h.copy = { dir: `${h.dir}.copy${++this.n}`, rows: h.rows.map((r) => ({ ...r })), files: new Map(h.files), forgot: new Set(h.forgot), begun: new Map(h.begun), ...(h.words ? { words: h.words } : {}) };
        cpSync(h.dir, h.copy.dir, COPY);
        break;
      case "rollback":
        if (!h.copy) break;
        rmSync(h.dir, { recursive: true });
        renameSync(h.copy.dir, h.dir);
        Object.assign(h, { ...h.copy, dir: h.dir, copy: undefined, linked: false });
        // Without its key it is a new one to what it had there.
        if (!readConfig(h.dir)) h.id = ++this.n;
        h.unread.clear();
        this.say(h, 2);
        this.anew();
        this.count("rolled back");
        break;
      case "relock":
        if (!this.at(h)) break;
        {
          // Whatever becomes of it, the person goes on with the one they have: nobody asks again.
          const others = this.taken(h, this.at(h)!);
          const r = await this.done(h.dir, s.fault, (o) => newLock(h.dir, o));
          if (r === "killed") break;
          if (r.ok && !s.keeps) this.knows(h, r.passphrase), this.count("new passphrases");
          if (!r.ok) must(s.fault || (r.why === "another" && others), 5, `a new passphrase ended with ${r.why}, and nothing was in its way`);
        }
        break;
      case "place":
        await this.setUp(h, this.disk(s.r), s.fault, s.fresh, s.keeps);
        this.count("places");
        break;
      case "move": {
        // As a move carries it, to another computer and back. `stale`: what the first one remembered of the place is still there.
        const [away, work, keep] = [`${h.dir}.away`, join(h.dir, "backup-work"), `${h.dir}.work`];
        cpSync(h.dir, away, COPY);
        h.linked = false;
        rmSync(join(away, "backup-work"), { recursive: true, force: true });
        if (s.stale && existsSync(work)) renameSync(work, keep);
        const home = h.dir;
        h.dir = away;
        this.anew();
        this.say(h, 2);
        this.now += DAY;
        await this.night(h);
        this.say(h, 1);
        rmSync(home, { recursive: true });
        renameSync(away, home);
        rmSync(work, { recursive: true, force: true });
        if (existsSync(keep)) renameSync(keep, work);
        h.dir = home;
        this.anew();
        this.count("moves");
        break;
      }
      case "restore":
        await this.restore(s.r, s.hides, s.fault);
        break;
      case "ghost": {
        const g = this.ghost;
        const f = g && this.at(g);
        if (!g || !f) break;
        this.say(g, 1);
        this.now += 3_600_000;
        if (s.picks) stopBackups(g.dir), await this.setUp(g, dirname(f.root));
        else await this.night(g);
        this.count("ghosts");
        break;
      }
      case "neighbour": {
        const f = this.at(h);
        if (!f) break;
        this.other ??= this.newHome();
        if (!this.at(this.other)) await this.setUp(this.other, dirname(f.root));
        must(this.at(this.other) !== f, 3, "two Ducters in one folder");
        this.say(this.other, 2);
        await this.night(this.other);
        this.count("neighbours");
        break;
      }
    }
    this.check(clean);
    if (s.do === "night" && clean && s.look !== undefined) await this.offered(s.look);
  }

  private async restore(r: number, hides?: number, fault?: Fault): Promise<void> {
    const old = this.home;
    const [f, key] = [this.at(old), this.keyOf(old)];
    const pass = f && this.passOf(f);
    if (!f || !key || !pass) return; // its page asks for a new one first
    const dir = join(this.root, `home${++this.n}`);
    if (hides) {
      const lists = this.lists(f, key);
      const shown = new Set(lists.slice(0, 1 + (Math.floor(r * 10) % 3)).flatMap(({ name, b }) => [name, ...allOf(b)]));
      f.hidden = { names: new Set(lists.flatMap(({ name, b }) => [name, ...allOf(b)]).filter((x) => !shown.has(x))), until: this.now + hides * DAY };
      this.count("hidden");
    }
    const look = await lookBack(dir, { folder: dirname(f.root) }, pass, this.job(undefined, () => {}));
    const l = look.ok ? [look, ...(look.more ?? [])].find((x) => (x.at.where as { root: string }).root === f.root) : undefined;
    if (!look.ok) return must(!this.lists(f, key).some(({ name, b }) => !f.hidden.names.has(name) && !this.isBroken(f, key, b)), 1, `nothing is offered (${look.why})`);
    if (!l) return must(!this.lists(f, key).some(({ name, b }) => !f.hidden.names.has(name) && !this.isBroken(f, key, b)), 1, "a folder this passphrase opens isn't offered");
    // Mostly the newest.
    const pick = l.backups[r < 0.6 ? 0 : Math.floor(((r - 0.6) / 0.4) * l.backups.length)]!;
    const bring = (x?: Fault) => this.done(dir, x, (o) => bringBack({ ...o, dataDir: dir, at: l.at, passphrase: pass, id: pick.id, machine: "another" }));
    let b = await bring(fault);
    if (fault && (b === "killed" || !b.ok)) {
      must(!existsSync(incomingOf(dir)), 1, "half a Ducter waits to be let in");
      b = await bring();
    }
    if (b === "killed") return;
    if (!b.ok) return must(b.why === "damaged" && this.isBroken(f, key, this.lists(f, key).find((x) => x.name === pick.id.split("#")[0])!.b), 1, `${pick.id} is offered and doesn't come back: ${b.why}`);
    const got = this.sameHome(f, pick.id.split("#")[0]!, incomingOf(dir), b.without?.n ?? 0);
    must(arrive(dir, this.now), 5, "it can't be let in");
    settleMove(dir);
    for (const d of ["media", "big", "apps/d"]) mkdirSync(join(dir, d), { recursive: true });
    this.ghost = old;
    // What the place had heard was forgotten stays so.
    const forgot = new Set(got.rows.filter((x) => x.text === "").map(is));
    this.home = { id: ++this.n, dir, ...got, before: new Map(old.before), unread: new Set(), forgot, linked: false, words: pass, begun: new Map([[f.root, new Set([...f.all.keys()].filter((n) => LIST.test(n)))]]), refused: 0 };
    for (const [p, x] of old.files) this.home.before.set(p, [...(old.before.get(p) ?? []), x]);
    for (const [p, x] of got.files) this.home.before.set(p, [...(this.home.before.get(p) ?? []), x]);
    this.say(this.home, 2); // it says that it is back
    this.anew();
    this.count("restored");
  }
  end(): void {
    rmSync(this.root, { recursive: true, force: true });
  }
}

// ---------- running one, and cutting it down ----------

export async function live(steps: Step[], onEnd?: (l: Life) => void): Promise<{ at: number; error: Error } | undefined> {
  const life = new Life();
  let i = 0;
  try {
    for (; i < steps.length; i++) await life.step(steps[i]!);
    return undefined;
  } catch (e) {
    return { at: i, error: e as Error };
  } finally {
    onEnd?.(life);
    life.end();
  }
}
/** The fewest of these steps that still break the same rule. */
export async function shortest(steps: Step[], broke: { at: number; error: Error }, ms = 60_000): Promise<{ steps: Step[]; error: Error }> {
  const kind = (e: Error) => (/^rule \d/.exec(e.message) ?? [e.message.slice(0, 40)])[0];
  let now = steps.slice(0, broke.at + 1);
  let error = broke.error;
  const until = Date.now() + ms;
  for (let size = Math.ceil(now.length / 2); Date.now() < until; ) {
    let cut = false;
    for (let i = 0; i < now.length && Date.now() < until; ) {
      const less = [...now.slice(0, i), ...now.slice(i + size)];
      const r = less.length ? await live(less) : undefined;
      if (r && kind(r.error) === kind(broke.error)) (now = less.slice(0, r.at + 1)), (error = r.error), (cut = true);
      else i += size;
    }
    if (size === 1 && !cut) break;
    size = Math.ceil(size / 2);
  }
  return { steps: now, error };
}
export const written = (steps: Step[]) => steps.map((s) => `  ${JSON.stringify(s)},`).join("\n");
