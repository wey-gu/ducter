// D1212 (design/backup.md): `/backup` on a running Ducter (packages/protocol/src/backup.ts), and the nights. It shows
// where backups stand, asks for the next step, and starts the process that does it (backup-job.ts); what is true is only
// in backup-home.ts's files. The one thing kept here alone is a passphrase that was just made.
import { basename, dirname, isAbsolute } from "node:path";
import { fill, type LangTag, words } from "@ducter/protocol";
import { readKeys } from "@ducter/protocol/src/keys.ts";
import { BACKUP_PATH, type BackupPlace, type BackupVerb, type BackupView, type BackupWhy, type Going, type PlaceOffer, type PlacePick, type Some } from "@ducter/protocol/src/backup.ts";
import { isLocalRequest, sameOriginWs, type Gate } from "./auth.ts";
import { type BackupSaid, type BackupStatus, BUCKET_ID, BUCKET_SECRET, confirmLock, dropNewLock, handOver, wasHanded, dropNext, flawsOf, readConfig, readNext, readSaid, readStatus, stopBackups, TOO_LONG, troubled, writeSaid, writeStatus } from "./backup-home.ts";
import type { Running, StartJob } from "./backup-job.ts";
import { type Found, findPlaces, offerOf, type PlacesInput } from "./backup-places.ts";
import { realClock, type Clock } from "./clock.ts";
import { jsonWithin } from "./move-net.ts";
import { moveStand, sending } from "./move-state.ts";
import { inQuiet, type Quiet } from "./push.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Without quiet hours of the person's own. */
const NIGHT = { start: "01:00", end: "06:00" };
/** A job that says nothing for this long is stuck in a disk or a question nobody answers. Counted while this computer
 *  is awake; the slowest single request a night makes takes some 10 minutes, and says so before it begins. */
const STUCK = { run: 20 * MIN, check: 3 * MIN };
/** Another process is at it (a terminal): no use in asking every minute. */
const BUSY = 10 * MIN;

/** Whether it is time: at night, or at any hour once a night was missed. A failure waits longer each time. */
export function backupDue(s: BackupStatus, now: number, night: Quiet): boolean {
  const last = s.last ? now - Date.parse(s.last.at) : Infinity;
  if (s.trouble && s.tried && now - Date.parse(s.tried) < Math.min(6 * HOUR, 30 * MIN * 2 ** (s.trouble.tries - 1)) && now >= Date.parse(s.tried)) return false;
  // A clock that was set back must not stop them for good.
  return last < 0 || last >= 36 * HOUR || (last >= 12 * HOUR && inQuiet(now, night));
}

const WORDS = {
  zh: {
    line: "已经 {n} 天没备份成了：{why}。",
    why: {
      unreachable: "连不上 {place}",
      not_there: "找不到 {place}",
      disk: "那块硬盘没接上",
      key_refused: "{place} 不认这把钥匙了",
      no_bucket: "{place} 这个存储桶不在了",
      region: "{place} 这个存储桶的区域不对",
      full: "{place} 满了",
      clock: "这台电脑的时间不对，{place} 不收",
      not_allowed: "这台电脑不让我进 {place}",
      another: "{place} 里现在是另一个 Ducter 的备份",
      newer: "{place} 里有更新版本的 Ducter 做的备份，要先更新",
      no_space: "这台电脑的硬盘满了",
      failed: "备份时出了错",
    },
    passphrase: "备份换了新口令，之前的已经不用了。不是你换的话，告诉我。",
    place: "备份改放到 {place} 了，{was} 里的还留着。不是你改的话，告诉我。",
    skipped: "备份里一直少 {n} 样东西，因为我在这台电脑上读不了：{names}。",
    saved: "存好的登录和卡",
    away: "我备份的文件里，有 {n} 个已经不在这台电脑上了：{names}。不是有意删的话，之前的备份里还有。",
    waits: "备份的口令换出来一周了，还没有人说已经抄好。没抄的话，到设置的“备份”里换一个新的：没有口令，谁也打不开备份。",
    waitsNext: "{place} 已经能放备份了，但要有人说新口令抄好了，备份才会去那里。在设置的“备份”里。",
    kept: "让我忘掉的那些 AI 记录里的内容，还留在 {place} 的旧备份里，我在那里删不掉。",
  },
  en: {
    line: "I haven't managed a backup for {n} days: {why}.",
    why: {
      unreachable: "I can't reach {place}",
      not_there: "I can't find {place}",
      disk: "the disk isn't plugged in",
      key_refused: "{place} no longer takes the key",
      no_bucket: "the bucket {place} isn't there any more",
      region: "the bucket {place} is in another region",
      full: "{place} is full",
      clock: "this computer's clock is wrong, so {place} refuses it",
      not_allowed: "this computer doesn't let me into {place}",
      another: "{place} now holds another Ducter's backups",
      newer: "{place} has backups made by a newer Ducter, so this one has to be updated first",
      no_space: "this computer's disk is full",
      failed: "something went wrong while making it",
    },
    passphrase: "Your backups have a new passphrase, and the one before is no longer in use. If that wasn't you, tell me.",
    place: "Your backups go to {place} now. What's in {was} stays there. If that wasn't you, tell me.",
    skipped: "My backups keep missing {n} things, because I can't read them on this computer: {names}.",
    saved: "saved sign-ins and cards",
    away: "{n} of the files I back up are no longer on this computer: {names}. If you didn't mean to delete them, the backups from before still have them.",
    waits: "Your backups' passphrase was made a week ago, and nobody has said that it is written down. If it isn't, make a new one in Settings, under Backup. Without a passphrase nobody can open them.",
    waitsNext: "{place} is ready for your backups, but nothing goes there until somebody says that its passphrase is written down. That is in Settings, under Backup.",
    kept: "What you had me forget of your agents' records is still in older backups in {place}. I can't delete it there.",
  },
};
export function troubleWords(why: BackupWhy, place: BackupPlace, days: number, lang: LangTag): string {
  const w = words(WORDS, lang);
  const said: Record<string, string> = w.why;
  return fill(w.line, { n: String(days), why: fill(said[why === "not_there" && place.kind === "disk" ? "disk" : why] ?? said.failed!, { place: place.name }) });
}

/** Somebody made a new passphrase or chose another place: said once, so nobody else can do it unseen. */
export function toldWords(t: NonNullable<BackupSaid["tell"]>, lang: LangTag): string {
  const w = words(WORDS, lang);
  return t.what === "passphrase" ? w.passphrase : fill(w.place, { place: t.place, was: t.was });
}
const someWords = (line: "skipped" | "away", s: Some, lang: LangTag): string => {
  const w = words(WORDS, lang);
  const names = [...new Set(s.some.map((p) => (p.startsWith("saved/") ? w.saved : p)))].slice(0, 3);
  return fill(w[line], { n: String(s.n), names: names.join(lang.startsWith("zh") ? "、" : ", ") + (s.n > names.length ? "…" : "") });
};
export const skippedWords = (s: Some, lang: LangTag): string => someWords("skipped", s, lang);
export const awayWords = (s: Some, lang: LangTag): string => someWords("away", s, lang);
/** `next`: a new place that waits for it. */
export const waitsWords = (next: BackupPlace | undefined, lang: LangTag): string => ((w) => (next ? fill(w.waitsNext, { place: next.name }) : w.waits))(words(WORDS, lang));
export const keptWords = (place: BackupPlace, lang: LangTag): string => fill(words(WORDS, lang).kept, { place: place.name });

export interface BackupDoorInput {
  dataDir: string;
  gate(): Gate | undefined;
  start: StartJob;
  /** A move is on its way: nothing is made meanwhile. */
  frozen(): boolean;
  quiet(): Quiet | null;
  zone(): string;
  clock?: Clock;
  /** The partner says one line, when there is room for one. False: not now. */
  say(text: (lang: LangTag) => string): boolean;
  env?: Record<string, string | undefined>;
  platform?: string;
  places?: Omit<PlacesInput, "dataDir">;
  /** How long a new passphrase may take. */
  giveUpMs?: number;
}
export interface BackupDoor {
  /** Undefined: not a backup's. */
  handle(req: Request, peer: string | undefined): Promise<Response> | undefined;
  /** What this computer has, by name. */
  offers(): Promise<PlaceOffer[]>;
  /** Stops what is being made now: a move begins. The next time it goes on. */
  rest(): void;
  stop(): void;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export function offersOf(dataDir: string, o: Omit<PlacesInput, "dataDir"> = {}): { offers(): Promise<PlaceOffer[]>; known(): Found[] } {
  let had: { at: number; found: Promise<Found[]> } | undefined;
  let known: Found[] = [];
  return {
    async offers() {
      if (!had || Date.now() - had.at > 5000) had = { at: Date.now(), found: findPlaces({ ...o, dataDir }) };
      return (known = await had.found).map(offerOf);
    },
    known: () => known,
  };
}
/** The place as it is said while it is being looked at. */
export function guess(pick: PlacePick, known: Found[]): BackupPlace {
  if ("bucket" in pick) return { kind: "bucket", name: pick.bucket.bucket, at: pick.bucket.address };
  if ("folder" in pick) return { kind: "folder", name: basename(pick.folder) || pick.folder, at: pick.folder };
  const f = known.find((k) => k.id === pick.offer);
  return f ? { kind: f.kind, name: f.name, ...(f.app ? { app: f.app } : {}), ...(f.account ? { account: f.account } : {}), at: f.path } : { kind: "folder", name: "?", at: "" };
}
/** A pick as it came from outside; undefined: not one. */
export function pickOf(x: unknown): PlacePick | undefined {
  if (!x || typeof x !== "object") return undefined;
  const p = x as Record<string, unknown>;
  const text = (v: unknown, max = 1024): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
  if (text(p.offer)) return { offer: p.offer };
  if (text(p.folder, 4096)) return { folder: p.folder };
  const b = p.bucket as Record<string, unknown> | undefined;
  if (b && typeof b === "object" && [b.address, b.bucket, b.id, b.secret].every((v) => typeof v === "string" && v.length <= 1024) && (b.region === undefined || text(b.region, 100))) return { bucket: { address: b.address as string, bucket: b.bucket as string, id: b.id as string, secret: b.secret as string, ...(b.region ? { region: b.region as string } : {}) } };
  return undefined;
}
export const mayAsk = (pick: PlacePick, since: number, platform: string = process.platform) => platform === "darwin" && !("bucket" in pick) && Date.now() - since > 4000;

export function createBackupDoor(o: BackupDoorInput): BackupDoor {
  const { dataDir } = o;
  const clock = o.clock ?? realClock;
  const env = o.env ?? process.env;
  const places = offersOf(dataDir, o.places);
  let checking: { job: Running<{ do: "use"; pick: PlacePick }>; pick: PlacePick; place: BackupPlace; since: number; quiet: number } | undefined;
  interface Making {
    job: Running<{ do: "run" }>;
    going?: Going;
    /** For how long it has said nothing, while this computer was awake. */
    quiet: number;
  }
  let running: Making | undefined;
  let shown: { passphrase: string; who: string; anew: boolean } | undefined;
  /** Who was shown one that isn't it any more, and hasn't looked since. */
  const stale = new Set<string>();
  function unshow(): void {
    if (shown) stale.add(shown.who);
    shown = undefined;
  }
  function show(passphrase: string, who: string, anew: boolean): void {
    unshow();
    stale.delete(who);
    shown = { passphrase, who, anew };
    handOver(dataDir);
  }
  let broke: BackupView["broke"];
  let stopped = false;
  /** The place that was just refused as another Ducter's: `beside` means that one. */
  let pending: { pick: PlacePick; fresh: boolean } | undefined;
  let notBefore = 0;
  /** A failure is kept here too: with this computer's disk full its file can't be. */
  let kept: BackupStatus | undefined;
  const status = (): BackupStatus => {
    const s = readStatus(dataDir);
    return kept && (s.tried ?? "") < kept.tried! ? { ...s, tried: kept.tried!, trouble: kept.trouble! } : s;
  };
  function failed(why: BackupWhy): void {
    kept = troubled(status(), why, clock.now());
    try {
      writeStatus(dataDir, kept);
    } catch (e) {
      console.warn("[backup]", (e as Error).message);
    }
  }

  const may = () => !stopped && !o.frozen() && moveStand(dataDir) === "home" && !sending(dataDir);

  async function view(who: string): Promise<BackupView> {
    const next = readNext(dataDir);
    const c = readConfig(dataDir);
    const said = broke ? { broke } : {};
    const words = shown?.who === who ? { passphrase: shown.passphrase } : {};
    if (checking) return { backup: { at: "checking", place: checking.place, ...(mayAsk(checking.pick, checking.since, o.platform) ? { asks: true } : {}), ...(c?.on ? { was: c.on.place } : {}) }, ...said };
    if (next) return { backup: { at: "passphrase", place: next.place, ...words, fresh: true, ...(c?.on ? { was: c.on.place } : {}) }, ...said };
    if (!c?.on) return { backup: { at: "off", offers: await places.offers(), ...(c?.left ? { left: { place: c.left.place, ...(c.left.last ? { last: c.left.last } : {}) } } : {}) }, ...said };
    const place = c.on.place;
    const s = status();
    if (!c.written) return { backup: { at: "passphrase", place, ...words, ...((shown ? shown.anew : s.last) ? { anew: true } : {}) }, ...said };
    const more = { ...(running ? { going: running.going ?? { done: 0, size: 0 } } : {}), ...(s.trouble ? { trouble: { why: s.trouble.why, since: s.trouble.since, ...(s.trouble.days.length >= TOO_LONG ? { long: true } : {}) } } : {}) };
    const offers = await places.offers();
    const flaws = flawsOf(s, clock.now());
    return { backup: s.last ? { at: "on", place, last: { at: s.last.at, sent: s.last.sent }, ...more, offers, ...(flaws ? { flaws } : {}) } : { at: "first", place, ...more, offers }, ...said };
  }

  function make(): void {
    if (running || !may() || !readConfig(dataDir)?.on) return;
    const before = readStatus(dataDir).tried;
    const mine = { quiet: 0 } as Making;
    try {
      mine.job = o.start(dataDir, { do: "run" }, (s) => ((mine.quiet = 0), s.alive || (mine.going = { done: s.done, size: s.size })));
    } catch (e) {
      console.warn("[backup]", (e as Error).message);
      return failed("failed");
    }
    running = mine;
    void mine.job.end.then((r) => {
      if (running !== mine) return; // stopped from here
      running = undefined;
      // One that ends without a word, or couldn't write its own, has failed all the same.
      if (!r) failed("failed");
      else if (!r.ok && "quiet" in r) notBefore = clock.now() + BUSY;
      else if (!r.ok && readStatus(dataDir).tried === before) failed(r.why);
    });
  }
  function rest(): void {
    running?.job.kill();
    running = undefined;
  }

  async function use(pick: PlacePick, beside: boolean, fresh: boolean, who: string): Promise<void> {
    checking?.job.kill();
    await places.offers();
    const mine = { pick, place: guess(pick, places.known()), since: Date.now(), quiet: 0 } as NonNullable<typeof checking>;
    const job = (mine.job = o.start(dataDir, { do: "use", pick, ...(beside ? { beside } : {}), ...(fresh ? { fresh } : {}) }, () => void (mine.quiet = 0)));
    checking = mine;
    pending = undefined;
    const on = Boolean(readConfig(dataDir)?.on);
    rest(); // it would write its own end over the new beginning
    const ended = job.end.then((r) => {
      if (checking !== mine) return;
      checking = undefined;
      if (r && !r.ok && r.why === "another") pending = { pick, fresh };
      if (!r?.ok) broke = { why: r?.why ?? "failed", place: mine.place, ...(r?.last ? { last: r.last } : {}) };
      else if (r.passphrase) show(r.passphrase, who, false);
      else if (!on) unshow();
      make();
    });
    await Promise.race([ended, Bun.sleep(1500)]); // most answer at once, and that is this answer
  }

  /** The place there is, as a pick: to begin beside somebody who came to it since. */
  function thisPlace(): PlacePick | undefined {
    const c = readConfig(dataDir);
    if (!c?.on || status().trouble?.why !== "another") return undefined;
    const w = c.on.where;
    if ("root" in w) return { folder: dirname(w.root) };
    const k = readKeys(dataDir);
    return { bucket: { address: w.bucket.endpoint, bucket: w.bucket.bucket, region: w.bucket.region, id: k[BUCKET_ID] ?? "", secret: k[BUCKET_SECRET] ?? "" } };
  }

  async function act(v: BackupVerb, who: string): Promise<Response> {
    broke = undefined;
    switch (v.do) {
      case "use": {
        const again = v.place === undefined && v.beside === true;
        const pick = again ? (pending?.pick ?? thisPlace()) : pickOf(v.place);
        const fresh = again ? Boolean(pending?.fresh) : v.place !== undefined && v.fresh === true;
        if (!pick) return json({ error: "bad_request" }, 400);
        if (!may()) broke = { why: "failed" };
        else if ("folder" in pick && !isAbsolute(pick.folder)) broke = { why: "bad_place", place: guess(pick, []) };
        else await use(pick, v.beside === true, fresh, who);
        break;
      }
      case "cancel":
        checking?.job.kill();
        checking = undefined;
        if (readNext(dataDir)) dropNext(dataDir), unshow();
        make();
        break;
      case "written": {
        // Another device can say it, and this one after a restart. Not of one that nobody ever got, nor who still has an older one on their screen.
        const waits = readNext(dataDir)?.place ?? readConfig(dataDir)?.on?.place;
        if (stale.delete(who)) break;
        if (!wasHanded(dataDir)) {
          if (waits && !readConfig(dataDir)?.written) broke = { why: "failed", place: waits };
          break;
        }
        const change = Boolean(readNext(dataDir));
        if (change) rest(); // a night to the old place would say its end of the new one
        // The one before opens nothing any more from here on; if the place isn't there now, the next night takes it out.
        if (confirmLock(dataDir) && may())
          try {
            void o.start(dataDir, { do: "settle" }, () => {}).end;
          } catch {}
        unshow();
        if (change) make();
        break;
      }
      case "new_passphrase": {
        const next = readNext(dataDir);
        const c = readConfig(dataDir);
        const place = next?.place ?? c?.on?.place;
        if (!place || checking || !may()) break;
        const anew = !next && Boolean(readStatus(dataDir).last);
        // Killed half way, the one on the screen may be the one that opens nothing.
        if (next || !(c!.written || c!.before)) unshow();
        const job = o.start(dataDir, { do: "relock" }, () => {});
        // Given up on, it is stopped: a passphrase nobody was shown must not come to be later.
        let r = await Promise.race([job.end, Bun.sleep(o.giveUpMs ?? 50_000).then(() => job.kill())]);
        if (!r) r = await Promise.race([job.end, Bun.sleep(1000).then(() => undefined)]);
        if (!r?.ok) dropNewLock(dataDir);
        if (r?.ok) show(r.passphrase, who, anew);
        else broke = { why: r?.why ?? "unreachable", place };
        break;
      }
      case "now":
        if (!checking) make();
        break;
      case "stop":
        checking?.job.kill();
        checking = undefined;
        rest();
        unshow();
        if (may()) stopBackups(dataDir);
        break;
      default:
        return json({ error: "bad_request" }, 400);
    }
    return json(await view(who));
  }

  async function door(req: Request, peer: string | undefined): Promise<Response> {
    const local = isLocalRequest(req, peer) && env.DUCTER_LOCAL_TRUST !== "off";
    const device = local ? undefined : o.gate()?.deviceOf(req);
    if (local ? !sameOriginWs(req) : device?.kind !== "client") return json({ error: local ? "forbidden" : "unauthorized" }, local ? 403 : 401);
    const who = device?.id ?? "local";
    if (req.method === "GET") stale.delete(who);
    if (req.method === "GET") return json(await view(who));
    const v = req.method === "POST" ? ((await jsonWithin(req, 16_384)) as BackupVerb | undefined) : undefined;
    if (!v || typeof v !== "object" || typeof v.do !== "string") return json({ error: "bad_request" }, 400);
    return act(v, who);
  }

  // ---------- the nights ----------

  /** One thing at most, when there is room for it; each of them once for each time it begins. */
  let unsaved: BackupSaid | undefined; // the same: said, and this disk was full
  function speak(s: BackupStatus, place: BackupPlace): void {
    const save = () => (writeSaid(dataDir, unsaved!), (unsaved = undefined));
    if (unsaved) save(); // nothing is said twice: until this works, nothing more is
    const said = readSaid(dataDir);
    const long = (since: string | undefined) => Boolean(since && clock.now() - Date.parse(since) >= TOO_LONG * 24 * HOUR);
    const t = s.trouble;
    const f = s.flaws;
    const { tell } = said;
    const next = readNext(dataDir);
    const c = readConfig(dataDir);
    // Counted from when it was first seen to wait; a clock that was ahead then begins again.
    const id = next ? next.lock : c && !c.written ? (c.fresh ?? "first") : undefined;
    if (said.waits?.id !== id || (said.waits && Date.parse(said.waits.since) > clock.now())) return writeSaid(dataDir, { ...said, waits: id ? { id, since: new Date(clock.now()).toISOString() } : undefined });
    const w = said.waits;
    const now: [BackupSaid, (lang: LangTag) => string] | undefined = tell
      ? [{ ...said, tell: undefined }, (lang) => toldWords(tell, lang)]
      : t && t.days.length >= TOO_LONG && said.trouble !== t.since
        ? // Never at the first failure: a disk in a drawer is life.
          [{ ...said, trouble: t.since }, (lang) => troubleWords(t.why, place, Math.max(TOO_LONG, Math.floor((clock.now() - Date.parse(s.last?.at ?? t.since)) / (24 * HOUR))), lang)]
        : f?.away && said.away !== f.away.at
          ? [{ ...said, away: f.away.at }, (lang) => awayWords(f.away!, lang)]
          : w && !w.said && long(w.since)
            ? [{ ...said, waits: { ...w, said: true } }, (lang) => waitsWords(next?.place, lang)]
            : f?.skipped && long(f.since) && said.skipped !== f.since
              ? [{ ...said, skipped: f.since! }, (lang) => skippedWords(f.skipped!, lang)]
              : f?.kept && long(f.kept) && said.kept !== f.kept
                ? [{ ...said, kept: f.kept }, (lang) => keptWords(place, lang)]
                : undefined;
    if (!now || !o.say(now[1])) return;
    unsaved = now[0];
    save();
  }
  let ticked = Date.now();
  function tick(): void {
    if (stopped) return;
    // A computer that slept between two ticks didn't wait for anything meanwhile.
    const awake = Math.min(Date.now() - ticked, 2 * MIN);
    ticked = Date.now();
    if (checking) checking.quiet += awake;
    if (running) running.quiet += awake;
    try {
      if (checking && checking.quiet > STUCK.check) {
        const { pick, place, job } = checking;
        job.kill();
        checking = undefined;
        broke = { why: "bucket" in pick ? "unreachable" : (o.platform ?? process.platform) === "darwin" ? "not_allowed" : "not_there", place };
      }
      const c = readConfig(dataDir);
      if (c?.on) {
        if (running && running.quiet > STUCK.run) {
          rest();
          failed(c.on.place.kind === "bucket" ? "unreachable" : "not_there");
        }
        const s = status();
        if (!running && !checking && clock.now() >= notBefore && backupDue(s, clock.now(), o.quiet() ?? { ...NIGHT, tz: o.zone() })) make();
        speak(s, c.on.place);
      } else {
        const next = readNext(dataDir);
        if (next) speak({}, next.place);
      }
    } catch (e) {
      console.warn("[backup]", (e as Error).message);
    }
    timer = clock.setTimeout(tick, MIN);
    (timer as { unref?: () => void }).unref?.();
  }
  let timer: unknown = clock.setTimeout(tick, 20_000); // after the start, not in it
  (timer as { unref?: () => void }).unref?.();

  return {
    handle: (req, peer) => (new URL(req.url).pathname === BACKUP_PATH ? door(req, peer) : undefined),
    offers: places.offers,
    rest,
    stop() {
      stopped = true;
      clock.clearTimeout(timer);
      checking?.job.kill();
      checking = undefined;
      rest();
    },
  };
}
