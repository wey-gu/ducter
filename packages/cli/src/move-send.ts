// D627: the one-shot network exchange of `ducter move` (D504, design/move.md §5, step 4).
//
// The new home runs `ducter move --receive --listen`: it makes an ephemeral X25519 key, prints one
// one-time code (D83's alphabet, 10 minutes, one use), and waits for exactly one sender. The old
// home runs `ducter move --to <address> --code <code>`: it proves the code to the listener, derives
// a shared key, and sends the same AES-256-GCM bundle the file slice writes, with the bundle's own
// random passphrase inside the encrypted channel. The listener writes the received bundle to a
// 0600 temp file, hands it to the same `readBundle` the file slice uses, then deletes it.
//
// move.md chooses X25519 + the move code for two homes that have never met. The known-worker
// shortcut (a paired computer skips the code over its authenticated worker socket) is not in this
// slice: a worker's socket is a later connection, and the code path works for every computer.
// Resumable chunks are not here either: one request carries the bundle; a drop leaves the old home
// held, and `--unfreeze` is the way back.
//
// D1210: the bundle goes straight from file to file (a home's Log is gigabytes), what goes with it
// sealed in a header, and the new home's answer is signed with the channel's key: the old one lets go on
// that word. What follows (letting go, the release) is move-state.ts and move-away.ts.
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  randomInt,
  timingSafeEqual,
  type KeyObject,
} from "node:crypto";
import { chmodSync, closeSync, mkdtempSync, openSync, rmSync, writeSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import type { MoveState } from "@ducter/protocol";
import type { MoveReceived } from "@ducter/core/src/move-state.ts";
import type { ReachWay } from "@ducter/protocol/src/reach.ts";
import { compareVersions, isVersion } from "@ducter/protocol/src/version.ts";
import type { BundleReadResult } from "./move-bundle.ts";
import { connect } from "./client.ts";

/** No I, L, O, U, 0, 1: the same alphabet as a pairing code (D83). */
export const MOVE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export const MOVE_CODE_TTL_MS = 10 * 60_000;

/** Twelve letters: the listener's answer to a hello lets a stranger test guesses at leisure, and eight could be guessed in minutes. */
const MOVE_CODE_LETTERS = 12;
export const newMoveCode = (): string =>
  Array.from({ length: MOVE_CODE_LETTERS }, () => MOVE_CODE_ALPHABET[randomInt(MOVE_CODE_ALPHABET.length)])
    .join("")
    .replace(/(.{4})(?=.)/g, "$1-");
export const normalizeMoveCode = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

const b64 = (b: Buffer) => b.toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url");
const X25519_SPKI = Buffer.from("302a300506032b656e032100", "hex");
const rawPublic = (k: KeyObject): Buffer => (k.export({ type: "spki", format: "der" }) as Buffer).subarray(-32);
const publicFromRaw = (raw: Buffer): KeyObject => createPublicKey({ key: Buffer.concat([X25519_SPKI, raw]), format: "der", type: "spki" });

const codeKey = (code: string) => createHmac("sha256", normalizeMoveCode(code));
const proof = (code: string, data: string) => codeKey(code).update(data).digest();
/** How long a sender that proved the code may take to finish its tasks and pack. */
const WAIT_MS = 2 * 60 * 60_000;
const clientProof = (code: string, h: { clientPub: Buffer; serverPub: Buffer; clientNonce: string; serverNonce: string }) => proof(code, `client|${h.clientPub.toString("hex")}|${h.serverPub.toString("hex")}|${h.clientNonce}|${h.serverNonce}`);
const sendAad = (clientNonce: string, serverNonce: string) => Buffer.from(`ducter-move-send-v1|${clientNonce}|${serverNonce}`);
const sharedKey = (shared: Buffer, code: string, clientNonce: string, serverNonce: string) =>
  Buffer.from(hkdfSync("sha256", shared, Buffer.from(normalizeMoveCode(code)), Buffer.from(`ducter-move-v1|${clientNonce}|${serverNonce}`), 32));

export interface MoveHost {
  freeze(): Promise<MoveState>;
  status(): Promise<MoveState>;
  unfreeze(): Promise<MoveState>;
  /** D1210: it writes that it is held and stops. */
  still(): Promise<MoveState>;
  close(): void;
}

/** The running home on this computer, over its own socket (D627: `ducter move --to/--unfreeze`). */
export async function localMoveHost(port: number): Promise<MoveHost | undefined> {
  const conn = await connect(port, { timeoutMs: 3_000 });
  if (!conn) return undefined;
  const call = async (t: "move_freeze" | "move_status" | "move_unfreeze" | "move_still"): Promise<MoveState> => {
    conn.send({ t });
    const r = (await conn.next((f) => f.t === `${t}_result`, 10_000)) as { move?: MoveState; error?: string } | undefined;
    if (!r?.move) throw new Error(r?.error ?? "no answer");
    return r.move;
  };
  return { freeze: () => call("move_freeze"), status: () => call("move_status"), unfreeze: () => call("move_unfreeze"), still: () => call("move_still"), close: () => conn.close() };
}

export type MoveSendError = "wrong_code" | "connection" | "refused" | "bad_address" | "timeout" | "stopped" | "write" | "older";

export type MoveSendResult = { ok: true; files: number; events: number; relocked: number; ways: ReachWay[] } | { ok: false; error: MoveSendError; detail?: string };

export type MoveListenResult =
  | { ok: true; receive: BundleReadResult }
  | { ok: false; error: "timeout" | "stopped" | "wrong_code" | "bad_request" | "refused" | "write"; detail?: string };

export interface MoveListenHandle {
  address: string;
  port: number;
  code: string;
  done: Promise<MoveListenResult>;
  stop(): void;
}

export interface MoveListenInput {
  code: string;
  host?: string;
  port?: number;
  timeoutMs?: number;
  version: string;
  /** Where devices will reach this Ducter once it runs, told to the old one. */
  ways?: ReachWay[];
  /** The file slice's own verify-and-import; it must be the same call `--receive <file>` makes. */
  onBundle(file: string, passphrase: string, move: Pick<MoveReceived, "id" | "release" | "listen">): Promise<BundleReadResult>;
}

/** The first address another computer on the LAN can reach; localhost when there is none. */
export function addressFor(host: string, port: number): string {
  if (host !== "0.0.0.0" && host !== "::" && host !== "") return `http://${host}:${port}`;
  try {
    const nets = networkInterfaces() as Record<string, { address: string; family: string | number; internal: boolean }[] | undefined>;
    for (const list of Object.values(nets)) for (const n of list ?? []) if (!n.internal && (n.family === "IPv4" || n.family === 4)) return `http://${n.address}:${port}`;
  } catch {
    /* localhost below */
  }
  return `http://127.0.0.1:${port}`;
}

/** An address on this computer's own network card: nothing answers there while Ducter listens only to itself. */
export function onOwnCard(address: string): boolean {
  try {
    const host = new URL(address).hostname.replace(/^\[|\]$/g, "");
    return Object.values(networkInterfaces()).some((l) => l?.some((n) => !n.internal && n.address === host));
  } catch {
    return false;
  }
}

export function normalizeBase(address: string): string | undefined {
  let s = address.trim();
  if (!s) return undefined;
  if (!/^[a-z]+:\/\//i.test(s)) s = (/^(127\.|localhost|\[::1\])/i.test(s) ? "http://" : "https://") + s;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    u.pathname = u.pathname.replace(/\/+$/, "").replace(/\/(move|pair|ws|worker)$/, "");
    u.search = u.hash = "";
    return u.toString().replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}

/** What rides with the bundle, sealed: the only thing here that is secret by itself. */
const seal = (key: Buffer, aad: Buffer, meta: unknown): string => {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(aad);
  return b64(Buffer.concat([iv, c.update(JSON.stringify(meta), "utf8"), c.final(), c.getAuthTag()]));
};
const unseal = (key: Buffer, aad: Buffer, text: string): unknown => {
  const raw = unb64(text);
  const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  d.setAAD(aad);
  d.setAuthTag(raw.subarray(raw.length - 16));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString("utf8"));
};
const signed = (key: Buffer, said: string) => createHmac("sha256", key).update(`answer|${said}`).digest();
const sameBytes = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/**
 * Wait once for the old computer. The listener answers exactly one handshake and one bundle; after
 * its response it stops, and the code dies with it. A wrong code or a cancel stops it at once.
 */
export function listenOnce(i: MoveListenInput): MoveListenHandle {
  const code = i.code;
  let hello:
    | { clientPub: Buffer; clientNonce: string; serverPriv: KeyObject; serverPub: Buffer; serverNonce: string }
    | undefined;
  let finished = false;
  let settle!: (r: MoveListenResult) => void;
  const done = new Promise<MoveListenResult>((r) => (settle = r));
  let ttl: ReturnType<typeof setTimeout> | undefined;
  let server: ReturnType<typeof Bun.serve> | undefined;
  const finish = (r: MoveListenResult, afterResponse = false) => {
    if (finished) return;
    finished = true;
    if (ttl) clearTimeout(ttl);
    // Done once the answer is out and the port is free: the stand-in listens there next.
    setTimeout(async () => {
      if (afterResponse) await Promise.race([server?.stop(), Bun.sleep(2000)]);
      await server?.stop(true);
      settle(r);
    }, afterResponse ? 50 : 0);
  };
  const forget = () => {
    hello = undefined;
  };

  server = Bun.serve({
    hostname: i.host ?? "0.0.0.0",
    port: i.port ?? 0,
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
    async fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === "/move/cancel") {
        forget();
        finish({ ok: false, error: "stopped" });
        return json({ ok: false, error: "stopped" });
      }
      if (url.pathname === "/move/hello") {
        if (finished) return json({ ok: false, error: "used" }, 409);
        let body: { v?: unknown; clientPub?: unknown; nonce?: unknown };
        try {
          body = (await req.json()) as typeof body;
        } catch {
          return json({ ok: false, error: "bad_request" }, 400);
        }
        if (body?.v !== 1 || typeof body.clientPub !== "string" || typeof body.nonce !== "string" || body.nonce.length < 8 || body.nonce.length > 80) return json({ ok: false, error: "bad_request" }, 400);
        const clientPub = unb64(body.clientPub);
        if (clientPub.length !== 32) return json({ ok: false, error: "bad_request" }, 400);
        const pair = generateKeyPairSync("x25519");
        const serverPub = rawPublic(pair.publicKey);
        const serverNonce = b64(randomBytes(24));
        hello = { clientPub, clientNonce: body.nonce, serverPriv: pair.privateKey, serverPub, serverNonce };
        const p = proof(code, `server|${clientPub.toString("hex")}|${serverPub.toString("hex")}|${body.nonce}|${serverNonce}`);
        return json({ v: 1, serverPub: b64(serverPub), nonce: serverNonce, proof: b64(p), version: i.version });
      }
      // The old one has proved the code and now lets its tasks finish: wait for it longer than for a stranger.
      if (url.pathname === "/move/wait") {
        if (finished || !hello || !sameBytes(unb64(req.headers.get("x-ducter-code") ?? ""), clientProof(code, hello))) return json({ ok: false, error: "wrong_code" }, 403);
        if (ttl) clearTimeout(ttl);
        ttl = setTimeout(() => finish({ ok: false, error: "timeout" }), WAIT_MS);
        return json({ ok: true });
      }
      if (url.pathname === "/move/send") {
        if (finished) return json({ ok: false, error: "used" }, 409);
        if (!hello) return json({ ok: false, error: "bad_request" }, 400);
        const h = hello;
        const same = sameBytes(unb64(req.headers.get("x-ducter-code") ?? ""), clientProof(code, h));
        if (!same) {
          forget();
          finish({ ok: false, error: "wrong_code" }, true);
          return json({ ok: false, error: "wrong_code" }, 403);
        }
        // The code did its job: the sender is the right one. The import gets its own window.
        if (ttl) clearTimeout(ttl);
        ttl = setTimeout(() => finish({ ok: false, error: "timeout" }), 15 * 60_000);
        srv.timeout(req, 0); // checking gigabytes says nothing for a while
        let key: Buffer;
        let meta: { v?: unknown; passphrase?: unknown; id?: unknown; release?: unknown };
        try {
          key = sharedKey(diffieHellman({ privateKey: h.serverPriv, publicKey: publicFromRaw(h.clientPub) }), code, h.clientNonce, h.serverNonce);
          meta = unseal(key, sendAad(h.clientNonce, h.serverNonce), req.headers.get("x-ducter-move") ?? "") as typeof meta;
        } catch {
          forget();
          finish({ ok: false, error: "refused" }, true);
          return json({ ok: false, error: "refused" }, 400);
        }
        const { passphrase, id, release } = meta;
        if (meta.v !== 2 || typeof passphrase !== "string" || passphrase.length < 8 || typeof id !== "string" || typeof release !== "string") {
          forget();
          finish({ ok: false, error: "bad_request" }, true);
          return json({ ok: false, error: "bad_request" }, 400);
        }
        const dir = mkdtempSync(join(tmpdir(), "ducter-move-receive-"));
        chmodSync(dir, 0o700);
        const file = join(dir, "move.ducter");
        let received: BundleReadResult;
        try {
          const fd = openSync(file, "wx", 0o600);
          try {
            for await (const chunk of req.body ?? []) for (let at = 0; at < chunk.length; ) at += writeSync(fd, chunk, at);
          } finally {
            closeSync(fd);
          }
          received = await i.onBundle(file, passphrase, { id, release, listen: { host: i.host ?? "0.0.0.0", port: srv.port! } });
        } catch (e) {
          forget();
          finish({ ok: false, error: "write", detail: (e as Error).message }, true);
          return json({ ok: false, error: "write" }, 500);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
        forget();
        finish({ ok: true, receive: received }, true);
        const said = JSON.stringify(received.ok ? { ok: true, id, files: received.files, events: received.events, relocked: received.relocked, ways: i.ways ?? [] } : { ok: false, id, error: received.error });
        return json({ said, sig: b64(signed(key, said)) });
      }
      return json({ ok: false, error: "not_found" }, 404);
    },
  });
  const port = server.port!;
  const ttlMs = i.timeoutMs ?? MOVE_CODE_TTL_MS;
  ttl = setTimeout(() => finish({ ok: false, error: "timeout" }), ttlMs);
  return {
    address: addressFor(i.host ?? "0.0.0.0", port),
    port,
    code,
    done,
    stop() {
      forget();
      finish({ ok: false, error: "stopped" });
    },
  };
}

export interface MoveChannel {
  base: string;
  /** Lets the old one's tasks finish first: the new one waits longer. */
  wait(): Promise<void>;
  /** The bundle, and what the new home will know the release by. */
  send(file: string, meta: { passphrase: string; id: string; release: string }): Promise<MoveSendResult>;
}

/** Both sides prove the code, before anything changes on either. */
export async function openMove(address: string, code: string, version: string): Promise<MoveChannel | Extract<MoveSendResult, { ok: false }>> {
  const base = normalizeBase(address);
  if (!base) return { ok: false, error: "bad_address" };
  if (normalizeMoveCode(code).length !== MOVE_CODE_LETTERS) return { ok: false, error: "wrong_code" };
  try {
    const pair = generateKeyPairSync("x25519");
    const clientPub = rawPublic(pair.publicKey);
    const clientNonce = b64(randomBytes(24));
    const hr = await fetch(`${base}/move/hello`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ v: 1, clientPub: b64(clientPub), nonce: clientNonce }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!hr.ok) return { ok: false, error: "connection", detail: `hello ${hr.status}` };
    const h = (await hr.json()) as { v?: unknown; serverPub?: unknown; nonce?: unknown; proof?: unknown; version?: unknown };
    if (h?.v !== 1 || typeof h.serverPub !== "string" || typeof h.nonce !== "string" || typeof h.proof !== "string") return { ok: false, error: "refused" };
    const serverPub = unb64(h.serverPub);
    if (serverPub.length !== 32) return { ok: false, error: "refused" };
    const serverNonce = h.nonce;
    if (!sameBytes(unb64(h.proof), proof(code, `server|${clientPub.toString("hex")}|${serverPub.toString("hex")}|${clientNonce}|${serverNonce}`))) {
      // The new home didn't prove the code: stop its one listener, so nothing waits on.
      await fetch(`${base}/move/cancel`, { method: "POST", signal: AbortSignal.timeout(5_000) }).catch(() => undefined);
      return { ok: false, error: "wrong_code" };
    }
    // An older Ducter can't read what a newer one wrote.
    if (typeof h.version !== "string" || (isVersion(h.version) && isVersion(version) && compareVersions(h.version, version) < 0)) return { ok: false, error: "older", detail: String(h.version ?? "?") };
    const key = sharedKey(diffieHellman({ privateKey: pair.privateKey, publicKey: publicFromRaw(serverPub) }), code, clientNonce, serverNonce);
    const mine = b64(clientProof(code, { clientPub, serverPub, clientNonce, serverNonce }));
    return {
      base,
      async wait() {
        await fetch(`${base}/move/wait`, { method: "POST", headers: { "x-ducter-code": mine }, signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
      },
      async send(file, meta) {
        try {
          const sr = await fetch(`${base}/move/send`, {
            method: "POST",
            headers: { "content-type": "application/octet-stream", "x-ducter-code": mine, "x-ducter-move": seal(key, sendAad(clientNonce, serverNonce), { v: 2, ...meta }) },
            body: Bun.file(file),
            signal: AbortSignal.timeout(WAIT_MS),
            timeout: false, // Bun's own 5 minutes without a byte: the check of a large Log takes longer
          } as RequestInit);
          const a = (await sr.json().catch(() => ({}))) as { said?: unknown; sig?: unknown; error?: unknown };
          if (!sr.ok) return { ok: false, error: sr.status === 403 ? "wrong_code" : "refused", detail: typeof a.error === "string" ? a.error : `send ${sr.status}` };
          if (typeof a.said !== "string" || typeof a.sig !== "string" || !sameBytes(unb64(a.sig), signed(key, a.said))) return { ok: false, error: "refused", detail: "its answer isn't its own" };
          const said = JSON.parse(a.said) as { ok: boolean; id: string; error?: string; files: number; events: number; relocked: number; ways: ReachWay[] };
          if (!said.ok || said.id !== meta.id) return { ok: false, error: "refused", detail: said.error ?? "another move" };
          return { ok: true, files: said.files, events: said.events, relocked: said.relocked, ways: said.ways };
        } catch (e) {
          return { ok: false, error: "connection", detail: (e as Error).message };
        }
      },
    };
  } catch (e) {
    return { ok: false, error: "connection", detail: (e as Error).message };
  }
}
