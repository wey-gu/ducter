// D1212 (design/backup.md): `ducter backup`, for a server, a container, or a hand that is in a terminal anyway.
//   ducter backup                      where backups stand, and the places this computer has
//   ducter backup to <place>           Google Drive, a disk by its name, a folder's path; or <address> <bucket>, and its region when the store doesn't say it
//   ducter backup now | passphrase | stop
//   ducter backup restore <place>      the latest one, or --at 2026-12-01
//   ducter backup job                  (hidden) one job of a running Ducter, in a process of its own (backup-job.ts)
// A Ducter that runs here is asked through its own door, as a page would; with none running the same jobs are
// started from here. Keys and passphrases come typed, or as lines on stdin: never as an argument.
import { existsSync, writeSync } from "node:fs";
import { resolve } from "node:path";
import { BACKUP_PATH, type BackupPlace, type BackupVerb, type BackupView, type BackupWhy, type Going, type Missing, type PlaceOffer, type PlacePick, type Some } from "@ducter/protocol/src/backup.ts";
import type { BackupDay, MoveView } from "@ducter/protocol/src/arrive.ts";
import { offersOf, pickOf } from "@ducter/core/src/backup-door.ts";
import { type EngineOpts, confirmLock, flawsOf, handOver, readConfig, readNext, readStatus, stopBackups } from "@ducter/core/src/backup-home.ts";
import { jobStarter, serveJob, type StartJob } from "@ducter/core/src/backup-job.ts";
import type { PlacesInput } from "@ducter/core/src/backup-places.ts";
import { incomingStand, isNewHome, moveStand } from "@ducter/core/src/move-state.ts";
import type { MsgKey, T } from "./i18n.ts";
import { askDoor } from "./move-host.ts";
import { human, isHome, readHidden } from "./move.ts";

export interface BackupCtx {
  t: T;
  dataDir: string;
  port: number;
  json: boolean;
  rest: string[];
  /** How this program is started again. */
  self: string[];
  /** restore --at <day>. */
  at?: string;
  /** to … --beside: next to another Ducter's. */
  beside?: boolean;
  /** to … --new-passphrase: a key of its own, for when somebody else may have the one there is. */
  fresh?: boolean;
  /** Whether a Ducter answers on the port and it is this folder's. */
  running(): Promise<boolean>;
  /** The one question after a restore, and the start (`ducter move --other-is-gone`). */
  start(): Promise<number | "running">;
  /** restore --other-is-gone. */
  otherGone?: boolean;
  redo?: EngineOpts["redo"];
  /** Test seams. */
  print?: (s: string) => void;
  stdin?: () => Promise<string>;
  tty?: boolean;
  places?: Omit<PlacesInput, "dataDir">;
  job?: StartJob;
}

const WHYS = new Set<BackupWhy>(["unreachable", "not_there", "key_refused", "no_bucket", "region", "full", "clock", "not_allowed", "another", "newer", "passphrase", "nothing", "damaged", "bad_place", "no_space", "failed"]);
export const whyWords = (why: string, place: string, t: T) => t(`backup.why.${WHYS.has(why as BackupWhy) ? why : "failed"}` as MsgKey, { place });

export async function cmdBackup(c: BackupCtx): Promise<number | "running"> {
  const [verb = "status", ...rest] = c.rest;
  if (verb === "job") return serveJob(c.dataDir, c.redo ? { redo: c.redo } : {});
  const { t, dataDir } = c;
  const print = c.print ?? ((s: string) => console.log(s));
  const tty = c.tty ?? Boolean(process.stdout.isTTY && process.stdin.isTTY);
  const fail = (error: string, words: string): number => (print(c.json ? JSON.stringify({ ok: false, error }) : words), 1);
  const usage = () => (print(t("backup.usage")), 2);
  const startJob = c.job ?? jobStarter(c.self, c.places ? { places: c.places } : {});
  let typed: string[] | undefined;
  /** The next line that was piped in, or typed at the prompt. */
  const line = async (prompt: string, hidden: boolean): Promise<string> => {
    if (!tty || c.stdin) return ((typed ??= (await (c.stdin ?? (() => Bun.stdin.text()))()).split(/\r?\n/)).shift() ?? "").trim();
    if (hidden) return (await readHidden(prompt)).trim();
    const { createInterface } = await import("node:readline/promises");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      // An input that ends, or Ctrl-C, answers nothing.
      return (await Promise.race([rl.question(prompt), new Promise<never>((_, no) => rl.once("close", () => no(new Error("no answer"))))])).trim();
    } finally {
      rl.close();
    }
  };
  let shown = "";
  const progress = (g: Going | undefined, last = false) => {
    if (!tty || c.json) return;
    if (g && g.size > 0) process.stdout.write(`\r\x1b[K${(shown = t("backup.going", { done: human(g.done), size: human(g.size) }))}`);
    if (last && shown) process.stdout.write("\r\x1b[K"), (shown = "");
  };
  const place = (words: string[]) => findPick(words, c, line);
  /** Did it get to whoever asked? A line that broke meanwhile (ssh) takes nothing any more. */
  const gave = (words: string): boolean => {
    if (c.print) return c.print(words), true;
    try {
      const b = Buffer.from(`${words}\n`);
      for (let at = 0; at < b.length; )
        try {
          at += writeSync(1, b, at);
        } catch (e) {
          if ((e as { code?: string }).code !== "EAGAIN") throw e;
          Bun.sleepSync(5); // whoever reads it is slow
        }
      return true;
    } catch {
      return false;
    }
  };
  /** A person says they have it; a program has it once it was handed over. Anything else leaves it unconfirmed, and the one before goes on opening everything. */
  const has = async (given: boolean): Promise<boolean> => given && (handOver(dataDir), true) && (!tty || c.json || (await line(t("backup.passphrase.written"), false).then((x) => x !== undefined, () => false)));

  // ---------- back ----------

  if (verb === "restore") {
    if (!rest.length) return usage();
    const waits = incomingStand(dataDir);
    if (waits) return fail(waits, t(waits === "received" ? "backup.restore.waiting" : "backup.restore.arrived"));
    if (moveStand(dataDir) === "held" || (moveStand(dataDir) === "home" && !isNewHome(dataDir))) return fail("not_empty", t("backup.restore.notEmpty", { dir: dataDir }));
    const pick = await place(rest);
    if (!pick) return fail("bad_place", t("backup.noPlace", { place: rest.join(" ") }));
    const passphrase = await line(t("backup.passphrase.ask"), true);
    if (!passphrase) return fail("passphrase", t("backup.passphrase.none"));
    const name = nameOf(pick, rest);
    const lacks = (b: BackupDay) => [b.without && t("backup.restore.lacks.files", { n: String(b.without) }), b.missing && t("backup.restore.lacks.entries", { n: String(b.missing) })].map((x) => (x ? `  ${x}` : "")).join("");
    const chosen = async (all: BackupDay[], from: string): Promise<BackupDay | undefined> => {
      if (c.at) return all.find((b) => local(b.at).startsWith(c.at!)); // the day as it was here, which is how each is shown
      if (!tty || c.json || all.length < 2) return all[0];
      print(t("backup.restore.found", { computer: from }));
      all.forEach((b, i) => print(`  ${i + 1}  ${local(b.at)}  ${human(b.bytes)}${lacks(b)}`));
      const n = await line(t("backup.restore.which"), false);
      return n ? all[Number(n) - 1] : all[0];
    };
    /** Several folders there: whose is meant, only the person knows. */
    const whichOf = async <F extends { from: string; backups: BackupDay[] }>(all: F[], at: (f: F) => string): Promise<F | undefined> => {
      if (all.length < 2) return all[0];
      const said = all.map((f, i) => `  ${i + 1}  ${t("backup.restore.folder", { computer: f.from, time: local(f.backups[0]!.at), at: at(f) })}`);
      if (tty && !c.json) {
        print([t("backup.restore.folders"), ...said].join("\n"));
        const n = await line(t("backup.restore.which"), false);
        return n ? all[Number(n) - 1] : all[0];
      }
      if (!c.json) print([t("backup.restore.folders"), ...said, t("backup.restore.byPath")].join("\n"));
      return all[0];
    };
    const newer = (unread: string | undefined) => unread && !c.json && print(t("backup.restore.unread", { time: local(unread) }));
    const ended = async (asOf: string, from: string, without?: Some, missing?: Missing[]): Promise<number | "running"> => {
      progress(undefined, true);
      print(c.json ? JSON.stringify({ ok: true, dataDir, at: asOf, from, ...(without ? { without } : {}), ...(missing ? { missing } : {}) }) : t("backup.restore.done", { computer: from, time: local(asOf) }));
      if (!c.json) for (const m of missing ?? []) print(t(m.from ? "backup.restore.missing" : "backup.restore.missingFirst", { n: String(m.entries), place: name, from: m.from ? local(m.from) : "", to: local(m.to) }));
      if (without && !c.json) print(t("backup.restore.without", { n: String(without.n), names: namesOf(without) }));
      if (c.otherGone) return c.start();
      if (!c.json) print(t("backup.restore.next"));
      return 0;
    };
    if (!(await c.running())) {
      const r = await startJob(dataDir, { do: "look", pick, passphrase }, () => {}).end;
      if (!r?.ok) return fail(r?.why ?? "failed", whyWords(r?.why ?? "failed", name, t));
      const one = await whichOf([r, ...(r.more ?? [])], (f) => f.at.place.at);
      if (!one) return usage();
      newer(one.unread);
      const day = await chosen(one.backups, one.from);
      if (!day) return fail("no_such_day", t("backup.restore.noDay", { days: one.backups.map((b) => local(b.at)).join("\n  ") }));
      const b = await startJob(dataDir, { do: "bring", at: one.at, passphrase, id: day.id }, (s) => progress(s)).end;
      if (b?.ok) return ended(b.at, one.from, b.without, b.missing);
      progress(undefined, true);
      if (b?.why === "no_space") return fail("no_space", t("backup.restore.noSpace", { size: human(b.need ?? 0), free: human(b.free ?? 0) }));
      if (b?.why === "busy") return fail("busy", t("backup.restore.busy"));
      return fail(b?.why ?? "failed", b?.why === "not_empty" ? t("backup.restore.notEmpty", { dir: dataDir }) : whyWords(b?.why ?? "failed", name, t));
    }
    // One runs here with nothing in it yet (a new server, a container): it does the receiving.
    const wait = async (v: MoveView | undefined, while_: string[]): Promise<MoveView | undefined> => {
      for (let quiet = 0; ; await Bun.sleep(300), v = await askDoor(c.port)) {
        const a = v?.arriving;
        if (!v ? ++quiet > 100 : !a || !while_.includes(a.at)) return v;
        if (a?.at === "receiving") progress({ done: a.got, size: a.size });
      }
    };
    const said = (v: MoveView | undefined) => {
      progress(undefined, true);
      const b = v?.broke;
      if (b?.why === "no_space") return fail("no_space", t("backup.restore.noSpace", { size: human(b.need ?? 0), free: human(b.free ?? 0) }));
      return fail(b?.why ?? "failed", whyWords(b?.why ?? "failed", name, t));
    };
    let v = await wait(await askDoor(c.port, { do: "look", place: pick, passphrase }), ["looking"]);
    const found = v?.arriving;
    if (found?.at !== "found") return said(v);
    const one = await whichOf([found, ...(found.more ?? [])], (f) => f.place.at);
    if (!one) return usage();
    newer(one.unread);
    const day = await chosen(one.backups, one.from);
    if (!day) return fail("no_such_day", t("backup.restore.noDay", { days: one.backups.map((b) => local(b.at)).join("\n  ") }));
    v = await wait(await askDoor(c.port, { do: "bring", id: day.id }), ["receiving", "checking"]);
    return v?.arriving?.at === "received" ? ended(day.at, one.from, v.arriving.without, v.arriving.missing) : said(v);
  }

  // ---------- there ----------

  if (!isHome(dataDir) || moveStand(dataDir) !== "home") return fail("no_home", t("move.noHome", { dir: dataDir }));
  const running = await c.running();
  const door = async (v?: BackupVerb): Promise<BackupView | undefined> => {
    try {
      const r = await fetch(`http://127.0.0.1:${c.port}${BACKUP_PATH}`, { ...(v ? { method: "POST", body: JSON.stringify(v), headers: { "content-type": "application/json" } } : {}), signal: AbortSignal.timeout(60_000) });
      return r.ok ? ((await r.json()) as BackupView) : undefined;
    } catch {
      return undefined;
    }
  };
  const silent = () => fail("no_answer", t("backup.noAnswer"));
  const passphraseSaid = (at: BackupPlace, passphrase: string | undefined, next?: boolean) => {
    if (c.json) return gave(JSON.stringify({ ok: true, place: at, ...(passphrase ? { passphrase } : {}) }));
    print(t(next ? "backup.next" : "backup.set", { place: at.name, at: at.at }));
    if (at.here) print(t("backup.here"));
    return !passphrase || gave(`\n  ${passphrase}\n\n${t("backup.passphrase.keep")}`);
  };
  /** Not said to be written down: what holds now, and what to do. */
  const unwritten = () => {
    const next = readNext(dataDir);
    if (!next) return t(readConfig(dataDir)?.before ? "backup.unwritten.before" : "backup.unwritten");
    return t("backup.unwritten.next", { place: next.place.name });
  };

  switch (verb) {
    case "status": {
      const next = readNext(dataDir);
      const s = readStatus(dataDir);
      const on = readConfig(dataDir)?.on;
      const going = running ? await door() : undefined;
      const flaws = flawsOf(s, Date.now());
      const open = Boolean(next || (on && !readConfig(dataDir)!.written));
      const g = going && (going.backup.at === "first" || going.backup.at === "on") ? going.backup.going : undefined;
      if (c.json) {
        print(JSON.stringify({ ok: true, on: Boolean(on), ...(on ? { place: on.place } : {}), ...(open ? { unconfirmed: true } : {}), ...(next ? { next: next.place } : {}), ...(s.last ? { last: { at: s.last.at, sent: s.last.sent } } : {}), ...(s.trouble ? { trouble: { why: s.trouble.why, since: s.trouble.since } } : {}), ...(g ? { going: g } : {}), ...(flaws ? { flaws } : {}) }, null, 2));
        return s.trouble || open ? 1 : 0;
      }
      if (!on) {
        print(t("backup.off"));
        if (next) return print(unwritten()), 1;
        const offers = await offersOf(dataDir, c.places).offers();
        if (offers.length) print(t("backup.offers", { places: offers.map((o) => `  ducter backup to "${o.account ? `${o.name} ${o.account}` : o.name}"`).join("\n") }));
        print(t("backup.how"));
        return 0;
      }
      print(t("backup.on", { place: on.place.name, at: on.place.at }));
      if (open) print(unwritten());
      print(s.last ? t("backup.last", { time: local(s.last.at), sent: human(s.last.sent) }) : t("backup.none"));
      if (g) print(t("backup.going", { done: human(g.done), size: human(g.size) }));
      if (s.trouble) print(t("backup.trouble", { why: whyWords(s.trouble.why, on.place.name, t), time: local(s.trouble.since) }));
      if (flaws?.skipped) print(t("backup.flaw.skipped", { n: String(flaws.skipped.n), names: namesOf(flaws.skipped) }));
      if (flaws?.lost) print(t("backup.flaw.lost", { n: String(flaws.lost.n), names: namesOf(flaws.lost), place: on.place.name }));
      if (flaws?.gone) print(t("backup.flaw.gone", { times: flaws.gone.map(local).join(", "), place: on.place.name }));
      if (flaws?.again) print(t("backup.flaw.again", { n: String((flaws.again.files?.n ?? 0) + (flaws.again.backups?.length ?? 0)), place: on.place.name }));
      if (flaws?.kept) print(t("backup.flaw.kept", { place: on.place.name }));
      if (!running) print(t("backup.notRunning"));
      return s.trouble || open ? 1 : 0;
    }
    case "to": {
      if (!rest.length) return usage();
      const pick = await place(rest);
      if (!pick) return fail("bad_place", t("backup.noPlace", { place: rest.join(" ") }));
      const name = nameOf(pick, rest);
      const no = (why: BackupWhy) => fail(why, why === "another" ? t("backup.another") : whyWords(why, name, t));
      if (running) {
        let v = await door({ do: "use", place: pick, ...(c.beside ? { beside: true } : {}), ...(c.fresh ? { fresh: true } : {}) });
        for (; v?.backup.at === "checking"; v = await door()) await Bun.sleep(300);
        if (!v) return silent();
        if (v.broke) return no(v.broke.why);
        const b = v.backup;
        if (b.at === "off") return no("failed");
        const given = passphraseSaid(b.place, b.at === "passphrase" ? b.passphrase : undefined, b.at === "passphrase" && b.fresh);
        if (b.at === "passphrase" && !(b.passphrase && (await has(given)) && (await door({ do: "written" })))) return fail("unconfirmed", unwritten());
        if (!c.json) print(t("backup.started"));
        return 0;
      }
      const r = await startJob(dataDir, { do: "use", pick, ...(c.beside ? { beside: true } : {}), ...(c.fresh ? { fresh: true } : {}) }, () => {}).end;
      if (!r?.ok) return no(r?.why ?? "failed");
      const given = passphraseSaid(r.place, r.passphrase, r.next);
      if (r.passphrase) {
        if (!(await has(given))) return fail("unconfirmed", unwritten());
        if (confirmLock(dataDir)) await startJob(dataDir, { do: "settle" }, () => {}).end;
      }
      if (!c.json) print(t("backup.nowNext"));
      return 0;
    }
    case "passphrase": {
      const at = readNext(dataDir)?.place ?? readConfig(dataDir)?.on?.place;
      if (!at) return fail("off", t("backup.off"));
      let passphrase: string | undefined;
      let why: BackupWhy = "failed";
      if (running) {
        const v = await door({ do: "new_passphrase" });
        if (!v) return silent();
        if (v.backup.at === "passphrase") passphrase = v.backup.passphrase;
        why = v.broke?.why ?? why;
      } else {
        const r = await startJob(dataDir, { do: "relock" }, () => {}).end;
        if (r?.ok) passphrase = r.passphrase;
        else why = r?.why ?? why;
      }
      if (!passphrase) return fail(why, whyWords(why, at.name, t));
      const given = gave(c.json ? JSON.stringify({ ok: true, passphrase }) : `${t("backup.passphrase.new")}\n\n  ${passphrase}\n\n${t("backup.passphrase.keep")}`);
      if (!(await has(given))) return fail("unconfirmed", unwritten());
      if (running) return (await door({ do: "written" })) ? 0 : fail("unconfirmed", unwritten());
      if (confirmLock(dataDir)) await startJob(dataDir, { do: "settle" }, () => {}).end;
      return 0;
    }
    case "now": {
      const on = readConfig(dataDir)?.on;
      if (!on) return fail("off", t("backup.off"));
      const before = readStatus(dataDir);
      if (running) {
        let v = await door({ do: "now" });
        if (!v) return silent();
        // The door answers before it is done; its files say when it is.
        for (let quiet = 0; ; await Bun.sleep(300), v = await door()) {
          const s = readStatus(dataDir);
          if (s.last?.name !== before.last?.name || s.tried !== before.tried) break;
          if (!v && ++quiet > 20) return silent();
          const b = v?.backup;
          if (b && (b.at === "first" || b.at === "on")) progress(b.going);
        }
      } else {
        const r = await startJob(dataDir, { do: "run" }, (s) => progress(s)).end;
        if (r && !r.ok && "quiet" in r) return progress(undefined, true), fail("busy", t("backup.busy"));
        if (!r) return progress(undefined, true), fail("failed", whyWords("failed", on.place.name, t));
      }
      progress(undefined, true);
      const s = readStatus(dataDir);
      if (s.trouble) return fail(s.trouble.why, whyWords(s.trouble.why, on.place.name, t));
      print(c.json ? JSON.stringify({ ok: true, at: s.last!.at, sent: s.last!.sent }) : t("backup.last", { time: local(s.last!.at), sent: human(s.last!.sent) }));
      return 0;
    }
    case "stop": {
      const on = readConfig(dataDir)?.on;
      if (!on) return print(c.json ? JSON.stringify({ ok: true }) : t("backup.off")), 0;
      if (running) {
        if (!(await door({ do: "stop" }))) return silent();
      } else stopBackups(dataDir);
      print(c.json ? JSON.stringify({ ok: true }) : t("backup.stopped", { place: on.place.name }));
      return 0;
    }
    default:
      return usage();
  }
}

/** 2026-12-28 03:12, on this computer's clock. */
export function local(iso: string): string {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}
const namesOf = (s: Some) => `${s.some.join(", ")}${s.n > s.some.length ? ", …" : ""}`;
const nameOf = (pick: PlacePick, words: string[]) => ("bucket" in pick ? pick.bucket.bucket : words.join(" "));

/** The words after `to` or `restore`: an address and a bucket, a folder, or a place by its name. */
async function findPick(words: string[], c: BackupCtx, line: (prompt: string, hidden: boolean) => Promise<string>): Promise<PlacePick | undefined> {
  const said = words.join(" ");
  const bucket = /^https?:\/\//i.test(words[0]!) || ((words.length === 2 || words.length === 3) && !existsSync(said) && /^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(words[0]!));
  if (bucket) {
    const id = await line(c.t("backup.key.id"), false);
    const secret = await line(c.t("backup.key.secret"), true);
    return id && secret ? pickOf({ bucket: { address: words[0], bucket: words[1] ?? "", id, secret, ...(words[2] ? { region: words[2] } : {}) } }) : undefined;
  }
  const same = (o: PlaceOffer, by: string) => by.toLowerCase() === said.toLowerCase();
  const offers = await offersOf(c.dataDir, c.places).offers();
  const named = offers.filter((o) => same(o, o.name) || same(o, `${o.name} ${o.account ?? ""}`.trim()));
  if (named.length === 1) return { offer: named[0]!.id };
  if (named.length > 1) return undefined; // two accounts: which one has to be said
  return said.includes("/") || said.includes("\\") || said.startsWith(".") || existsSync(said) ? { folder: resolve(said.replace(/^~(?=\/|$)/, process.env.HOME ?? "~")) } : undefined;
}
