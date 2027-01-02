// D1100 phase 2 (design/link.md, "The holder"): the agents' sessions, their numbered journal, the
// ledger of what was asked of them and the address of Ducter's tools, in a process of their own. Ducter
// comes and goes (an update, a restart, a crash); this stays until its last session has ended. It
// speaks the link (session-link.ts) to the one Ducter on this computer, over loopback with a key from a
// file only this user can read.
import { saidError, type HarnessPort } from "@ducter/protocol/src/internal.ts";
import { openLinkStore } from "@ducter/protocol/src/link-store.ts";
import type { KeyShelf } from "@ducter/protocol/src/key-shelf.ts";
import type { ServerWebSocket } from "bun";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSessionHost } from "./session-host.ts";
import { createSessionLink, IDLE_AWAY_MS } from "./session-link.ts";
import { openToolsDoor } from "./tools-door.ts";

/** What a holder says of itself, in `<dir>/holder.json` (0600): how to reach it, and with what key. */
export interface HolderCard {
  port: number;
  key: string;
  pid: number;
  version: string;
}

/** One session as the holder says it to Ducter. */
export interface HeldSession {
  key: string;
  harness: string;
  busy: boolean;
  /** The folder it works in (a holder from before D1159's check doesn't say). */
  cwd?: string;
}

/** A holder with nothing to hold leaves after this long, when nobody is there or a newer Ducter is. */
export const EMPTY_AWAY_MS = 60_000;
/** Last words nobody fetched keep an empty holder this long. */
const UNREAD_KEEP_MS = 24 * 60 * 60_000;

export interface Holder {
  card: HolderCard;
  /** Close every session (their ends are said) and leave. */
  stop(): Promise<void>;
}

export function readHolderCard(dir: string): HolderCard | undefined {
  try {
    const c = JSON.parse(readFileSync(join(dir, "holder.json"), "utf8")) as HolderCard;
    return c.port && c.key ? c : undefined;
  } catch {
    return undefined;
  }
}

export function startHolder(o: {
  /** This holder's own folder: its card and its journal. */
  dir: string;
  dataDir: string;
  version: string;
  harness: HarnessPort;
  /** The keys kept on this computer, read again for each session: Ducter changes them, not this process. */
  freshKeys?(): KeyShelf;
  log?(line: string): void;
  /** Where this computer's agents are, as Ducter last found them (one put here since is found too). */
  path?(path: string): void;
  /** Its work is over: the process may end. */
  left(why: string): void;
  idleAwayMs?: number;
  emptyAwayMs?: number;
}): Holder {
  mkdirSync(o.dir, { recursive: true, mode: 0o700 });
  const store = openLinkStore(join(o.dir, "link.db"));
  // The home as Ducter last reached it: a tool call made while Ducter is away still goes there.
  const home = { url: "", token: "", here: false };
  const door = openToolsDoor({ home: () => home.url, deviceToken: () => home.token });
  const link = createSessionLink({ store, overflow: (key) => void host.closeOne(key), log: o.log });
  const harnessOf = new Map<string, string>();
  const cwdOf = new Map<string, string>();
  const busy = new Map<string, boolean>();
  let client: ServerWebSocket<unknown> | undefined;
  let gone = false;
  /** The Ducter there opens its sessions somewhere else: this holder only finishes what it has. */
  let retired = false;

  /** Being opened: at work, as far as anyone else in its folder is concerned. */
  const starting = new Set<string>();
  const tell = (f: object) => void client?.send(JSON.stringify(f));
  const sessions = (): HeldSession[] => [...new Set([...host.held(), ...starting])].map((key) => ({ key, harness: harnessOf.get(key) ?? "", busy: starting.has(key) || (busy.get(key) ?? false), ...(cwdOf.has(key) ? { cwd: cwdOf.get(key)! } : {}) }));
  const state = () => tell({ t: "state", sessions: sessions(), held: link.held(host.held()) });

  let shelf = o.freshKeys?.();
  const keys = shelf && ({ withKeys: (spec) => (shelf = o.freshKeys!()).withKeys(spec), values: () => shelf!.values() } as Pick<KeyShelf, "withKeys" | "values"> as KeyShelf);

  const host = createSessionHost({
    dataDir: o.dataDir,
    harness: o.harness,
    get mainBase() {
      return home.url;
    },
    get deviceToken() {
      return home.token;
    },
    get here() {
      return home.here;
    },
    toolsBase: door.base,
    holdTools: door.holds,
    journalLast: (key) => store.journal.last(key) || undefined,
    ...(keys ? { keys } : {}),
    ...(o.log ? { log: o.log } : {}),
    send(f0) {
      const f = f0 as { t?: string; key?: string; busy?: boolean };
      try {
        link.say(f);
        if (!f.key) return;
        if (f.t === "end") busy.delete(f.key), harnessOf.delete(f.key), cwdOf.delete(f.key), state();
        else if (f.t === "ev" && busy.get(f.key) !== Boolean(f.busy)) busy.set(f.key, Boolean(f.busy)), state();
      } catch (e) {
        if (existsSync(o.dir)) throw e; // else its folder was deleted under it: nowhere to keep a word
      }
    },
  });

  let emptyTimer: ReturnType<typeof setTimeout> | undefined;
  let idleTimer: ReturnType<typeof setInterval> | undefined;
  const leave = (why: string) => {
    if (gone) return;
    gone = true;
    clearTimeout(emptyTimer);
    clearInterval(idleTimer);
    // The card only if it is still this holder's: a newer one may have written its own.
    const mine = readHolderCard(o.dir)?.key === card.key;
    let unread = false;
    try {
      unread = store.journal.keys().length > 0;
      store.close();
    } catch {
      /* its folder was deleted under it (a move, an uninstall): nothing to keep, and it still ends */
    }
    // Unread words stay for the next Ducter (holders.ts, find); with none, nothing here is needed. Before
    // the socket goes: a journal still there when it does means this process died.
    if (mine) rmSync(unread ? join(o.dir, "holder.json") : o.dir, { recursive: true, force: true });
    door.stop();
    void server.stop(true);
    o.left(why);
  };
  /** Once empty for a while with nobody to open a session here, it leaves. */
  const lookEmpty = () => {
    clearTimeout(emptyTimer);
    const every = o.emptyAwayMs ?? EMPTY_AWAY_MS;
    let empty = 0;
    const look = () => {
      emptyTimer = setTimeout(() => {
        if ((client && !retired) || host.count() || opening) return (empty = 0), look();
        empty += every;
        if (store.journal.keys().length && empty < UNREAD_KEEP_MS) return look();
        leave("nothing left to hold");
      }, every);
    };
    look();
  };
  /** Nobody there: what does nothing closes in time. */
  const alone = () => {
    clearInterval(idleTimer);
    idleTimer = setInterval(() => void host.closeIdle(), o.idleAwayMs ?? IDLE_AWAY_MS);
  };

  let opening = 0;
  const run = async (f: { id?: number | string; op?: string; args?: any }) => {
    if (f.op === "start") opening++;
    try {
      const op = host.ops[f.op as keyof typeof host.ops];
      if (!op) throw new Error(`unknown op ${f.op}`);
      if (f.op === "start") harnessOf.set(String(f.args?.key), String(f.args?.spec?.harness ?? "")), busy.set(String(f.args?.key), true), cwdOf.set(String(f.args?.key), String(f.args?.spec?.cwd ?? "")), starting.add(String(f.args?.key)), state();
      const result = await op(f.args ?? {});
      link.say({ t: "res", id: f.id, ok: true, result: result ?? null });
      if (f.op === "send" || f.op === "interrupt") busy.set(String(f.args?.key), Boolean((result as { busy?: boolean } | null)?.busy ?? busy.get(String(f.args?.key))));
    } catch (err) {
      if (f.op === "start") harnessOf.delete(String(f.args?.key)), cwdOf.delete(String(f.args?.key)), busy.delete(String(f.args?.key));
      link.say({ t: "res", id: f.id, ...saidError(err) });
    } finally {
      if (f.op === "start") opening--, starting.delete(String(f.args?.key));
    }
    state();
  };

  const key = crypto.randomUUID() + crypto.randomUUID();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req, s) {
      if (req.headers.get("authorization") !== `Bearer ${key}`) return new Response("no", { status: 401 });
      return s.upgrade(req, { data: undefined }) ? undefined : new Response("no", { status: 400 });
    },
    websocket: {
      maxPayloadLength: 256 * 1024 * 1024,
      idleTimeout: 0,
      open(ws) {
        // One Ducter at a time: the newest (the one before it is on its way out).
        const old = client;
        client = ws;
        old?.close(4001, "another Ducter took over");
        clearInterval(idleTimer);
        link.down();
        ws.send(JSON.stringify({ t: "hi", version: o.version, pid: process.pid }));
        state();
      },
      message(ws, m) {
        if (ws !== client) return;
        const f = JSON.parse(String(m)) as { t?: string; id?: number | string; op?: string; args?: any; url?: string; token?: string; path?: string; here?: boolean; opens?: boolean };
        if (link.heard(f as never)) return;
        if (f.t === "home" && f.path) o.path?.(f.path);
        if (f.t === "home") return void ((home.url = String(f.url ?? "")), (home.token = String(f.token ?? "")), (home.here = f.here === true), (retired = f.opens === false));
        if (f.t === "up") return link.up(tell);
        if (f.t === "down") return link.down();
        if (f.t === "idle") return void host.closeIdle();
        if (f.t === "leave") return void stop("told to stop");
        if (f.t === "req") return void link.request(f as never, run as never).then(() => gone || state());
      },
      close(ws) {
        if (ws !== client) return;
        client = undefined;
        link.down();
        if (!gone) alone();
      },
    },
  });
  const stop = async (why = "stopped") => {
    await host.closeAll();
    // What they said last is in the journal by the next turn of the loop.
    await Bun.sleep(50);
    leave(why);
  };
  const card: HolderCard = { port: server.port!, key, pid: process.pid, version: o.version };
  const path = join(o.dir, "holder.json");
  writeFileSync(`${path}.new`, JSON.stringify(card), { mode: 0o600 });
  renameSync(`${path}.new`, path);
  alone();
  lookEmpty();
  return { card, stop };
}
