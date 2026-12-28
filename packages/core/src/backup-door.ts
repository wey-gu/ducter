// D1212 (design/backup.md): `/backup` on a running Ducter (packages/protocol/src/backup.ts), and the nights. It shows
// where backups stand, asks for the next step, and starts the process that does it (backup-job.ts); what is true is only
// in backup-home.ts's files. The one thing kept here alone is a passphrase that was just made.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { fill, type LangTag, words } from "@ducter/protocol";
import { BACKUP_PATH, type BackupPlace, type BackupVerb, type BackupView, type BackupWhy, type Going, type PlaceOffer, type PlacePick } from "@ducter/protocol/src/backup.ts";
import { isLocalRequest, sameOriginWs, type Gate } from "./auth.ts";
import { BACKUP_WORK, type BackupStatus, noteTrouble, readConfig, readStatus, stopBackups, TOO_LONG, writeConfig } from "./backup-home.ts";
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
/** A job that says nothing for this long is stuck in a disk or a question nobody answers. */
const STUCK = { run: 20 * MIN, check: 3 * MIN };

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
      full: "{place} 满了",
      clock: "这台电脑的时间不对，{place} 不收",
      not_allowed: "这台电脑不让我进 {place}",
      another: "{place} 里现在是另一个 Ducter 的备份",
      newer: "{place} 里有更新版本的 Ducter 做的备份，要先更新",
      failed: "往 {place} 放东西时出了错",
    },
  },
  en: {
    line: "I haven't managed a backup for {n} days: {why}.",
    why: {
      unreachable: "I can't reach {place}",
      not_there: "I can't find {place}",
      disk: "the disk isn't plugged in",
      key_refused: "{place} no longer takes the key",
      no_bucket: "the bucket {place} isn't there any more",
      full: "{place} is full",
      clock: "this computer's clock is wrong, so {place} refuses it",
      not_allowed: "this computer doesn't let me into {place}",
      another: "{place} now holds another Ducter's backups",
      newer: "{place} has backups made by a newer Ducter, so this one has to be updated first",
      failed: "something went wrong while putting it in {place}",
    },
  },
};
export function troubleWords(why: BackupWhy, place: BackupPlace, days: number, lang: LangTag): string {
  const w = words(WORDS, lang);
  const said: Record<string, string> = w.why;
  return fill(w.line, { n: String(days), why: fill(said[why === "not_there" && place.kind === "disk" ? "disk" : why] ?? said.failed!, { place: place.name }) });
}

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
  let checking: { job: Running<{ do: "use"; pick: PlacePick }>; pick: PlacePick; place: BackupPlace; since: number } | undefined;
  interface Making {
    job: Running<{ do: "run" }>;
    going?: Going;
    /** When it last said something. */
    heard: number;
  }
  let running: Making | undefined;
  let shown: { passphrase: string; who: string; anew: boolean } | undefined;
  let broke: BackupView["broke"];
  let stopped = false;

  const may = () => !stopped && !o.frozen() && moveStand(dataDir) === "home" && !sending(dataDir);

  async function view(who: string): Promise<BackupView> {
    const c = readConfig(dataDir);
    const said = broke ? { broke } : {};
    if (checking) return { backup: { at: "checking", place: checking.place, ...(mayAsk(checking.pick, checking.since, o.platform) ? { asks: true } : {}), ...(c?.on ? { was: c.on.place } : {}) }, ...said };
    if (!c?.on) return { backup: { at: "off", offers: await places.offers(), ...(c?.left ? { left: { place: c.left.place, ...(c.left.last ? { last: c.left.last } : {}) } } : {}) }, ...said };
    const place = c.on.place;
    const s = readStatus(dataDir);
    if (!c.written) return { backup: { at: "passphrase", place, ...(shown?.who === who ? { passphrase: shown.passphrase } : {}), ...((shown ? shown.anew : s.last) ? { anew: true } : {}) }, ...said };
    const more = { ...(running?.going ? { going: running.going } : {}), ...(s.trouble ? { trouble: { why: s.trouble.why, since: s.trouble.since, ...(s.trouble.days.length >= TOO_LONG ? { long: true } : {}) } } : {}) };
    return { backup: s.last ? { at: "on", place, last: { at: s.last.at, sent: s.last.sent }, ...more } : { at: "first", place, ...more }, ...said };
  }

  function make(): void {
    if (running || !may() || !readConfig(dataDir)?.on) return;
    const mine: Making = { heard: Date.now(), job: o.start(dataDir, { do: "run" }, (s) => ((mine.going = { done: s.done, size: s.size }), (mine.heard = Date.now()))) };
    running = mine;
    void mine.job.end.then(() => {
      if (running === mine) running = undefined;
    });
  }
  function rest(): void {
    running?.job.kill();
    running = undefined;
  }

  async function use(pick: PlacePick, beside: boolean, who: string): Promise<void> {
    checking?.job.kill();
    await places.offers();
    const job = o.start(dataDir, { do: "use", pick, ...(beside ? { beside } : {}) }, () => {});
    const mine = (checking = { job, pick, place: guess(pick, places.known()), since: Date.now() });
    const on = Boolean(readConfig(dataDir)?.on);
    rest(); // it would write its own end over the new beginning
    const ended = job.end.then((r) => {
      if (checking !== mine) return;
      checking = undefined;
      if (!r?.ok) broke = { why: r?.why ?? "failed", place: mine.place, ...(r?.last ? { last: r.last } : {}) };
      else shown = r.passphrase ? { passphrase: r.passphrase, who, anew: false } : on ? shown : undefined;
      make();
    });
    await Promise.race([ended, Bun.sleep(1500)]); // most answer at once, and that is this answer
  }

  async function act(v: BackupVerb, who: string): Promise<Response> {
    broke = undefined;
    switch (v.do) {
      case "use": {
        const pick = pickOf(v.place);
        if (!pick) return json({ error: "bad_request" }, 400);
        if (!may()) broke = { why: "failed" };
        else if ("folder" in pick && !isAbsolute(pick.folder)) broke = { why: "bad_place", place: guess(pick, []) };
        else await use(pick, v.beside === true, who);
        break;
      }
      case "cancel":
        checking?.job.kill();
        checking = undefined;
        make();
        break;
      case "written": {
        const c = readConfig(dataDir);
        if (c?.on && !c.written) writeConfig(dataDir, { ...c, written: true });
        shown = undefined;
        break;
      }
      case "new_passphrase": {
        const c = readConfig(dataDir);
        if (!c?.on || checking || !may()) break;
        const anew = Boolean(readStatus(dataDir).last);
        const r = await Promise.race([o.start(dataDir, { do: "relock" }, () => {}).end, Bun.sleep(50_000).then(() => undefined)]);
        if (r?.ok) shown = { passphrase: r.passphrase, who, anew };
        else broke = { why: r?.why ?? "unreachable", place: c.on.place };
        break;
      }
      case "now":
        if (!checking) make();
        break;
      case "stop":
        checking?.job.kill();
        checking = undefined;
        rest();
        shown = undefined;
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
    if (req.method === "GET") return json(await view(who));
    const v = req.method === "POST" ? ((await jsonWithin(req, 16_384)) as BackupVerb | undefined) : undefined;
    if (!v || typeof v !== "object" || typeof v.do !== "string") return json({ error: "bad_request" }, 400);
    return act(v, who);
  }

  // ---------- the nights ----------

  const saidFile = join(dataDir, BACKUP_WORK, "said.json");
  const saidOf = () => (existsSync(saidFile) ? readFileSync(saidFile, "utf8") : "");
  function tick(): void {
    if (stopped) return;
    try {
      if (checking && Date.now() - checking.since > STUCK.check) {
        const { pick, place, job } = checking;
        job.kill();
        checking = undefined;
        broke = { why: "bucket" in pick ? "unreachable" : (o.platform ?? process.platform) === "darwin" ? "not_allowed" : "not_there", place };
      }
      const c = readConfig(dataDir);
      if (c?.on) {
        if (running && Date.now() - running.heard > STUCK.run) {
          rest();
          noteTrouble(dataDir, c.on.place.kind === "bucket" ? "unreachable" : "not_there", clock.now());
        }
        const s = readStatus(dataDir);
        if (!running && !checking && backupDue(s, clock.now(), o.quiet() ?? { ...NIGHT, tz: o.zone() })) make();
        // Once for each time it stops working, and never at the first failure: a disk in a drawer is life.
        const t = s.trouble;
        if (t && t.days.length >= TOO_LONG && saidOf() !== t.since) {
          const from = Date.parse(s.last?.at ?? t.since);
          const days = Math.max(TOO_LONG, Math.floor((clock.now() - from) / (24 * HOUR)));
          if (o.say((lang) => troubleWords(t.why, c.on!.place, days, lang))) mkdirSync(join(dataDir, BACKUP_WORK), { recursive: true, mode: 0o700 }), writeFileSync(saidFile, t.since);
        }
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
