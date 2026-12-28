// D-PENDING (design/move.md §5a): what `ducter up` runs on the home's port while this folder may not be a
// home: it is being sent, has let go, or was received and waits. No Log, no partner, no pollers. It never
// proves the home's key (CHALLENGE_PATH) nor says a word on a device's standing, so no device takes it for
// the home or drops its pairing over it; a device it knows is told the new address and dials there.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CHALLENGE_PATH, kindOfUrl, normalizeBase, type ReachWay } from "@ducter/protocol/src/reach.ts";
import { proveHome } from "@ducter/protocol/src/reach-verify.ts";
import { stopSavedTunnel } from "./anywhere.ts";
import { createGate, isLocalRequest, openDeviceAuth, type DeviceAuth } from "./auth.ts";
import { sameOriginWs } from "./core.ts";
import { homeIdentity } from "./home-key.ts";
import { giveRelease, moveStand, readOut, readReceived, takeRelease, type MoveStand } from "./move-state.ts";
import { readWays } from "./reach-book.ts";
import { writeAlive } from "./update.ts";
import { webStatic } from "./web.ts";

export interface AwayInput {
  dataDir: string;
  host: string;
  port: number;
  version: string;
  /** Each state as it is entered, for the person at the terminal. */
  entered?(stand: Exclude<MoveStand, "home">): void;
  /** How often it looks at the folder (another command changes the state). */
  lookMs?: number;
  /** How often the release is offered until the new one has it. */
  offerMs?: number;
}

const same = (a: string, b: string) => normalizeBase(a).toLowerCase() === normalizeBase(b).toLowerCase();

/** The address a request came by, as the device knows it. */
function cameBy(req: Request): string | undefined {
  const host = req.headers.get("host");
  if (!host) return undefined;
  const https = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol).startsWith("https");
  return `${https ? "https" : "http"}://${host}`;
}

/**
 * The new home's address first, then what may still lead to it (a domain or a tunnel once it points
 * there). The apps follow only among two ways or more (follow.go, Store.swift, MainActivity.kt), so the
 * one the device came by is always named too; it proves nothing, so none stays on it.
 */
export function waysOn(dataDir: string, to: ReachWay[], by?: string): ReachWay[] {
  const out = to.map((w) => ({ kind: w.kind, url: w.url, ...(w.primary ? { primary: true } : {}) }));
  const add = (w: ReachWay) => void (out.some((x) => same(x.url, w.url)) || out.push({ kind: w.kind, url: w.url }));
  for (const w of readWays(dataDir)) if (w.kind === "domain" || w.kind === "tunnel") add(w);
  if (by) add({ kind: kindOfUrl(by), url: normalizeBase(by) });
  return out;
}

const page = (to: string | undefined) => {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const said = to ? `<p>Ducter 搬到了 <a href="${esc(to)}/app">${esc(to)}</a></p><p>Ducter has moved to <a href="${esc(to)}/app">${esc(to)}</a></p>` : "<p>Ducter 正在搬到另一台电脑，过一会儿再打开。</p><p>Ducter is moving to another computer. Open this again in a while.</p>";
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ducter</title><body style="font:17px/1.6 system-ui;max-width:32em;margin:18vh auto;padding:0 24px">${said}`, { status: to ? 200 : 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
};

/** Runs until this folder may be a home (true), or `stop` is called (false). Throws when the port is taken. */
export function standAway(o: AwayInput): { done: Promise<boolean>; stop(): void } {
  let stand: MoveStand | undefined;
  const servers = new Map<string, ReturnType<typeof Bun.serve>>();
  let auth: DeviceAuth | undefined;
  let key: { key: string; fp: string } | undefined;
  let ended = false;
  let wake = () => {};
  let finish!: (home: boolean) => void;
  const done = new Promise<boolean>((r) => (finish = r));

  const newWays = (): ReachWay[] => (stand === "gone" ? (readOut(o.dataDir)?.ways ?? []) : []);
  const later = (text = "moving\n") => new Response(text, { status: 503, headers: { "retry-after": "5", "cache-control": "no-store" } });

  async function serve(req: Request, srv: ReturnType<typeof Bun.serve>): Promise<Response | undefined> {
    const path = new URL(req.url).pathname;
    if (path === "/health") return Response.json({ ok: true, away: stand, pid: process.pid, version: o.version });
    if (path === "/move/release" && req.method === "POST") {
      const b = (await req.json().catch(() => ({}))) as { id?: unknown; code?: unknown };
      if (typeof b.id !== "string" || typeof b.code !== "string" || takeRelease(o.dataDir, b.code, b.id) !== "ok") return Response.json({ error: "refused" }, { status: 403 });
      setTimeout(() => wake(), 100); // the answer goes out first
      return Response.json({ taken: b.id });
    }
    if (path === CHALLENGE_PATH) return later();
    const to = newWays();
    if ((path === "/ws" || path === "/worker") && auth && key && to.length) {
      const local = path === "/ws" && isLocalRequest(req, srv.requestIP(req)?.address) && sameOriginWs(req);
      if (!local && !createGate({ auth }).deviceOf(req)) return later();
      // Not a socket: a worker asking whether its token still stands. Never a no.
      if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return later();
      const f = { t: "ways", ways: waysOn(o.dataDir, to, cameBy(req)), ...key };
      return srv.upgrade(req, { data: JSON.stringify(f) as never }) ? undefined : later();
    }
    // The phone apps read the ways in Ducter's own page; a browser's page can't follow, so it is told.
    const inApp = /\bDucterApp\//.test(req.headers.get("user-agent") ?? "");
    if (to.length && (inApp || path.startsWith("/app/"))) return (await webStatic(req)) ?? later();
    if (req.method === "GET" && ["/", "/app", "/app/", "/pair"].includes(path)) return page(to[0]?.url);
    return later();
  }

  /** The home's own port, and while it waits for its release the one the old computer knows. */
  function bind(): void {
    const l = stand === "received" ? readReceived(o.dataDir)?.listen : undefined;
    const want = new Map([o, ...(l && l.port !== o.port ? [l] : [])].map((a) => [`${a.host}:${a.port}`, a]));
    for (const [k, s] of servers) if (!want.has(k)) (void s.stop(true), servers.delete(k));
    for (const [k, a] of want)
      if (!servers.has(k))
        servers.set(
          k,
          Bun.serve({
            hostname: a.host,
            port: a.port,
            fetch: (req, srv) => serve(req, srv as never),
            websocket: {
              open(w) {
                w.send(w.data as unknown as string);
                setTimeout(() => w.close(1012, "moved"), 1000); // read and kept first; then it dials again, there
              },
              message() {},
            },
          }),
        );
  }
  const close = () => {
    for (const s of servers.values()) void s.stop(true);
    servers.clear();
    auth?.close();
    auth = undefined;
  };

  function look(first: boolean): boolean {
    const now = moveStand(o.dataDir);
    if (now === "home") return false;
    if (now !== stand) {
      stand = now;
      // The folder itself may be another one now (a move back).
      auth?.close();
      auth = existsSync(join(o.dataDir, "devices.db")) ? openDeviceAuth(o.dataDir) : undefined;
      if (existsSync(join(o.dataDir, "home-key.pem"))) key = (({ key, fp }) => ({ key, fp }))(homeIdentity(o.dataDir));
      if (stand === "gone") void stopSavedTunnel(o.dataDir).catch(() => {}); // the new one runs it now
      o.entered?.(now);
    }
    try {
      bind();
    } catch (e) {
      // The home's port is another program's: the caller's to say. The other one is free in a moment.
      if (first && !servers.size) throw e;
    }
    return true;
  }

  // Now, not on the first turn: a port taken by another program is the caller's to say.
  if (!look(true)) {
    finish(true);
    return { done, stop() {} };
  }
  try {
    writeAlive(o.dataDir, o.version); // an update that restarted it is healthy (update.ts)
  } catch {}
  void (async () => {
    let offered = 0;
    for (;;) {
      await new Promise<void>((r) => {
        const t = setTimeout(r, o.lookMs ?? 500);
        wake = () => (clearTimeout(t), r());
      });
      if (ended) return;
      try {
        if (!look(false)) break;
        if (stand === "gone" && !readOut(o.dataDir)?.taken && Date.now() - offered >= (o.offerMs ?? 3000)) {
          offered = Date.now();
          await giveRelease(o.dataDir, key ? proveHome(key.fp) : async () => false);
        }
      } catch (e) {
        console.warn("[move]", (e as Error).message);
      }
    }
    close();
    finish(true);
  })();
  return {
    done,
    stop() {
      if (ended) return;
      ended = true;
      wake();
      close();
      finish(false);
    },
  };
}
