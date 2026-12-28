// D-PENDING (design/move.md §5a): where this data folder stands in a move, and the only ways that changes.
// Each state is one file; each change is one rename or one delete of it, so of two that race one wins,
// and a kill leaves the state before or the one after. Only "home" may run (startCore asks here).
import { createHash, randomInt } from "node:crypto";
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { kindOfUrl, normalizeBase, type ReachWay } from "@ducter/protocol/src/reach.ts";
import { addWay, readWays, removeWay } from "./reach-book.ts";

/** home: may run. held: stopped, being sent. gone: let go. received: here, not let in yet. */
export type MoveStand = "home" | "held" | "gone" | "received";

export const MOVE_FROZEN = "move-frozen.json";
export const MOVE_HELD = "move-held.json";
export const MOVE_GONE = "move-gone.json";
export const MOVE_RECEIVED = "move-receiving.json";
export const MOVE_ARRIVED = "move-arrived.json";
/** What the old one knows of this move (the release, where to). Says nothing about the state. */
export const MOVE_OUT = "move-out.json";
export const MOVE_LOCK = "move-send.lock";
/** None of them ever travels. */
export const MOVE_FILES = [MOVE_FROZEN, MOVE_HELD, MOVE_GONE, MOVE_RECEIVED, MOVE_ARRIVED, MOVE_OUT];

export interface MoveOut {
  v: 1;
  id: string;
  /** The release, as typed: given out only once this one is gone. */
  code: string;
  /** Where the new one listens for it. */
  address: string;
  /** Where devices reach the new one. */
  ways: ReachWay[];
  events: number;
  at: string;
  /** ISO: the new one said it has the release. */
  taken?: string;
}
export interface MoveReceived {
  v: 1;
  from: { computer: string; partner: string };
  at: string;
  log?: { events: number };
  /** Absent for a bundle file: nobody can release it. */
  id?: string;
  release?: string;
  listen?: { host: string; port: number };
  ways?: ReachWay[];
}

const read = <T>(dataDir: string, name: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(join(dataDir, name), "utf8")) as T;
  } catch {
    return undefined;
  }
};
export const readOut = (dataDir: string) => read<MoveOut>(dataDir, MOVE_OUT);
export const readReceived = (dataDir: string) => read<MoveReceived>(dataDir, MOVE_RECEIVED);

/** The folder's own entries on disk (not every system can; the rename still stands). */
export function syncDir(dir: string): void {
  try {
    const fd = openSync(dir, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {}
}
export function writeDurable(path: string, body: unknown): void {
  const tmp = `${path}.${process.pid}.tmp`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeSync(fd, `${JSON.stringify(body, null, 2)}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  syncDir(dirname(path));
}
/** One file to another name, or gone (no `to`): false when somebody else was first. */
function turn(dataDir: string, from: string, to?: string): boolean {
  try {
    if (to) renameSync(join(dataDir, from), join(dataDir, to));
    else rmSync(join(dataDir, from));
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return false;
    throw e;
  }
  syncDir(dataDir);
  return true;
}

/** A checked folder waiting beside this one to take its place (move-bundle.ts). */
export const incomingOf = (dataDir: string) => `${dataDir.replace(/\/+$/, "")}.incoming`;

/** A kill between the two renames that put a received folder in place left none here: finish it. */
function settle(dataDir: string): void {
  if (!existsSync(dataDir) && existsSync(join(incomingOf(dataDir), MOVE_RECEIVED))) {
    renameSync(incomingOf(dataDir), dataDir);
    syncDir(dirname(dataDir));
  }
}

export function moveStand(dataDir: string): MoveStand {
  settle(dataDir);
  const has = (f: string) => existsSync(join(dataDir, f));
  return has(MOVE_RECEIVED) ? "received" : has(MOVE_GONE) ? "gone" : has(MOVE_HELD) ? "held" : "home";
}

/** Why a home can't start here, for a log line; undefined when it can. */
export function cantRun(dataDir: string): string | undefined {
  const s = moveStand(dataDir);
  if (s === "received") return "this Ducter was received from another computer and has not been switched over yet: run `ducter move` to see the ways on";
  if (s === "gone") return "this Ducter has moved to another computer: run `ducter move` to see where, and the way back";
  if (s === "held") return "this Ducter is being moved to another computer: run `ducter move` to see the ways on";
}

const LETTERS = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export const newRelease = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");
export const releaseHash = (code: string) => createHash("sha256").update(`ducter-release\n${code.toUpperCase().replace(/[^A-Z0-9]/g, "")}`).digest("hex");

/** home → held. The home does this itself, right before it stops. */
export const hold = (dataDir: string, pid: number) => writeDurable(join(dataDir, MOVE_HELD), { v: 1, pid, at: new Date().toISOString() });
/** The process that was the home when it was held (it may still be stopping). */
export const heldBy = (dataDir: string) => read<{ pid?: number }>(dataDir, MOVE_HELD)?.pid;
/** held → gone: from here on only the new one may run. False: it was taken back meanwhile. */
export const letGo = (dataDir: string) => turn(dataDir, MOVE_HELD, MOVE_GONE);
/** held → home. False: not held (any more). */
export function takeBack(dataDir: string): boolean {
  // The freeze first: a kill in between leaves it held, never running with its work held.
  if (!existsSync(join(dataDir, MOVE_HELD))) return false;
  rmSync(join(dataDir, MOVE_FROZEN), { force: true });
  return turn(dataDir, MOVE_HELD);
}
/** gone → home, on the person's word that the new one is gone. */
export function takeOver(dataDir: string): boolean {
  if (!existsSync(join(dataDir, MOVE_GONE))) return false;
  rmSync(join(dataDir, MOVE_FROZEN), { force: true });
  if (!turn(dataDir, MOVE_GONE)) return false;
  rmSync(join(dataDir, MOVE_OUT), { force: true });
  return true;
}
/** received → home. Everything before the rename may be done twice. */
export function arrive(dataDir: string): boolean {
  const r = readReceived(dataDir);
  if (!r) return false;
  // A tailnet name and a home-network address belong to the computer it left; so does its name.
  for (const w of readWays(dataDir, { env: {} })) if ((w.kind === "tailnet" || w.kind === "lan") && !r.ways?.some((x) => normalizeBase(x.url) === normalizeBase(w.url))) removeWay(dataDir, w.url);
  r.ways?.forEach((w, i) => addWay(dataDir, w.kind, w.url, { primary: i === 0 }));
  rmSync(join(dataDir, "device-name"), { force: true });
  return turn(dataDir, MOVE_RECEIVED, MOVE_ARRIVED);
}
/** The release for a received folder: the right one lets it in. */
export function takeRelease(dataDir: string, code: string, id?: string): "ok" | "wrong" | "none" {
  const r = readReceived(dataDir);
  // Said again because the first answer was lost: it is let in already.
  const in_ = r ? undefined : read<MoveReceived>(dataDir, MOVE_ARRIVED);
  if (in_?.release && in_.release === releaseHash(code) && (id === undefined || id === in_.id)) return "ok";
  if (!r?.release) return "none";
  if ((id !== undefined && id !== r.id) || releaseHash(code) !== r.release) return "wrong";
  return arrive(dataDir) ? "ok" : "none";
}

export const wayTo = (url: string): ReachWay => ({ kind: kindOfUrl(url), url: normalizeBase(url), primary: true });
export const saveOut = (dataDir: string, o: MoveOut) => writeDurable(join(dataDir, MOVE_OUT), o);

export function pidAlive(pid: number | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: string }).code === "EPERM";
  }
}
const mine = new Set<string>();
/** One `ducter move --to` at a time in a folder. Undefined: another one runs. */
export function sendLock(dataDir: string): (() => void) | undefined {
  const file = join(dataDir, MOVE_LOCK);
  for (let i = 0; i < 2; i++) {
    try {
      writeFileSync(file, String(process.pid), { flag: "wx", mode: 0o600 });
      mine.add(file);
      return () => {
        if (mine.delete(file)) rmSync(file, { force: true });
      };
    } catch (e) {
      if ((e as { code?: string }).code !== "EEXIST") throw e;
      const pid = Number(readFileSync(file, "utf8"));
      // In a container the next process often has the killed one's number.
      if ((pid !== process.pid || mine.has(file)) && pidAlive(pid)) return undefined;
      rmSync(file, { force: true });
    }
  }
  return undefined;
}

/**
 * gone: gives the new one the release. True once it has it (or it already runs: an address of its own
 * proves the home's key, which only a home does).
 */
export async function giveRelease(dataDir: string, proves: (url: string) => Promise<boolean>): Promise<boolean> {
  const o = readOut(dataDir);
  if (!o || moveStand(dataDir) !== "gone") return false;
  if (o.taken) return true;
  let ok = false;
  try {
    const r = await fetch(`${o.address}/move/release`, { method: "POST", body: JSON.stringify({ id: o.id, code: o.code }), headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) });
    ok = r.ok && ((await r.json()) as { taken?: unknown }).taken === o.id;
  } catch {}
  if (!ok) ok = (await Promise.all(o.ways.map((w) => proves(w.url)))).some(Boolean);
  if (!ok) return false;
  // Taken over here while the answer was on its way (cmdOtherGone): the new one runs, so this one doesn't.
  if (moveStand(dataDir) !== "gone") writeDurable(join(dataDir, MOVE_GONE), { v: 1, at: o.at });
  saveOut(dataDir, { ...(readOut(dataDir) ?? o), taken: new Date().toISOString() });
  return true;
}
