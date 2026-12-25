// D1100 phase 2 (design/link.md, "The holder"): Ducter's side. The holders on this computer, one per
// version of Ducter that still has a session, seen as one: a new session goes to this version's
// holder, anything else to the holder that has it. Numbered frames pass through untouched.
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { NO_SESSION, saidError, SessionGoneError } from "@ducter/protocol/src/internal.ts";
import type { WorkerHost } from "./worker-host.ts";
import { readHolderCard, type HeldSession, type HolderCard } from "./holder.ts";

/** What a holder does for the home: the harness, by a session's key. Everything else is the worker's. */
export const SESSION_OPS: ReadonlySet<string> = new Set(["start", "attach", "send", "interrupt", "stopBackground", "tune", "compact", "close"]);

/**
 * D1110: macOS allows these folders to a program by its path. A holder keeps running from the app an
 * update moved aside, a path nobody allowed, so a session at work in one stays in Ducter's own process.
 */
export function allowedByPath(cwd: string | undefined, os: string = process.platform, home = homedir()): boolean {
  if (os !== "darwin" || !cwd) return false;
  let at = cwd;
  try {
    at = realpathSync(cwd);
  } catch {
    /* not there yet: as it is written */
  }
  const under = (d: string) => at === d || at.startsWith(`${d}/`);
  return under("/Volumes") || ["Desktop", "Documents", "Downloads", "Library/Mobile Documents", "Library/CloudStorage"].some((d) => under(join(home, d)) || under(join(home, d).replace(/^\/private/, "")));
}

interface One {
  name: string;
  version: string;
  sessions: HeldSession[];
  held: string[];
  say(f: object): void;
  close(): void;
}

type Frame = { t?: string; key?: string; id?: number | string; op?: string; args?: any };

export interface Holders {
  /** Reach the holders already here (after a restart of Ducter). */
  find(): Promise<void>;
  /** A request about a session. False: not one. */
  request(f: Frame): boolean;
  /** from · ack · got. False: no holder has that session. */
  heard(f: Frame): boolean;
  /** A session at work in this folder isn't given to a holder. */
  stays(cwd: string | undefined): boolean;
  up(send: (f: object) => void): void;
  down(): void;
  /** Nobody to work for (the home stays away): what does nothing closes. */
  idle(): void;
  sessions(): HeldSession[];
  held(): string[];
  /** Holders reached now. */
  count(): number;
  /** Stopping means stopping: every session closes and the holders leave. */
  stop(): void;
  /** Ducter leaves, the holders stay. */
  close(): void;
}

/**
 * What this worker says is at work counts its holders' sessions too: an agent is replaced only when none
 * is in a turn on it (D156), and work is committed only when none is in a turn, or opens, in its folder (D1159).
 */
export function countHeld(host: Pick<WorkerHost, "turningOn" | "workingIn">, holders: Pick<Holders, "sessions">): void {
  const { turningOn, workingIn } = host;
  host.turningOn = (h) => turningOn(h) + holders.sessions().filter((x) => x.busy && x.harness === h).length;
  host.workingIn = async (cwd) => (await workingIn(cwd)) || holders.sessions().some((x) => x.busy && x.cwd === cwd);
}

export function createHolders(o: {
  /** `<dataDir>/holders`; a holder's folder in it is named by its version. */
  root: string;
  version: string;
  /** Begins a holder on this folder; it is there once its card is. Throws when it can't. */
  start(dir: string): void | Promise<void>;
  /** The home's address, this computer's token and where its agents are, as they are now. */
  at?(): { url: string; token: string; path?: string; here?: boolean };
  /** No holder can be had: the session opens in this process instead, as before there were any. */
  fallback?(f: Frame): void;
  /** Folders whose sessions stay in this process (allowedByPath). */
  stays?(cwd: string | undefined): boolean;
  /** A holder died: its sessions are over, their last words in reach again. The home must ask anew. */
  lost?(): void;
  log?(line: string): void;
  startWaitMs?: number;
}): Holders {
  const here = new Map<string, One>();
  let sink: ((f: object) => void) | undefined;
  let closed = false;
  let opening: Promise<One> | undefined;

  const tellHome = (one: One) => one.say({ t: "home", ...o.at?.(), opens: one.name === o.version });
  const reach = (name: string, card: HolderCard) =>
    new Promise<One>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${card.port}`, { headers: { authorization: `Bearer ${card.key}` } } as never);
      const one: One = {
        name,
        version: card.version,
        sessions: [],
        held: [],
        say: (f) => void (ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(f))),
        close: () => ws.close(),
      };
      let known = false;
      ws.onmessage = (m) => {
        const f = JSON.parse(String(m.data)) as Frame & { sessions?: HeldSession[]; held?: string[] };
        if (f.t === "state") {
          (one.sessions = f.sessions ?? []), (one.held = f.held ?? []);
          if (known) return;
          known = true;
          here.set(name, one);
          tellHome(one);
          if (sink) one.say({ t: "up" });
          return resolve(one);
        }
        if (f.t !== "hi") sink?.(f);
      };
      ws.onclose = () => {
        if (!known) return reject(new Error("the process that keeps this computer's sessions didn't answer"));
        if (here.get(name) === one) here.delete(name);
        if (closed || !existsSync(join(o.root, name, "link.db"))) return;
        // Its sessions ended with it; a new holder on its folder still says their last words.
        o.log?.(`the holder of ${name} ended with ${one.sessions.length} sessions`);
        void hold(name).catch((e) => o.log?.(`the holder of ${name}: ${e instanceof Error ? e.message : e}`)).finally(() => o.lost?.());
      };
    });

  /** The holder of this folder: reached, or begun when there is none. */
  const hold = async (name: string): Promise<One> => {
    const dir = join(o.root, name);
    const old = readHolderCard(dir);
    if (old) {
      const one = await reach(name, old).catch(() => undefined);
      if (one) return one;
    }
    await o.start(dir);
    for (const end = Date.now() + (o.startWaitMs ?? 15_000); Date.now() < end; await Bun.sleep(25)) {
      const card = readHolderCard(dir);
      if (card && card.key !== old?.key) return await reach(name, card);
    }
    throw new Error("the process that keeps this computer's sessions didn't start");
  };
  const mine = (): Promise<One> => {
    const have = here.get(o.version);
    if (have) return Promise.resolve(have);
    return (opening ??= hold(o.version).finally(() => (opening = undefined)));
  };

  const stays = o.stays ?? allowedByPath;
  const holding = (key: unknown) => [...here.values()].find((x) => x.sessions.some((s) => s.key === key) || x.held.includes(String(key)));
  /** A request sent before its holder said it has the session. */
  const startedIn = new Map<string, string>();
  const whose = (key: unknown) => holding(key) ?? here.get(startedIn.get(String(key)) ?? "");

  return {
    async find() {
      if (!existsSync(o.root)) return;
      await Promise.all(
        readdirSync(o.root).map(async (name) => {
          if (here.has(name)) return;
          const card = readHolderCard(join(o.root, name));
          if (card && (await reach(name, card).catch(() => undefined))) return;
          // It ended without a word (a crash, the computer restarted). What its sessions said last may
          // still be in its journal: a holder begun on that folder says it, then leaves.
          if (existsSync(join(o.root, name, "link.db"))) await hold(name).catch((e) => o.log?.(`the holder of ${name}: ${e instanceof Error ? e.message : e}`));
        }),
      );
    },
    request(f) {
      if (f.t !== "req" || !SESSION_OPS.has(f.op ?? "")) return false;
      const key = String(f.args?.key ?? "");
      const has = whose(key);
      if (has) return has.say(f), true;
      if (f.op === "attach") return sink?.({ t: "res", id: f.id, ok: true, result: null }), true;
      if (f.op === "close") return sink?.({ t: "res", id: f.id, ok: true, result: {} }), true;
      if (f.op !== "start") return sink?.({ t: "res", id: f.id, ...saidError(new SessionGoneError(NO_SESSION)) }), true;
      if (o.fallback && stays(f.args?.spec?.cwd)) return o.fallback(f), true;
      void mine().then(
        (one) => (startedIn.set(key, one.name), tellHome(one), one.say(f)),
        (e) => {
          o.log?.(e instanceof Error ? e.message : String(e));
          if (o.fallback) o.fallback(f);
          else sink?.({ t: "res", id: f.id, ok: false, error: e instanceof Error ? e.message : String(e) });
        },
      );
      return true;
    },
    heard(f) {
      if (f.t === "got") return here.forEach((x) => x.say(f)), false; // the worker's own ledger may have it
      if (f.t !== "from" && f.t !== "ack") return false;
      const has = whose(f.key);
      has?.say(f);
      return Boolean(has);
    },
    stays,
    up(send) {
      sink = send;
      here.forEach((x) => (tellHome(x), x.say({ t: "up" })));
    },
    down() {
      sink = undefined;
      here.forEach((x) => x.say({ t: "down" }));
    },
    idle: () => here.forEach((x) => x.say({ t: "idle" })),
    count: () => here.size,
    sessions: () => [...here.values()].flatMap((x) => x.sessions),
    held: () => [...new Set([...here.values()].flatMap((x) => x.held))],
    stop() {
      closed = true;
      here.forEach((x) => x.say({ t: "leave" }));
    },
    close() {
      closed = true;
      here.forEach((x) => x.close());
    },
  };
}
