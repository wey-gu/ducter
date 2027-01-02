// D1320: the person comes back to the phone while the page's dial still hangs in a network that is gone (a socket
// into it neither opens nor closes). Before, coming back did nothing then: the page sat on that dial, its wait
// doubled by the ones before it, and then on a 15 s pause: 5 to 51 s, where closing the app and opening it took one.
import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { backoff, Connection, FRESH_DIAL_MS, YOUNG_DIAL_MS } from "../src/conn.ts";

let net = "gone" as "gone" | "good" | "held";
let dials = 0;
let wake = () => {};
let focus = () => {};
const before = { WebSocket: globalThis.WebSocket, document: (globalThis as any).document, listen: globalThis.addEventListener };

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  readyState = 0;
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (m: { data: string }) => void;
  constructor() {
    dials++;
    if (net === "gone") return;
    setTimeout(() => {
      if (this.readyState) return;
      this.readyState = 1;
      this.onopen?.();
      if (net === "good") setTimeout(() => this.onmessage?.({ data: '{"t":"welcome"}' }), 300);
    }, 700);
  }
  send() {}
  close() {
    this.readyState = 3;
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  net = "gone";
  dials = 0;
  (globalThis as any).WebSocket = FakeSocket;
  (globalThis as any).document = { visibilityState: "visible", addEventListener: (_: string, f: () => void) => (wake = f), removeEventListener() {} };
  (globalThis as any).addEventListener = (k: string, f: () => void) => k === "focus" && (focus = f);
});
afterEach(() => {
  jest.useRealTimers();
  globalThis.WebSocket = before.WebSocket;
  (globalThis as any).document = before.document;
  globalThis.addEventListener = before.listen;
});

const pass = (ms: number) => {
  for (let t = 0; t < ms; t += 50) jest.advanceTimersByTime(50);
};
const page = () => new Connection("ws://home/ws", () => undefined, () => ({ t: "hello" }) as never, () => {}, () => {});

for (const away of [5, 10, 30, 40, 70, 140])
  test(`back after ${away} s without a network: connected at once`, () => {
    const c = page();
    c.start();
    pass(away * 1000);
    net = "good";
    wake();
    pass(YOUNG_DIAL_MS + 1_100);
    expect(c.status).toBe("connected");
    c.stop();
  });

test("the events of one return make one dial", () => {
  const c = page();
  c.start();
  pass(3_000);
  net = "good";
  wake();
  pass(100);
  wake();
  wake();
  expect(dials).toBe(2);
  pass(1_000);
  expect(c.status).toBe("connected");
  pass(YOUNG_DIAL_MS);
  expect(dials).toBe(2); // the one that opened is kept
  c.stop();
});

test("a click into the window leaves a slow home's dial alone", () => {
  net = "held";
  const c = page();
  c.start();
  pass(3_000); // open, its welcome still to come
  focus();
  pass(1_000);
  expect(dials).toBe(1);
  c.stop();
});

test("dials that never open don't make the next one wait longer and longer", () => {
  const c = page();
  c.start();
  pass(60_000);
  expect(dials).toBeGreaterThanOrEqual(4); // 8 s, then 16 s each, and the pauses between
  c.stop();
});

test("a pause between dials stays short while somebody looks at the page", () => {
  expect(backoff(9, 120_000, () => 0.5, true)).toBe(5_000);
  expect(backoff(9, 120_000, () => 0.5)).toBe(15_000);
  expect(FRESH_DIAL_MS).toBeLessThan(YOUNG_DIAL_MS);
});
