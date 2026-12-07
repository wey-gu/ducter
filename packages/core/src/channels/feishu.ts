// D622: Feishu / Lark, through the person's own self-built app (企业自建应用) on the official
// open platform. Events arrive over the long connection (WebSocket): the home dials out, so there is
// no public address, no webhook and no third-party SDK. The app talks as itself, never as the person.
//
// The wire protocol is documented by the open platform and is small: a protobuf Frame over the
// socket (method 0 = control/ping, 1 = data), an ack echoing the frame's ids with `{"code":200}`
// once the event was handled (Feishu resends unacked events), and the event itself as JSON in the
// frame's payload. The ack must go out within 3 s.
//
// Tokens ride only in the Authorization header; no error or log line here ever carries one.
import { randomUUID } from "node:crypto";
import { parseMarkdown } from "./format.ts";
import { ChannelError, RetryAfter, type BotInfo, type BoundEvent, type Channel, type ChannelEvents, type InFile, type MissedSource, type OutPart } from "./port.ts";

/** The two open platforms one card covers: feishu.cn in China, larksuite.com elsewhere. */
export const FEISHU_ORIGIN = "https://open.feishu.cn";
export const LARK_ORIGIN = "https://open.larksuite.com";
export type FeishuDomain = "feishu" | "lark";
export const feishuOrigin = (d: FeishuDomain = "feishu") => (d === "lark" ? LARK_ORIGIN : FEISHU_ORIGIN);
/** D622: opens the app's one-to-one chat with the person in Feishu (or Lark). */
export const feishuAppLink = (appId: string, d: FeishuDomain = "feishu") => `${d === "lark" ? "https://applink.larksuite.com" : "https://applink.feishu.cn"}/client/bot/open?appId=${encodeURIComponent(appId)}`;

/** The longest text one Feishu message carries (its body limit is 150 KB; this leaves room for JSON escaping). */
export const FEISHU_MAX_TEXT = 20_000;
/** D622: what the person asks for when making the app; Settings shows the same names. */
export const FEISHU_SCOPES = ["im:message.p2p_msg:readonly", "im:message:send_as_bot", "im:message:update"] as const;
export const FEISHU_EVENTS = ["im.message.receive_v1"] as const;
/**
 * D884: what a group needs on top, for the partner @-mentioned there and a group bound
 * to an Auto's inbox (research/235 §5): every message in the groups the bot is in (also what lets a
 * group's history be read back), reading a message's pictures and files and its history, a group's
 * name, and the person's tenant-wide user ID (people.md's `feishu_user_id`). The same one event
 * carries them; nothing else is subscribed.
 */
export const FEISHU_GROUP_SCOPES = ["im:message.group_msg", "im:message:readonly", "im:chat:readonly", "contact:user.employee_id:readonly"] as const;
/** The largest picture or file fetched from a message (the resources API serves under 100 MB whole). */
export const FEISHU_MAX_DOWNLOAD = 50 * 1024 * 1024;
/** At most this many pages of a group's history are read back after a drop (50 a page). */
const MISSED_PAGES = 20;

export interface FeishuOpts {
  appId: string;
  appSecret: string;
  domain?: FeishuDomain;
  /** Tests: the open platform's origin (never a real one). */
  base?: string;
  fetch?: typeof fetch;
  WebSocket?: typeof WebSocket;
  backoffMs?: number;
  /** Tests: shorten the server's ping interval. */
  pingMs?: number;
}

type Json = Record<string, unknown>;
/** A mention's id is an object in the event ({open_id, union_id, user_id}) and a string in the history. */
type FeishuMention = { key?: string; name?: string; id?: string | { open_id?: string } };
type FeishuMessage = {
  message_id?: string;
  root_id?: string;
  parent_id?: string;
  thread_id?: string;
  create_time?: string;
  chat_id?: string;
  chat_type?: string;
  message_type?: string;
  content?: string;
  mentions?: FeishuMention[];
};
/** One message as im/v1/messages lists a chat's (or a thread's) history. */
type FeishuItem = {
  message_id?: string;
  root_id?: string;
  parent_id?: string;
  thread_id?: string;
  create_time?: string;
  chat_id?: string;
  msg_type?: string;
  deleted?: boolean;
  sender?: { id?: string; id_type?: string; sender_type?: string };
  body?: { content?: string };
  mentions?: FeishuMention[];
};
const mentionId = (x: FeishuMention) => (typeof x.id === "string" ? x.id : x.id?.open_id);
/** Feishu's create_time (milliseconds) as Slack writes a time ("seconds.micro"), for ordering. */
export const feishuAt = (ms: string | undefined) => {
  const n = Number(ms);
  if (!ms || !Number.isFinite(n) || n <= 0) return undefined;
  return `${Math.floor(n / 1000)}.${String((n % 1000) * 1000).padStart(6, "0")}`;
};
type FeishuEvent = {
  header?: { event_id?: string; event_type?: string; create_time?: string; app_id?: string; tenant_key?: string };
  event?: { sender?: { sender_id?: { open_id?: string; union_id?: string; user_id?: string }; sender_type?: string; tenant_key?: string }; message?: FeishuMessage };
};

// ---------- the long connection's protobuf Frame ----------

export interface FeishuFrame {
  seqId: number;
  logId: number;
  service: number;
  method: number;
  /** The header { key, value } pairs, in order. */
  headers: [string, string][];
  payload: Uint8Array;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function varint(out: number[], n: number) {
  let v = Math.max(0, Math.floor(n));
  for (;;) {
    const b = v & 0x7f;
    v = Math.floor(v / 128);
    out.push(v ? b | 0x80 : b);
    if (!v) return;
  }
}
function tag(out: number[], field: number, wire: number) {
  varint(out, (field << 3) | wire);
}
function field(out: number[], field: number, bytes: Uint8Array) {
  tag(out, field, 2);
  varint(out, bytes.length);
  for (const b of bytes) out.push(b);
}
/** The protobuf a Header is: key = 1, value = 2. */
function headerBytes(key: string, value: string): Uint8Array {
  const out: number[] = [];
  field(out, 1, enc.encode(key));
  field(out, 2, enc.encode(value));
  return Uint8Array.from(out);
}
/** The protobuf a Frame is: seq 1, log 2, service 3, method 4, headers 5, payload 8. */
export function encodeFeishuFrame(f: FeishuFrame): Uint8Array {
  const out: number[] = [];
  tag(out, 1, 0);
  varint(out, f.seqId);
  tag(out, 2, 0);
  varint(out, f.logId);
  tag(out, 3, 0);
  varint(out, f.service);
  tag(out, 4, 0);
  varint(out, f.method);
  for (const [k, v] of f.headers) field(out, 5, headerBytes(k, v));
  if (f.payload.length) field(out, 8, f.payload);
  return Uint8Array.from(out);
}

function readVarint(b: Uint8Array, at: { i: number }): number | undefined {
  let v = 0;
  let shift = 0;
  for (;;) {
    const x = b[at.i++];
    if (x === undefined) return undefined;
    v += (x & 0x7f) * 2 ** shift;
    if (!(x & 0x80)) return v;
    shift += 7;
    if (shift > 53) return undefined;
  }
}
function readHeader(b: Uint8Array): [string, string] {
  let key = "";
  let value = "";
  const at = { i: 0 };
  while (at.i < b.length) {
    const t = readVarint(b, at);
    if (t === undefined) break;
    const field = Math.floor(t / 8);
    const wire = t & 7;
    if (wire === 2) {
      const n = readVarint(b, at);
      if (n === undefined || at.i + n > b.length) break;
      const s = dec.decode(b.subarray(at.i, at.i + n));
      at.i += n;
      if (field === 1) key = s;
      else if (field === 2) value = s;
    } else if (wire === 0) {
      if (readVarint(b, at) === undefined) break;
    } else if (wire === 1) at.i += 8;
    else if (wire === 5) at.i += 4;
    else break;
  }
  return [key, value];
}
export function decodeFeishuFrame(b: Uint8Array): FeishuFrame {
  const f: FeishuFrame = { seqId: 0, logId: 0, service: 0, method: 0, headers: [], payload: new Uint8Array() };
  const at = { i: 0 };
  while (at.i < b.length) {
    const t = readVarint(b, at);
    if (t === undefined) break;
    const field = Math.floor(t / 8);
    const wire = t & 7;
    if (wire === 0) {
      const v = readVarint(b, at);
      if (v === undefined) break;
      if (field === 1) f.seqId = v;
      else if (field === 2) f.logId = v;
      else if (field === 3) f.service = v;
      else if (field === 4) f.method = v;
    } else if (wire === 2) {
      const n = readVarint(b, at);
      if (n === undefined || at.i + n > b.length) break;
      const bytes = b.subarray(at.i, at.i + n);
      at.i += n;
      if (field === 5) f.headers.push(readHeader(bytes));
      else if (field === 8) f.payload = bytes.slice();
    } else if (wire === 1) at.i += 8;
    else if (wire === 5) at.i += 4;
    else break;
  }
  return f;
}
export const frameHeader = (f: FeishuFrame, key: string) => f.headers.find(([k]) => k === key)?.[1];

/** The ack: the same ids and headers, plus biz_rt, and `{"code":200}` (Feishu resends until it sees it). */
export function feishuAck(f: FeishuFrame, bizRt: number): Uint8Array {
  return encodeFeishuFrame({
    seqId: f.seqId,
    logId: f.logId,
    service: f.service,
    method: f.method,
    headers: [...f.headers, ["biz_rt", String(Math.max(0, Math.round(bizRt)))]],
    payload: enc.encode('{"code":200,"headers":null,"data":null}'),
  });
}
/** A keep-alive control frame; the server answers a pong. */
export function feishuPing(service: number): Uint8Array {
  return encodeFeishuFrame({ seqId: 0, logId: 0, service, method: 0, headers: [["type", "ping"]], payload: new Uint8Array() });
}
function feishuPong(f: FeishuFrame): Uint8Array {
  return encodeFeishuFrame({ seqId: f.seqId, logId: f.logId, service: f.service, method: 0, headers: [["type", "pong"]], payload: new Uint8Array() });
}

/** Frames larger than one packet carry sum/seq headers and the same message_id; join them in order. */
class Reassembler {
  private buf = new Map<string, { at: number; parts: (Uint8Array | undefined)[] }>();
  push(id: string, sum: number, seq: number, payload: Uint8Array): Uint8Array | undefined {
    if (sum <= 1 || seq < 0 || seq >= sum) return payload;
    const now = Date.now();
    for (const [k, v] of this.buf) if (now - v.at > 5_000) this.buf.delete(k);
    let e = this.buf.get(id);
    if (!e || e.parts.length !== sum) this.buf.set(id, (e = { at: now, parts: Array.from({ length: sum }) }));
    e.parts[seq] = payload;
    if (e.parts.some((p) => p === undefined)) return undefined;
    const all = e.parts as Uint8Array[];
    this.buf.delete(id);
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of all) (out.set(p, at), (at += p.length));
    return out;
  }
}

// ---------- the open API ----------

const TOKEN_CODES = new Set([10003, 10005, 10014, 20005, 99991661, 99991663, 99991664, 99991668]);
const SETUP_CODES = new Set([230006, 230027, 99991672]);
const BLOCKED_CODES = new Set([230002, 230013, 230029, 230035, 230053, 232009]);
const RATE_CODE = 230020;

export function createFeishu(o: FeishuOpts): Channel {
  const f = o.fetch ?? fetch;
  const WS = o.WebSocket ?? WebSocket;
  const domain: FeishuDomain = o.domain === "lark" ? "lark" : "feishu";
  const origin = (o.base ?? feishuOrigin(domain)).replace(/\/+$/, "");
  const api = `${origin}/open-apis`;
  const appId = o.appId.trim();
  const appSecret = o.appSecret.trim();
  let running = false;
  let sock: WebSocket | undefined;
  let events: ChannelEvents | undefined;
  let me: BotInfo | undefined;
  let token: { value: string; until: number } | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;

  const note = (what: string) => console.info(`[feishu] ${what}`);
  const apiError = (code: number, msg: string, method: string): never => {
    if (TOKEN_CODES.has(code)) throw new ChannelError("token", `Feishu refused the token (${method})`);
    if (code === RATE_CODE) throw new RetryAfter(1000);
    if (SETUP_CODES.has(code)) throw new ChannelError("setup", `Feishu: ${msg} (${method})`);
    if (BLOCKED_CODES.has(code)) throw new ChannelError("blocked", `Feishu: ${msg} (${method})`);
    throw new ChannelError("refused", `Feishu: ${msg || `error ${code}`} (${method})`);
  };

  const accessToken = async (): Promise<string> => {
    if (token && Date.now() < token.until) return token.value;
    let res: Response;
    try {
      res = await f(`${api}/auth/v3/tenant_access_token/internal`, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
      });
    } catch {
      throw new ChannelError("network", "Feishu can't be reached (tenant_access_token)");
    }
    let j: { code?: number; msg?: string; tenant_access_token?: string; expire?: number };
    try {
      j = (await res.json()) as typeof j;
    } catch {
      throw new ChannelError("network", `Feishu answered ${res.status} (tenant_access_token)`);
    }
    if (!res.ok || j.code !== 0 || !j.tenant_access_token) {
      if (res.status === 429) throw new RetryAfter(Math.max(1, Number(res.headers.get("retry-after")) || 1) * 1000);
      if (res.status >= 500) throw new ChannelError("network", `Feishu answered ${res.status} (tenant_access_token)`);
      return apiError(Number(j.code ?? res.status), String(j.msg ?? "no token"), "tenant_access_token");
    }
    // The server's lifetime is seconds; keep a minute of slack and refresh on the first refusal.
    const life = Math.max(60, Number(j.expire ?? 7200));
    token = { value: j.tenant_access_token, until: Date.now() + (life - 60) * 1000 };
    return token.value;
  };

  const call = async <T extends Json>(method: string, path: string, body?: Json, retried = false): Promise<T> => {
    const t = await accessToken();
    let res: Response;
    try {
      res = await f(`${api}${path}`, {
        method,
        headers: { authorization: `Bearer ${t}`, "content-type": "application/json; charset=utf-8" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new ChannelError("network", `Feishu can't be reached (${method} ${path.split("?")[0]})`);
    }
    if (res.status === 429) throw new RetryAfter(Math.max(1, Number(res.headers.get("retry-after")) || 1) * 1000);
    if (res.status === 401) throw new ChannelError("token", `Feishu refused the token (${method})`);
    if (res.status >= 500) throw new ChannelError("network", `Feishu answered ${res.status} (${method})`);
    let j: { code?: number; msg?: string } & T;
    try {
      j = (await res.json()) as typeof j;
    } catch {
      throw new ChannelError("network", `Feishu answered ${res.status} (${method})`);
    }
    if (j.code === 0) return j;
    const code = Number(j.code ?? res.status);
    if (!retried && TOKEN_CODES.has(code)) {
      token = undefined;
      return call<T>(method, path, body, true);
    }
    return apiError(code, String(j.msg ?? ""), `${method} ${path.split("?")[0]}`);
  };

  /** The WebSocket URL and its service id, from the open platform (app id and secret here). */
  const endpoint = async (): Promise<{ url: string; service: number; pingMs: number }> => {
    let res: Response;
    try {
      res = await f(`${origin}/callback/ws/endpoint`, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8", locale: "zh" },
        body: JSON.stringify({ AppID: appId, AppSecret: appSecret, ClientAssertion: "" }),
      });
    } catch {
      throw new ChannelError("network", "Feishu's long connection can't be reached");
    }
    let j: { code?: number; msg?: string; data?: { URL?: string; ClientConfig?: { PingInterval?: number } } };
    try {
      j = (await res.json()) as typeof j;
    } catch {
      throw new ChannelError("network", `Feishu answered ${res.status} (ws/endpoint)`);
    }
    if (!res.ok || j.code !== 0 || !j.data?.URL) {
      if (res.status === 429) throw new RetryAfter(Math.max(1, Number(res.headers.get("retry-after")) || 1) * 1000);
      if (res.status >= 500) throw new ChannelError("network", `Feishu answered ${res.status} (ws/endpoint)`);
      return apiError(Number(j.code ?? res.status), String(j.msg ?? "no long connection"), "ws/endpoint");
    }
    let service = 0;
    try {
      service = Number(new URL(j.data.URL).searchParams.get("service_id") ?? 0);
    } catch {
      throw new ChannelError("setup", "Feishu gave no long connection address");
    }
    const secs = Number(j.data.ClientConfig?.PingInterval ?? 120);
    return { url: j.data.URL, service, pingMs: o.pingMs ?? Math.max(1, secs > 0 ? secs : 120) * 1000 };
  };

  const botInfo = async (): Promise<{ open_id?: string; app_name?: string; activate_status?: number }> => {
    const r = await call<{ bot?: { open_id?: string; app_name?: string; activate_status?: number } }>("GET", "/bot/v3/info");
    return r.bot ?? {};
  };

  const textOf = (m: FeishuMessage): string | undefined => {
    let c: Record<string, unknown>;
    try {
      c = JSON.parse(m.content ?? "{}") as Record<string, unknown>;
    } catch {
      return undefined;
    }
    if (m.message_type === "text") {
      let text = String(c.text ?? "");
      // The person's @ of the bot (or anyone) is structure, not words; only the bot's own is dropped.
      for (const x of m.mentions ?? []) if (x.key) text = text.split(x.key).join(me && mentionId(x) === me.id ? "" : x.name ? `@${x.name}` : "");
      return text.replace(/^\s+/, "");
    }
    if (m.message_type === "post") {
      // Rich text: its title and each paragraph's words. Pictures are said as a bracket, never guessed.
      const parts: string[] = [];
      if (c.title) parts.push(String(c.title));
      for (const line of (c.content as unknown[]) ?? []) {
        if (!Array.isArray(line)) continue;
        const words = line
          .map((el) => {
            const x = el as { tag?: string; text?: string; href?: string; user_name?: string };
            if (x.tag === "text" || x.tag === "md") return x.text ?? "";
            if (x.tag === "a") return x.href ? `${x.text ?? x.href} (${x.href})` : (x.text ?? "");
            if (x.tag === "at") return x.user_name ? `@${x.user_name}` : "";
            if (x.tag === "img") return "[picture]";
            return "";
          })
          .join("");
        if (words.trim()) parts.push(words);
      }
      return parts.join("\n");
    }
    // A picture, a file, a video or a voice message has no words of its own: its file is what it says.
    if (m.message_type === "image" || m.message_type === "file" || m.message_type === "media" || m.message_type === "audio") return "";
    return undefined;
  };

  /** One picture or file of a message, fetched only when asked for (im:message:readonly; the bot in that chat). */
  const resource = (messageId: string, key: string, type: "image" | "file", name: string): InFile => ({
    name,
    async fetch() {
      const t = await accessToken();
      let res: Response;
      try {
        res = await f(`${api}/im/v1/messages/${encodeURIComponent(messageId)}/resources/${encodeURIComponent(key)}?type=${type}`, { headers: { authorization: `Bearer ${t}` } });
      } catch {
        throw new ChannelError("network", "Feishu can't be reached (resources)");
      }
      if (res.status === 429) throw new RetryAfter(Math.max(1, Number(res.headers.get("x-ogw-ratelimit-reset") ?? res.headers.get("retry-after")) || 1) * 1000);
      // An error is JSON; the file itself is bytes.
      if (!res.ok || (res.headers.get("content-type") ?? "").includes("application/json")) {
        const j = (await res.json().catch(() => ({}))) as { code?: number; msg?: string };
        return apiError(Number(j.code ?? res.status), String(j.msg ?? "no file"), "resources");
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > FEISHU_MAX_DOWNLOAD) throw new ChannelError("refused", "Feishu: the file is too large to keep");
      return bytes;
    },
  });
  /** The pictures and files a message carries: an image, a file, a video or voice, or pictures inside rich text. */
  const filesOf = (messageId: string, type: string | undefined, content: string | undefined): InFile[] => {
    let c: Record<string, unknown>;
    try {
      c = JSON.parse(content ?? "{}") as Record<string, unknown>;
    } catch {
      return [];
    }
    if (type === "image" && typeof c.image_key === "string") return [resource(messageId, c.image_key, "image", "image.png")];
    if ((type === "file" || type === "media" || type === "audio") && typeof c.file_key === "string")
      return [resource(messageId, c.file_key, "file", typeof c.file_name === "string" && c.file_name ? c.file_name : type === "audio" ? "voice.opus" : "file")];
    if (type === "post") {
      const out: InFile[] = [];
      for (const line of (c.content as unknown[]) ?? []) {
        if (!Array.isArray(line)) continue;
        for (const el of line) {
          const x = el as { tag?: string; image_key?: string; file_key?: string };
          if (x.tag === "img" && x.image_key) out.push(resource(messageId, x.image_key, "image", "image.png"));
          else if (x.tag === "media" && x.file_key) out.push(resource(messageId, x.file_key, "file", "file"));
        }
      }
      return out;
    }
    return [];
  };
  const mentionsMe = (ms: FeishuMention[] | undefined) => !!me && (ms ?? []).some((x) => mentionId(x) === me!.id);

  /** A group message as a channel binding reads it: people's own words, never an @ of the bot (that one is the partner's). */
  const boundOf = (m: { id: string; chat: string; root?: string; at?: string; from: string; alt: string[]; type?: string; content?: string; mentions?: FeishuMention[] }): BoundEvent | undefined => {
    if (mentionsMe(m.mentions)) return undefined;
    const text = textOf({ ...(m.type ? { message_type: m.type } : {}), ...(m.content ? { content: m.content } : {}), ...(m.mentions ? { mentions: m.mentions } : {}) }) ?? "";
    const files = filesOf(m.id, m.type, m.content);
    if (!text.trim() && !files.length) return undefined;
    const thread = m.root && m.root !== m.id ? m.root : undefined;
    return { kind: "message", chat: m.chat, ts: m.id, ...(m.at ? { at: m.at } : {}), ...(thread ? { thread } : {}), from: { id: m.from, ...(m.alt.length ? { alt: m.alt } : {}) }, ...(text.trim() ? { text } : {}), ...(files.length ? { files } : {}) };
  };

  const onEvent = async (j: FeishuEvent, on: ChannelEvents) => {
    const type = j.header?.event_type;
    if (type !== "im.message.receive_v1") return note(`ignored: event ${type ?? "(none)"}`);
    const m = j.event?.message;
    const sender = j.event?.sender;
    if (!m?.message_id || !m.chat_id || !sender?.sender_id?.open_id) return note("ignored: a message with no sender or chat");
    if (sender.sender_type !== "user") return note("ignored: a message from an app");
    const openId = sender.sender_id.open_id;
    const files = filesOf(m.message_id, m.message_type, m.content);
    if (m.chat_type === "p2p") {
      const text = textOf(m) ?? "";
      if (!text.trim() && !files.length) return note("ignored: a message with no words");
      note("received: a direct message");
      const parent = m.parent_id && m.parent_id !== m.message_id ? m.parent_id : undefined;
      await on.message({
        id: m.message_id,
        // The open_id is where a reply goes (`receive_id_type=open_id`); the chat_id is the window
        // the event came from. A direct chat's open_id is stable across devices; the chat_id is not
        // what Feishu's send API takes for a person.
        chat: openId,
        from: { id: openId, name: "" },
        direct: true,
        text,
        ...(parent ? { replyTo: parent } : {}),
        ...(files.length ? { files } : {}),
      });
      return;
    }
    // D884: a group (a topic group too). A group bound to an Auto's inbox takes its
    // people's messages first; an @ of the bot is the partner's (D531's shape); a reply in a thread
    // goes on to the hub, which takes it only in a thread a partner answers in (D571).
    const root = m.root_id && m.root_id !== m.message_id ? m.root_id : undefined;
    if (on.bound) {
      const alt = [sender.sender_id.user_id, sender.sender_id.union_id].filter((x): x is string => !!x);
      const at = feishuAt(m.create_time ?? j.header?.create_time);
      const d = boundOf({ id: m.message_id, chat: m.chat_id, ...(m.root_id ? { root: m.root_id } : {}), ...(at ? { at } : {}), from: openId, alt, ...(m.message_type ? { type: m.message_type } : {}), ...(m.content ? { content: m.content } : {}), ...(m.mentions ? { mentions: m.mentions } : {}) });
      if (d && (await on.bound(d))) return note("taken: a message in a bound group");
    }
    const mention = mentionsMe(m.mentions);
    if (!mention && !root) return; // a group's own talk: none of the partner's, and no journal line for each
    const text = textOf(m) ?? "";
    if (!text.trim() && !files.length) return note("ignored: a group message with no words");
    note(mention ? "received: a mention in a group" : "received: a reply in a group thread");
    await on.message({
      id: m.message_id,
      chat: m.chat_id,
      from: { id: openId, name: "" },
      direct: false,
      ...(mention ? { mention: true } : {}),
      text,
      ...(root ? { replyTo: root } : {}),
      ...(files.length ? { files } : {}),
    });
  };

  /** One history read, waiting Feishu's 429 a few times at most. */
  const listPage = async (q: URLSearchParams) => {
    for (let tries = 1; ; tries++) {
      try {
        return await call<{ data?: { items?: FeishuItem[]; has_more?: boolean; page_token?: string } }>("GET", `/im/v1/messages?${q}`);
      } catch (err) {
        if (!(err instanceof RetryAfter) || tries >= 5) throw err;
        await new Promise((res) => setTimeout(res, Math.min(err.ms, 60_000)));
      }
    }
  };
  /** A chat's (or a thread's) messages, oldest first, paged (im:message:readonly with im:message.group_msg). */
  const list = async (type: "chat" | "thread", id: string, oldest: string): Promise<FeishuItem[]> => {
    const all: FeishuItem[] = [];
    let page: string | undefined;
    // start_time is seconds, and only for a chat (a thread is read whole and filtered).
    const start = Math.max(0, Math.floor(Number(oldest.split(".")[0]) || 0));
    for (let n = 0; n < MISSED_PAGES; n++) {
      const q = new URLSearchParams({ container_id_type: type, container_id: id, ...(type === "chat" ? { start_time: String(start) } : {}), sort_type: "ByCreateTimeAsc", page_size: "50", ...(page ? { page_token: page } : {}) });
      const r = await listPage(q);
      all.push(...(r.data?.items ?? []));
      page = r.data?.page_token || undefined;
      if (!r.data?.has_more || !page) break;
    }
    return all;
  };
  const asBound = (chat: string, items: FeishuItem[], oldest: string) =>
    items
      .filter((x) => x.message_id && x.sender?.sender_type === "user" && x.sender.id && !x.deleted)
      .map((x) => {
        const at = feishuAt(x.create_time);
        return boundOf({ id: x.message_id!, chat, ...(x.root_id ? { root: x.root_id } : {}), ...(at ? { at } : {}), from: x.sender!.id!, alt: [], ...(x.msg_type ? { type: x.msg_type } : {}), ...(x.body?.content ? { content: x.body.content } : {}), ...(x.mentions ? { mentions: x.mentions } : {}) });
      })
      .filter((e): e is BoundEvent => !!e && (!e.at || Number(e.at) > Number(oldest)));
  const missed: MissedSource = {
    async history(chat, oldest) {
      return asBound(chat, await list("chat", chat, oldest), oldest).filter((e) => !e.thread);
    },
    async replies(chat, thread, oldest) {
      // A reply in a thread (话题) is listed under the thread, not the chat: its thread_id is the
      // root message's. A plain quote-reply chain has none, and is in the chat's own list.
      const root = (await call<{ data?: { items?: FeishuItem[] } }>("GET", `/im/v1/messages/${encodeURIComponent(thread)}`).catch(() => undefined))?.data?.items?.[0];
      const items = root?.thread_id ? await list("thread", root.thread_id, oldest) : await list("chat", chat, oldest);
      return asBound(chat, items, oldest).filter((e) => e.thread === thread);
    },
    // Reactions are not read (owed: im.message.reaction.created_v1).
    async reactions() {
      return [];
    },
  };

  const handle = async (bytes: Uint8Array, reassemble: Reassembler, on: ChannelEvents) => {
    const frame = decodeFeishuFrame(bytes);
    if (frame.method === 0) {
      if (frameHeader(frame, "type") === "ping" && sock?.readyState === 1) sock.send(feishuPong(frame));
      return;
    }
    const sum = Number(frameHeader(frame, "sum") ?? 1);
    const seq = Number(frameHeader(frame, "seq") ?? 0);
    const id = frameHeader(frame, "message_id") ?? `${frame.logId}:${frame.seqId}`;
    const payload = reassemble.push(id, sum, seq, frame.payload);
    if (!payload) return; // more packets to come: no ack yet
    const started = Date.now();
    let j: FeishuEvent | undefined;
    try {
      j = JSON.parse(dec.decode(payload)) as FeishuEvent;
    } catch {
      note("ignored: a payload that isn't JSON");
    }
    let work = Promise.resolve();
    if (j) work = onEvent(j, on).catch((err) => console.warn("[feishu] an event:", (err as Error).message));
    // Feishu wants the ack within 3 s. The work is local (a Log append); if a name lookup or the
    // Log is slow, ack anyway rather than make Feishu send the event again.
    await Promise.race([work, new Promise<void>((r) => setTimeout(r, 2_500))]);
    if (sock?.readyState === 1) sock.send(feishuAck(frame, Date.now() - started));
  };

  const connect = async (on: ChannelEvents, first: { url: string; service: number; pingMs: number }) => {
    let pause = o.backoffMs ?? 2_000;
    let next: typeof first | undefined = first;
    while (running) {
      let ep = next;
      next = undefined;
      if (!ep) {
        try {
          ep = await endpoint();
        } catch (err) {
          if (err instanceof ChannelError && err.trouble === "network") {
            on.trouble("network");
            await new Promise((r) => setTimeout(r, err instanceof RetryAfter ? err.ms : pause));
            pause = Math.min(pause * 2, 60_000);
            continue;
          }
          if (err instanceof ChannelError) on.trouble(err.trouble === "token" ? "token" : err.trouble === "setup" ? "setup" : "network");
          else on.trouble("network");
          running = false;
          return;
        }
      }
      const reassemble = new Reassembler();
      let socket: WebSocket | undefined;
      const closed = new Promise<void>((resolve) => {
        const ws = new WS(ep!.url);
        socket = ws;
        sock = ws;
        try {
          ws.binaryType = "arraybuffer";
        } catch {
          /* the platform's default is fine */
        }
        ws.onopen = () => {
          pause = o.backoffMs ?? 2_000;
          on.trouble(undefined);
          // D856: each (re)connect reads back what a bound group said meanwhile.
          on.connected?.();
        };
        ws.onmessage = (m: MessageEvent) => {
          const data = m.data as unknown;
          const bytes = data instanceof Uint8Array ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : typeof data === "string" ? enc.encode(data) : undefined;
          if (!bytes) return note("ignored: a socket message that isn't bytes");
          void handle(bytes, reassemble, on).catch((err) => console.warn("[feishu] a frame:", (err as Error).message));
        };
        ws.onclose = () => resolve();
        ws.onerror = () => {};
      });
      // A ping keeps the connection open; a close clears it.
      if (ping) clearInterval(ping);
      ping = setInterval(() => {
        if (socket?.readyState === 1) socket.send(feishuPing(ep!.service));
      }, ep.pingMs);
      await closed;
      if (ping) clearInterval(ping), (ping = undefined);
      sock = undefined;
      if (running) await new Promise((r) => setTimeout(r, 250));
    }
  };

  return {
    kind: "feishu",
    // Text and edits, no buttons (Feishu cards need a card callback, owed). Pictures and files come
    // in; none go out yet, so `files` stays false. The hub then asks for a typed 好 / 先等等 as it
    // does in WeChat, and says Open in Ducter where it must.
    caps: { buttons: false, edit: true, typing: false, files: false, as: false, maxText: FEISHU_MAX_TEXT, maxDownload: FEISHU_MAX_DOWNLOAD, maxUpload: 0, silent: false },
    async start(on) {
      events = on;
      await accessToken();
      const ep = await endpoint();
      let info: { open_id?: string; app_name?: string; activate_status?: number };
      try {
        info = await botInfo();
      } catch (err) {
        if (err instanceof ChannelError && err.trouble === "token") throw new ChannelError("token", "Feishu refused the app's App ID or App Secret");
        if (err instanceof ChannelError && err.trouble === "setup") throw err;
        throw new ChannelError("setup", "Feishu can't read the bot: enable the bot capability and publish the app");
      }
      // 0 = waiting to be installed, 1 = tenant off, 3/4 = installed but not enabled, 5/6 = plan ended.
      if (info.activate_status !== undefined && info.activate_status !== 2) throw new ChannelError("setup", "Feishu's app isn't available to you yet: publish it and add yourself to its availability");
      me = { id: info.open_id || appId, name: info.app_name || (domain === "lark" ? "Lark" : "Feishu"), appId };
      running = true;
      void connect(on, ep);
      return me;
    },
    stop() {
      running = false;
      if (ping) clearInterval(ping), (ping = undefined);
      sock?.close();
      sock = undefined;
    },
    async send(chat, p: OutPart) {
      const text = plainText(p.text) || "…";
      const content = JSON.stringify({ text });
      // A group's chat_id (oc_…): an answer goes into the message's thread (reply_in_thread); a person's open_id: a quote.
      const group = chat.startsWith("oc_");
      if (p.replyTo) {
        try {
          const r = await call<{ data?: { message_id?: string } }>("POST", `/im/v1/messages/${encodeURIComponent(p.replyTo)}/reply`, { msg_type: "text", content, ...(group ? { reply_in_thread: true } : {}), uuid: randomUUID().slice(0, 50) });
          if (r.data?.message_id) return r.data.message_id;
        } catch (err) {
          // A message that was recalled can't be quoted; send plainly rather than lose the words.
          if (!(err instanceof ChannelError) || err.trouble !== "refused") throw err;
        }
      }
      const r = await call<{ data?: { message_id?: string } }>("POST", `/im/v1/messages?receive_id_type=${group ? "chat_id" : "open_id"}`, {
        receive_id: chat,
        msg_type: "text",
        content,
        // Feishu de-duplicates an hour of sends with the same uuid.
        uuid: randomUUID().slice(0, 50),
      });
      return r.data?.message_id ?? "";
    },
    async edit(_chat, id, p) {
      await call("PUT", `/im/v1/messages/${encodeURIComponent(id)}`, { msg_type: "text", content: JSON.stringify({ text: plainText(p.text) || "…" }) });
    },
    async typing() {},
    async answerTap() {},
    async chatName(chat) {
      const r = await call<{ data?: { name?: string } }>("GET", `/im/v1/chats/${encodeURIComponent(chat)}`).catch(() => undefined);
      return r?.data?.name || undefined;
    },
    missed,
    async sendFile() {
      throw new ChannelError("refused", "Feishu: files aren't sent yet");
    },
  };
}

/** The partner's light Markdown as plain text: markers gone, a link's address kept after its label. */
export function plainText(src: string): string {
  const p = parseMarkdown(src);
  let out = p.text;
  for (const s of [...p.spans].filter((x) => x.kind === "link").sort((a, b) => b.start - a.start)) {
    if (s.url && out.slice(s.start, s.end) !== s.url) out = `${out.slice(0, s.end)} (${s.url})${out.slice(s.end)}`;
  }
  return out;
}
