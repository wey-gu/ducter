// D1324: a phone in use keeps its socket. What let go of a good one: a frame read through a Blob (a page load,
// which a reload's start cancels), the network's "back" on a socket that was only quiet, and a wait that ran out
// while the page slept. And the next hello says why the last one went.
import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { LET_GO } from "@ducter/protocol";
import { BACK_PROBE_MS, Connection, gunzip, PROBE_MS } from "../src/conn.ts";

let all: FakeSocket[] = [];
let on: Record<string, ((e?: unknown) => void)[]> = {};
let doc: { visibilityState: string };
const before = { WebSocket: globalThis.WebSocket, document: (globalThis as any).document, listen: globalThis.addEventListener, Blob: globalThis.Blob };

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  readyState = 0;
  answers = true;
  sent: any[] = [];
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (m: { data: string }) => void;
  constructor() {
    all.push(this);
    setTimeout(() => ((this.readyState = 1), this.onopen?.()), 100);
  }
  hear(f: unknown) {
    this.onmessage?.({ data: JSON.stringify(f) });
  }
  send(s: string) {
    const f = JSON.parse(s);
    this.sent.push(f);
    if (!this.answers) return;
    if (f.t === "hello") setTimeout(() => this.hear({ t: "welcome", ping: true }), 100);
    if (f.t === "ping") setTimeout(() => this.hear({ t: "pong" }), 100);
  }
  close() {
    this.readyState = 3;
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}
const say = (k: string, e: unknown = { type: k }) => on[k]?.forEach((f) => f(e));
const look = (v: "visible" | "hidden") => ((doc.visibilityState = v), say("visibilitychange"));
const pass = (ms: number) => {
  for (let t = 0; t < ms; t += 50) jest.advanceTimersByTime(50);
};
const last = () => all.at(-1)!;
const hello = () => last().sent.find((f) => f.t === "hello");

beforeEach(() => {
  jest.useFakeTimers();
  all = [];
  on = {};
  const listen = (k: string, f: () => void) => void (on[k] ??= []).push(f);
  doc = { visibilityState: "visible", addEventListener: listen, removeEventListener() {} } as never;
  (globalThis as any).WebSocket = FakeSocket;
  (globalThis as any).document = doc;
  (globalThis as any).addEventListener = listen;
});
afterEach(() => {
  jest.useRealTimers();
  globalThis.WebSocket = before.WebSocket;
  (globalThis as any).document = before.document;
  globalThis.addEventListener = before.listen;
  globalThis.Blob = before.Blob;
});
const page = () => {
  const c = new Connection("ws://home/ws", () => undefined, () => ({ t: "hello" }) as never, () => {}, () => {});
  c.start();
  pass(300);
  expect(c.status).toBe("connected");
  return c;
};

test("a zipped frame is read from its bytes, never through a Blob; a bad one still says so", async () => {
  jest.useRealTimers();
  const json = JSON.stringify({ t: "x", words: "一句话 ".repeat(20_000) });
  const gz = Bun.gzipSync(Buffer.from(json));
  globalThis.Blob = class {
    constructor() {
      throw new Error("a Blob");
    }
  } as never;
  expect(await gunzip(gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength) as ArrayBuffer)).toBe(json);
  expect(await gunzip(new Uint8Array([1, 2, 3, 4]).buffer).catch(() => "bad")).toBe("bad");
});

test("the network back: a quiet socket that answers is kept, a dead one is let go and dialled at once", () => {
  const c = page();
  pass(12_000); // nothing heard for a while: an idle page
  say("online");
  pass(5_000);
  expect(all.length).toBe(1);
  last().answers = false;
  say("online");
  pass(BACK_PROBE_MS + 400);
  expect(all.length).toBe(2);
  expect(c.status).toBe("connected");
  expect(hello().why).toBe("no answer on return");
  c.stop();
});

test("a wait that ran out while the page slept asks again instead of cutting the socket", () => {
  const c = page();
  last().answers = false; // the pong is there, and the page asleep
  look("hidden");
  look("visible");
  jest.setSystemTime(Date.now() + 60_000); // put away again at once: the timer fires a minute late
  pass(BACK_PROBE_MS);
  last().hear({ t: "pong" }); // what stood behind the timer
  last().hear({ t: "pong" });
  pass(BACK_PROBE_MS * 2);
  expect(all.length).toBe(1);
  c.stop();
});

test("what the person waits on goes behind the ping, so its pong never waits for the whole answer", () => {
  const c = page();
  c.send({ t: "task_history", taskId: "t1" } as never);
  expect(last().sent.slice(-2).map((f) => f.t)).toEqual(["ping", "task_history"]);
  c.stop();
});

test("lost while away: on coming back it is counted from now, and dialled at once", () => {
  const c = page();
  look("hidden");
  last().drop();
  jest.setSystemTime(Date.now() + 10 * 60_000);
  look("visible");
  expect(Date.now() - c.downSince).toBeLessThan(100);
  pass(300);
  expect(c.status).toBe("connected");
  expect(hello().why).toBe("put away");
  // Found closed a moment after coming back: dialled at once too.
  look("hidden");
  look("visible");
  last().drop();
  pass(300);
  expect(c.status).toBe("connected");
  c.stop();
});

test("the next hello says why the last socket went, once, in a fixed word", () => {
  const c = page();
  expect(hello().why).toBe("opened");
  pass(20_000);
  last().drop();
  pass(1_500);
  expect(hello().why).toBe("dropped");
  pass(10_000);
  last().answers = false;
  c.send({ t: "task_history", taskId: "t1" } as never);
  pass(PROBE_MS + 400);
  expect(hello().why).toBe("no answer");
  c.rehello();
  expect(last().sent.at(-1).why).toBeUndefined();
  for (const s of all) expect(LET_GO).toContain(s.sent[0].why);
  c.stop();
});
