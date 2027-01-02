// The phone's connection to core: the device token (pairing), the authenticated HTTP API, and the
// client WebSocket with reconnect-by-cursor and an outbox that holds a task action until the server
// has said welcome. Messages (send, task_send) and answers to cards (decide) don't wait here: the
// app keeps them in its own outbox (outbox.ts, D543), durable on this device, until the home has
// them, and sends them again after every welcome (core dedupes by clientId; a closed card says how).
import type { BrowserScreenHints, ClientFrame, ClientShape, LetGo, ServerFrame } from "@ducter/protocol";
import { onHandParts, onHandWith, shapeFromBrowser, type OnHandParts } from "@ducter/protocol";

export interface DeviceRecord {
  token: string;
  deviceId: string;
  name: string;
  personaName?: string;
  pairedAt: string;
  /** D532: the home's key fingerprint, pinned at pairing (or at the first welcome after it): only an
   *  answer signed by this key can end the pairing. */
  fp?: string;
}

const KEY = "ducter.device.v1";

export const storage = {
  get(): DeviceRecord | undefined {
    try {
      const v = localStorage.getItem(KEY);
      return v ? (JSON.parse(v) as DeviceRecord) : undefined;
    } catch {
      return undefined;
    }
  },
  set(d: DeviceRecord) {
    try {
      localStorage.setItem(KEY, JSON.stringify(d));
    } catch {}
  },
  clear() {
    try {
      localStorage.removeItem(KEY);
    } catch {}
  },
};

/**
 * D532: a device paired before its record kept the home's key learns it from the first welcome on
 * an authenticated socket (only the home that issued this token says welcome to it). Never
 * replaced: a home whose key changed is the one case no signature reaches (用连接码连接).
 */
export function pinFp(fp: string) {
  const r = storage.get();
  if (r && !r.fp && fp) storage.set({ ...r, fp });
}

/** D1211: the Ducter this device asked for moved in at this address: its key takes the place of the new one's, and of no other. */
export function movePin(was: string, fp: string) {
  const r = storage.get();
  if (r && r.fp === was && fp) storage.set({ ...r, fp });
}

/** Where this Ducter lives: the directory of the page (/app, /pair → the base). */
export function baseUrl(href = location.href): URL {
  return new URL(".", href);
}

export function wsUrl(base: URL): string {
  const u = new URL("ws", base);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.href;
}

/** The code from a pairing link (…/pair#c=K7QM-4XPA), or "". */
export function codeFromHash(hash: string): string {
  const m = /(?:^#|&)c=([A-Za-z0-9-]+)/.exec(hash);
  return m ? m[1]!.toUpperCase() : "";
}

/** A name for this phone in `ducter devices`, from what the browser says it is. */
export function deviceName(ua = navigator.userAgent, touch = navigator.maxTouchPoints ?? 0): { name: string; platform: string } {
  // Safari on an iPad asks for desktop pages as a Mac; no Mac has a touch screen (D176).
  if (/Macintosh/.test(ua) && touch > 1) ua = ua.replace("Macintosh", "iPad");
  const platform = /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : /Macintosh/.test(ua) ? "macos" : "web";
  const model = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android phone" : "Browser";
  // The name is the model alone (D291): the iPhone and Android apps (apps/ios, apps/android) say
  // they are the app in the platform ("ios-app", "android-app"), a browser names itself there
  // ("ios-safari"); the card's art and its one line show which, never words glued to the name.
  if (/DucterApp\//.test(ua)) return { name: model, platform: `${platform}-app` };
  const browser = /CriOS|Chrome\//.test(ua) && !/Edg\//.test(ua) ? "chrome" : /FxiOS|Firefox\//.test(ua) ? "firefox" : /Edg\//.test(ua) ? "edge" : /Safari\//.test(ua) ? "safari" : "";
  return { name: model, platform: browser && platform !== "web" ? `${platform}-${browser}` : platform };
}

/** D263: a phone, tablet or foldable, said in the hello of a page on an iPhone, iPad or Android (never a computer's). */
export function myShape(ua = globalThis.navigator?.userAgent ?? "", touch = globalThis.navigator?.maxTouchPoints ?? 0, sc?: { width: number; height: number }, hints: BrowserScreenHints = screenHints()): ClientShape | undefined {
  const p = deviceName(ua, touch).platform;
  if (!p.startsWith("ios") && !p.startsWith("android")) return undefined;
  return shapeFromBrowser(ua, touch, sc ?? globalThis.screen ?? { width: 0, height: 0 }, hints);
}

/** D317: the screen's own word on folding, where the browser has it (Viewport Segments, Device Posture). */
export function screenHints(g: any = globalThis): BrowserScreenHints {
  const h: BrowserScreenHints = {};
  try {
    const segs = g.viewport?.segments ?? g.visualViewport?.segments;
    let n = Array.isArray(segs) ? segs.length : 0;
    const mq = g.matchMedia as ((q: string) => { matches: boolean }) | undefined;
    if (!n && mq) n = mq("(horizontal-viewport-segments: 2)").matches || mq("(vertical-viewport-segments: 2)").matches ? 2 : 0;
    if (n) h.segments = n;
    const posture = g.navigator?.devicePosture?.type;
    if (typeof posture === "string") h.posture = posture;
  } catch {}
  return h;
}

export type PairError ="invalid" | "expired" | "locked" | "unreachable";

export async function pair(base: URL, code: string, fetcher: typeof fetch = fetch): Promise<DeviceRecord | { error: PairError }> {
  const { name, platform } = deviceName();
  let res: Response;
  try {
    res = await fetcher(new URL("pair", base), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name, platform }) });
  } catch {
    return { error: "unreachable" };
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, string>;
  if (!res.ok) return { error: res.status === 429 ? "locked" : body.error === "expired" ? "expired" : res.status === 401 ? "invalid" : "unreachable" };
  return { token: body.token!, deviceId: body.deviceId!, name: body.name!, personaName: body.personaName, pairedAt: new Date().toISOString(), ...(body.fp ? { fp: body.fp } : {}) };
}

export interface Me {
  via: "local" | "device";
  personaName: string;
  deviceId?: string;
  deviceName?: string;
  /** apns: this home can notify the iPhone app; apnsVia: its own Apple key or the notification relay (D159). */
  push: { supported: boolean; publicKey?: string; apns?: boolean; apnsVia?: "key" | "relay"; relay?: "unreachable" };
}

export class Api {
  constructor(
    public base: URL,
    public token: () => string | undefined,
  ) {}
  async call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; data?: T }> {
    const headers: Record<string, string> = {};
    const tok = this.token();
    if (tok) headers.authorization = `Bearer ${tok}`;
    if (init.body !== undefined) headers["content-type"] = "application/json";
    try {
      const res = await fetch(new URL(path, this.base), { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
      const data = (await res.json().catch(() => undefined)) as T | undefined;
      return { status: res.status, data };
    } catch {
      return { status: 0 };
    }
  }
}

export type ConnStatus = "connecting" | "connected" | "offline";

const KEEP = new Set(["task_action"]);
const MSG = new Set(["send", "task_send", "decide", "pile_hand"]);
/** D1068: what else the person waits on (a task opened, a file, the workbench) makes the socket prove itself too. */
const ASKS = new Set([...MSG, "task_history", "task_index", "file_open", "wb"]);
/** D532 (the Mac's D520): quick at first, at most 5 s apart, 15 s once down for a minute; ±20%
 *  jitter, so devices behind one proxy don't all knock at once when their home comes back. */
const BACKOFF = [500, 500, 1000, 2000, 4000, 5000]; // D1324: three tries before anything is said (LINK_QUIET_MS)
const BACKOFF_LONG = 15_000;
const LONG_DOWN = 60_000;
export const backoff = (attempt: number, downFor: number, rand = Math.random, seen = false) => {
  // D1320: with somebody looking at the page it never slows down to 15 s.
  const base = downFor >= LONG_DOWN && !seen ? BACKOFF_LONG : BACKOFF[Math.min(attempt, BACKOFF.length - 1)]!;
  return Math.round(base * (0.8 + 0.4 * rand()));
};
/** D1057: how long a home that said it is restarting is dialled every second. */
export const BACK_SOON_MS = 3 * 60_000;
const LIVE_EVERY = 15_000;
const LIVE_DEAD = 45_000;
/** D543: a socket asked to prove it is alive (coming back, the network back, a message written)
 *  that hears nothing for this long is dead though it looks open (a phone that moved networks):
 *  closed and dialled again, instead of the 45 s the steady ping takes. */
export const PROBE_MS = 4_000;
/** D543: a dial that hasn't heard its welcome by then is dead too (opened into a dead network): let go and dialled again. */
export const WELCOME_WAIT_MS = 8_000;
/** A home that answers, slowly (its own work holds it up for seconds), is still there: a socket is
 *  given at least twice the slowest answer it lately took (a welcome after its dial, a pong), and a
 *  dial let go without its welcome doubles the next one's wait, up to the steady ping's limit.
 *  Without it a home that takes 9 s to welcome is dialled every 8 s and never kept (hel, 0.1.204),
 *  and every dial it can't keep up with is one more hello it must answer. */
export const patience = (base: number, slowest: number, missed = 0) => Math.min(LIVE_DEAD, Math.max(base, 2 * slowest) * 2 ** missed);

/** D1320: a dial younger than this is left alone when the person comes back (one return says so in up to three events). */
export const FRESH_DIAL_MS = 1_000;
/** ...and has this long to open. */
export const YOUNG_DIAL_MS = 2_500;
/** D1324: coming back, or the network back: an open socket has this long to answer (a slow home's longer, as ever). */
export const BACK_PROBE_MS = 2_500;
/** A wait that ends this late ran out while the page was asleep or busy: it says nothing of the line. */
const LATE_MS = 1_000;
/** A socket gone this soon after they came back went while they were away. */
const JUST_BACK_MS = 5_000;

/** D284: the page can unzip a gzipped frame (Safari 16.4+, every current browser). */
const CAN_GUNZIP = typeof DecompressionStream !== "undefined";
/** A gzipped frame's JSON, straight from its bytes. D1324: never through a Blob: WebKit reads one as a load of the
 *  page, and a reload of the page cancels every load the moment it starts ("The I/O read operation failed"). */
export const gunzip = async (buf: ArrayBuffer): Promise<string> => {
  const z = new DecompressionStream("gzip");
  const w = z.writable.getWriter();
  // A bad frame fails the read below; its writes failing too is the same news.
  w.write(new Uint8Array(buf)).catch(() => {});
  w.close().catch(() => {});
  const r = z.readable.getReader();
  const words = new TextDecoder();
  for (let s = ""; ; ) {
    const { done, value } = await r.read();
    if (done) return s + words.decode();
    s += words.decode(value, { stream: true });
  }
};

export class Connection {
  status: ConnStatus = "connecting";
  /** D1057: until then the home said it is restarting. */
  backSoon = 0;
  private ws?: WebSocket;
  private outbox: ClientFrame[] = [];
  /** D1183: a frame this page got and couldn't take, for the next hello; and frames asked for unzipped since. */
  notTaken = "";
  private plain = false;
  /** D1324: why the last socket that was welcomed went (or how this page began), said in the next hello. */
  private why: LetGo | "" = globalThis.performance?.getEntriesByType?.("navigation").some((n) => (n as PerformanceNavigationTiming).type === "reload") ? "reloaded" : "opened";
  /** The page is behind (hidden), and when it last came to the front. */
  private behind = false;
  private backAt = 0;
  private welcomed = false;
  /** #382: the hellos said on this socket that no welcome has answered yet. The home answers each
   *  hello with one welcome, in order, so a welcome that leaves one owed answers an earlier hello
   *  (a partner switched again before it came) and is not the conversation now asked for. */
  helloOwed = 0;
  private attempt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  /** D293: liveness, only with a home that answers pings (welcome.ping). */
  private live?: ReturnType<typeof setInterval>;
  private heardAt = 0;
  private dueAt = 0;
  /** The slowest answer the home lately gave (a welcome after its dial, a pong after its ping), ms. */
  slowest = 0;
  /** Dials let go in a row without their welcome (each doubles the next wait). */
  private missed = 0;
  /** The last dial never opened. */
  private unopened = false;
  private dialAt = 0;
  private pingAt = 0;
  /** Called with each frame written to a welcomed socket (the app tracks actions in flight). */
  onWritten?: (f: ClientFrame) => void;
  /** D532: a socket closed before its welcome (refused, or the home not up): the app may ask the
   *  home whether this device still stands there. A refusal alone never ends a pairing. */
  onRefused?: () => void;
  /** When the next try is due (0: none waiting), and since when the link has been down. */
  nextAt = 0;
  downSince = 0;

  constructor(
    private url: string,
    private token: () => string | undefined,
    private hello: () => ClientFrame,
    private onFrame: (f: ServerFrame) => void,
    private onStatus: (s: ConnStatus) => void,
    /** The waits before a socket is believed dead (tests make them short). */
    private waits: { welcome: number; probe: number } = { welcome: WELCOME_WAIT_MS, probe: PROBE_MS },
  ) {}

  /** An answer from the home that took `ms`: the slowest lately is remembered, easing back as faster ones come. */
  private answered(ms: number) {
    this.slowest = Math.max(ms, Math.round(this.slowest * 0.75));
  }

  private ping(ws: WebSocket) {
    if (!this.pingAt) this.pingAt = Date.now();
    this.pinged++;
    ws.send(JSON.stringify({ t: "ping" }));
  }

  start() {
    this.stopped = false;
    this.open();
    if (typeof document === "object") document.addEventListener("visibilitychange", this.wake);
    if (typeof addEventListener === "function") {
      addEventListener("online", this.online);
      // The iPhone and Android apps say when they come to the front (a web view's
      // visibilitychange doesn't always come): the same as coming back to the tab.
      addEventListener("ducterresume", this.wake);
      // D543: the window coming to the front (a desktop browser, an iPad's split view) too.
      addEventListener("focus", this.focused);
      // D-new: iOS restores a page from its back/forward cache without a visibilitychange; the
      // socket from before the restore may be half-open, so it proves itself like a return.
      addEventListener("pageshow", this.onPageShow);
    }
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.young);
    this.ws?.close();
    this.nextAt = 0;
    if (typeof document === "object") document.removeEventListener("visibilitychange", this.wake);
    if (typeof removeEventListener === "function") {
      removeEventListener("online", this.online);
      removeEventListener("ducterresume", this.wake);
      removeEventListener("focus", this.focused);
      removeEventListener("pageshow", this.onPageShow);
    }
  }

  /** D1320: the window clicked again was never away: a dial under way (a slow home's) is left to finish. */
  private focused = () => {
    if (!this.ws || this.welcomed) this.wake();
  };

  private onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) this.wake();
  };

  /** Coming back to the phone: reconnect now instead of waiting out the backoff. */
  private wake = (e?: Event) => {
    if (typeof document === "object" && document.visibilityState === "hidden") return void (this.behind = true);
    if (this.stopped) return;
    if (this.behind || e) this.backAt = Date.now();
    // D1324: down while nobody looked isn't a long outage on screen: what is said of it counts from now.
    if (this.behind && this.downSince) this.downSince = Date.now();
    this.behind = false;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) this.retryNow();
    // D1320: a dial still without its welcome was made before they came back, maybe into a network that is gone:
    // it is let go, and what it taught about waiting with it. Left alone, it held the page for up to 45 s, and
    // the next dial waited 15 s more: closing the app and opening it was the only quick way back.
    else if (!this.welcomed) {
      const ws = this.ws;
      const anew = () => {
        this.missed = this.slowest = 0;
        this.unopened = false;
        this.abandon(ws, "came back");
        this.retryNow();
      };
      if (Date.now() - this.dialAt >= FRESH_DIAL_MS) return anew();
      // Made in the moment before: it has a short while to open, in case the network came back after it.
      clearTimeout(this.young);
      this.young = setTimeout(() => this.ws === ws && !this.stopped && ws.readyState === WebSocket.CONNECTING && anew(), YOUNG_DIAL_MS);
    }
    // D543: an open socket after a sleep may be half-open (nothing closes it): it proves itself.
    else if (this.ws.readyState === WebSocket.OPEN) this.probe(Math.min(this.waits.probe, BACK_PROBE_MS));
  };

  /** D532: the network came back: a socket from before it went may be dead while it looks open. D1324: or alive, and
   *  only quiet (an idle one hears a pong every 15 s): it is asked, never cut for its silence. */
  private online = (e?: Event) => {
    if (this.stopped) return;
    this.missed = 0;
    this.unopened = false; // a new network: a dial into it starts from the plain wait
    this.wake(e);
  };

  private young?: ReturnType<typeof setTimeout>;
  private probing?: ReturnType<typeof setTimeout>;
  /** The home answers {t:"ping"} (welcome.ping). */
  private pings = false;
  /**
   * D543: asks the open socket to prove it is alive: a ping (to a home that answers them) and
   * PROBE_MS of silence at most. Silent: it is closed and dialled again, and what waits in the
   * app's outbox goes on the new one; a stalled link that would have recovered costs a redial,
   * never a lost or doubled message. D1129: only the pong of the newest ask's own ping ends it.
   * Anything else may have been on its way since before the link died, so it only gives the pong
   * behind it (a long answer on a slow line) that much time again.
   */
  probe(ms = this.waits.probe) {
    const ws = this.ws;
    if (this.stopped || !ws || ws.readyState !== WebSocket.OPEN || !this.welcomed) return;
    if (this.pings) this.ping(ws), (this.proof = this.pinged);
    if (!this.probing) this.listen(ws, ms);
  }

  private listen(ws: WebSocket, ms: number) {
    clearTimeout(this.probing);
    const wait = patience(ms, this.slowest);
    const due = Date.now() + wait;
    this.probing = setTimeout(() => {
      // D1324: its answer may be waiting behind this very timer: asked once more.
      if (Date.now() - due > LATE_MS) return (this.probing = undefined), this.probe(ms);
      this.abandon(ws, Date.now() - this.backAt < wait + JUST_BACK_MS ? "no answer on return" : "no answer");
    }, wait);
  }

  /** Pings sent and pongs heard on this socket (they come in order), and the pong that ends the probe. */
  private pinged = 0;
  private ponged = 0;
  private proof = 0;

  /** Retry now (the notice's button, coming back): a fresh dial, the backoff from its start. */
  retryNow() {
    if (this.stopped) return;
    if (this.ws && this.ws.readyState !== WebSocket.CLOSED) return;
    clearTimeout(this.timer);
    this.attempt = 0;
    this.nextAt = 0;
    this.open();
  }

  private setStatus(s: ConnStatus) {
    if (this.status !== s) (this.status = s), this.onStatus(s);
  }

  private open() {
    const tok = this.token();
    // A browser can't set headers on a WebSocket: the device token rides as a subprotocol.
    const ws = tok ? new WebSocket(this.url, ["ducter", tok]) : new WebSocket(this.url);
    this.ws = ws;
    this.welcomed = false;
    this.board = undefined;
    this.helloOwed = 0;
    this.dialAt = Date.now();
    this.pingAt = this.pinged = this.ponged = this.proof = 0;
    // D284: a large frame (a task's history) comes gzipped where the page can unzip it.
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      if (this.ws === ws) {
        this.unopened = false;
        clearTimeout(this.helloWait);
        this.helloWait = setTimeout(() => {
          if (this.welcomed || this.ws !== ws) return;
          this.missed++;
          this.abandon(ws, "no welcome");
        }, patience(this.waits.welcome, this.slowest, this.missed));
      }
      ws.send(JSON.stringify({ ...this.hello(), ...(CAN_GUNZIP && !this.plain ? { gzip: true } : {}), ...(this.why ? { why: this.why } : {}), changes: true })); // D1095
      if (this.ws === ws) this.helloOwed++;
    };
    clearTimeout(this.helloWait);
    this.helloWait = setTimeout(() => {
      if (this.welcomed || this.ws !== ws) return;
      // D1320: never opened, so it tells nothing of a slow home (one that comes free opens whichever dial is
      // there then): the next dials get twice as long, for a very slow line, and never more.
      this.unopened = true;
      this.abandon(ws, "no welcome");
    }, this.waits.welcome * (this.unopened ? 2 : 1));
    ws.onmessage = (m) => {
      this.heardAt = Date.now();
      const data = m.data as string | ArrayBuffer;
      if (typeof data === "string" && data.length < 40 && data.includes('"pong"')) this.ponged++;
      // D1129: its own pong ends the probe; anything else only shows the line was moving. A home
      // that answers no pings has only that to show.
      if (this.probing && (!this.pings || this.ponged >= this.proof)) clearTimeout(this.probing), (this.probing = undefined);
      else if (this.probing) this.listen(ws, this.waits.probe);
      if (typeof data === "string" && !this.unzipping) return this.take(data);
      // In order: a frame behind a gzipped one waits for it.
      this.unzipping++;
      this.inOrder = this.inOrder
        .then(async () => {
          // D1183: a frame that can't be unzipped is asked for again: a new socket says hello from
          // what this page holds, before a later frame can move its cursor past the hole.
          // It then asks for plain frames, so a page that can't unzip at all still hears everything.
          const text = typeof data === "string" ? data : await gunzip(data).catch((e) => void (this.notTaken = `a frame didn't unzip: ${String(e?.message ?? e).slice(0, 80)}`));
          if (this.ws !== ws) return;
          if (text === undefined) return (this.plain = true), this.abandon(ws, "bad frame");
          this.take(text);
        })
        .catch((err) => {
          console.error("[link] a frame wasn't taken:", err);
          this.notTaken = `a frame wasn't taken: ${String(err?.message ?? err).slice(0, 80)}`;
        })
        .finally(() => void this.unzipping--);
    };
    ws.onclose = () => this.closed(ws);
  }

  /**
   * D543: a socket found dead while it looks open (the probe, the steady ping, the network back) is
   * let go at once: close() on a half-open socket waits for a closing handshake that never comes
   * (Chrome held it 5 s to a minute in the measurements), so the page carries on as if it closed.
   */
  private abandon(ws: WebSocket, why: LetGo) {
    if (this.ws !== ws) return;
    ws.onmessage = null;
    try {
      ws.close();
    } catch {}
    this.closed(ws, why);
  }

  private helloWait?: ReturnType<typeof setTimeout>;

  private closed(ws: WebSocket, why?: LetGo) {
    if (this.ws !== ws) return;
    const hidden = typeof document === "object" && document.visibilityState === "hidden";
    this.why ||= why ?? (hidden || Date.now() - this.backAt < JUST_BACK_MS ? "put away" : "dropped");
    // D1324: somebody waits on this socket's answer (they came back, sent, opened something): dialled again at once.
    const waited = !!this.probing && this.welcomed;
    // Let go: its own close event, if it ever comes, is no longer this page's business.
    this.ws = undefined;
    clearTimeout(this.helloWait);
    clearTimeout(this.probing);
    this.probing = undefined;
    const refused = !this.welcomed;
    this.welcomed = false;
    clearInterval(this.live);
    if (this.stopped) return;
    if (!this.downSince) this.downSince = Date.now();
    this.setStatus(this.attempt === 0 && this.status === "connecting" ? "connecting" : "offline");
    // D1057: a home that said it is restarting is dialled every second for a few minutes.
    const wait = waited ? 0 : Date.now() < this.backSoon ? Math.round(1000 * (0.8 + 0.4 * Math.random())) : backoff(this.attempt++, Date.now() - this.downSince, Math.random, typeof document === "object" && document.visibilityState === "visible");
    this.nextAt = Date.now() + wait;
    this.timer = setTimeout(() => ((this.nextAt = 0), this.open()), wait);
    if (refused) this.onRefused?.();
  }

  private unzipping = 0;
  private inOrder: Promise<void> = Promise.resolve();

  private board?: OnHandParts;

  private take(text: string) {
    let f: ServerFrame;
    try {
      f = JSON.parse(text);
    } catch {
      return;
    }
    // D1095: On hand comes whole once per hello, then as changes: made whole again here, so
    // everything after sees on_hand as ever.
    if (f.t === "on_hand") this.board = onHandParts(f.onHand);
    if (f.t === "on_hand_change") {
      if (!this.board) return;
      f = { t: "on_hand", onHand: onHandWith(this.board, f) };
    }
    if (f.t === "welcome") {
      if (!this.welcomed && this.dialAt) this.answered(Date.now() - this.dialAt);
      this.missed = 0;
      this.helloOwed = Math.max(0, this.helloOwed - 1);
      this.welcomed = true;
      clearTimeout(this.helloWait);
      this.attempt = 0;
      this.why = "";
      this.downSince = 0;
      this.nextAt = 0;
      // D1057: back after a restart: a later drop is a plain one again.
      this.backSoon = 0;
      this.setStatus("connected");
      this.pings = !!f.ping;
      if (f.ping) this.keepAlive();
    }
    if (f.t === "going_away") this.backSoon = Date.now() + BACK_SOON_MS;
    if (f.t === "pong") {
      if (this.pingAt) this.answered(Date.now() - this.pingAt), (this.pingAt = 0);
      return;
    }
    this.onFrame(f);
    if (f.t === "welcome") this.flush();
  }

  /**
   * D293: a ping every 15 s; a socket the home hasn't answered for 45 s is closed and dialled again
   * (a phone that changed networks keeps a dead socket open). A tick that comes far too late is a
   * page the browser paused (a hidden tab, a sleeping phone): it gets one more interval first.
   */
  private keepAlive() {
    clearInterval(this.live);
    const ws = this.ws;
    this.heardAt = this.dueAt = Date.now();
    this.live = setInterval(() => {
      if (this.ws !== ws || ws?.readyState !== WebSocket.OPEN) return clearInterval(this.live);
      const now = Date.now();
      const late = now - this.dueAt > LIVE_EVERY + 10_000;
      this.dueAt = now;
      if (late) this.heardAt = now;
      else if (now - this.heardAt > LIVE_DEAD) return this.abandon(ws, "silent");
      this.ping(ws);
    }, LIVE_EVERY);
  }

  /** Re-says hello on the open socket (a Log that started over). */
  rehello() {
    if (this.ws?.readyState !== WebSocket.OPEN) return; // the next socket's own hello asks for what is shown then
    this.ws.send(JSON.stringify({ ...this.hello(), changes: true }));
    this.helloOwed++;
  }

  send(f: ClientFrame) {
    if ((KEEP.has(f.t) || MSG.has(f.t)) && (!this.welcomed || this.ws?.readyState !== WebSocket.OPEN)) {
      if (KEEP.has(f.t)) this.outbox.push(f);
      return; // a message goes out from the app's pending list after the welcome
    }
    if (this.ws?.readyState === WebSocket.OPEN) {
      // D543: something the person waits on goes out: within PROBE_MS the socket shows it is alive. D1324: asked
      // just before it, or the pong stands behind the whole answer, and a slow line is cut in the middle of one.
      if (ASKS.has(f.t)) this.probe();
      this.ws.send(JSON.stringify(f));
      if (this.welcomed) this.onWritten?.(f);
    } else if (KEEP.has(f.t)) this.outbox.push(f);
  }

  get pending() {
    return this.outbox.length;
  }

  /** D743 (native feel; D543): takes a task action that never went out back out of the outbox,
   *  by its tap's id, so it can't land late. True when it was still waiting here. */
  unsend(clientId: string | undefined): boolean {
    if (!clientId) return false;
    const i = this.outbox.findIndex((f) => (f as { clientId?: string }).clientId === clientId);
    if (i < 0) return false;
    this.outbox.splice(i, 1);
    return true;
  }

  private flush() {
    const out = this.outbox.splice(0);
    for (const f of out) this.send(f);
  }
}
