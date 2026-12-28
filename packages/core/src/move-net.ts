// D1211 (design/box.md): the address one computer of a move types for the other, and the one rule about
// http: only between private addresses, judged by what the name resolves to. The transfer is encrypted
// either way (move-wire.ts); https anywhere.
import { lookup } from "node:dns/promises";
import { networkInterfaces } from "node:os";
import { normalizeBase as wayBase } from "@ducter/protocol/src/reach.ts";

/** 10/8, 172.16/12, 192.168/16, 169.254/16, 127/8, a tailnet's 100.64/10; ::1, fe80::/10, fc00::/7. */
export function isPrivateIp(ip: string): boolean {
  const a = ip.toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "").replace(/^::ffff:(?=\d+\.)/, "");
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(a);
  if (v4) {
    const [x, y] = [Number(v4[1]), Number(v4[2])];
    return x === 10 || x === 127 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && y >= 64 && y <= 127);
  }
  return a === "::1" || (a.includes(":") && /^(fe[89ab]|f[cd])/.test(a));
}

export type Resolve = (host: string) => Promise<string[]>;
export const resolveHost: Resolve = async (host) => (await lookup(host, { all: true })).map((r) => r.address);

const hostOf = (url: string) => new URL(url).hostname.replace(/^\[|\]$/g, "");

/** https anywhere; http only when every address the name has is private. */
export async function mayDial(url: string, resolve: Resolve = resolveHost): Promise<"ok" | "public" | "unknown"> {
  if (url.startsWith("https:")) return "ok";
  try {
    const ips = await resolve(hostOf(url));
    return ips.length && ips.every(isPrivateIp) ? "ok" : ips.length ? "public" : "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * The other end of the same rule. A relay next door (Caddy, a tunnel's or Tailscale's own helper) says who
 * it speaks for and how it was reached; one farther away can say anything, and is itself the public one.
 */
export function maySend(req: Request, peer: string | undefined): boolean {
  if (!peer || !isPrivateIp(peer)) return false;
  if (/^https/i.test(req.headers.get("x-forwarded-proto") ?? "") || req.headers.has("cf-ray")) return true;
  const last = req.headers.get("x-forwarded-for")?.split(",").pop()?.trim();
  return !last || isPrivateIp(last);
}

/** An http(s) base from what a person typed or a page was opened by; undefined when it is neither. */
export function normalizeBase(address: string): string | undefined {
  const s = address.trim();
  if (!s || s.length > 300) return undefined;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password) return undefined;
    if (!/^[a-z]+:\/\//i.test(s) && nearby(u.hostname)) u.protocol = "http:";
    u.pathname = u.pathname.replace(/\/+$/, "").replace(/\/(app|move|pair|ws|worker)$/, "");
    u.search = u.hash = "";
    return wayBase(u.toString());
  } catch {
    return undefined;
  }
}
/** Typed without http or https: a home network's own names and numbers have no certificate. */
const nearby = (host: string) => isPrivateIp(host) || /^localhost$|\.local$|\.lan$|\.home\.arpa$/i.test(host) || !/[.:]/.test(host);

/** This computer's own addresses another one on the same network could open, the likeliest first. */
export function ownAddresses(nets: ReturnType<typeof networkInterfaces> = networkInterfaces()): string[] {
  const all = Object.values(nets).flatMap((l) => l ?? []);
  const v4 = all.filter((n) => !n.internal && n.family === "IPv4" && isPrivateIp(n.address) && !n.address.startsWith("169.254.")).map((n) => n.address);
  const rank = (a: string) => (a.startsWith("192.168.") ? 0 : a.startsWith("10.") ? 1 : a.startsWith("172.") ? 2 : 3);
  return [...new Set(v4)].sort((a, b) => rank(a) - rank(b));
}
export const isLoopbackHost = (h: string | undefined) => !h || /^(127\.|localhost$|\[?::1\]?$)/.test(h);
export const isLoopback = (base: string) => isLoopbackHost(hostOf(base));
/** An address on this computer's own network card: nothing answers there while Ducter listens only to itself. */
export const onOwnCard = (base: string, nets: ReturnType<typeof networkInterfaces> = networkInterfaces()) => Object.values(nets).some((l) => l?.some((n) => !n.internal && n.address === hostOf(base)));

/** A request's body, read no further than `max` bytes whatever it says of itself: a stranger may be sending it. */
export async function bodyWithin(req: Request, max: number): Promise<Uint8Array | undefined> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return undefined;
  const parts: Uint8Array[] = [];
  let n = 0;
  for await (const b of req.body ?? []) {
    if ((n += b.length) > max) return undefined; // leaving the loop ends the stream
    parts.push(b);
  }
  return parts.length === 1 ? parts[0]! : new Uint8Array(Buffer.concat(parts));
}
/** The same as JSON; undefined when it is too long or not JSON. */
export async function jsonWithin(req: Request, max: number): Promise<unknown> {
  try {
    const b = await bodyWithin(req, max);
    return b && JSON.parse(new TextDecoder().decode(b));
  } catch {
    return undefined;
  }
}
