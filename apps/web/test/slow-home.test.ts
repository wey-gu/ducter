// A home that answers, slowly (its own work holds its loop for seconds: hel on 0.1.204 took 4–19 s
// for any answer), is kept: before, a welcome later than WELCOME_WAIT_MS let the dial go and dialled
// again, for ever, and a probe's PROBE_MS dropped a welcomed socket whose pong came late. The real
// Connection against a fake home (a Bun server) whose welcome and pongs come late, with short waits.
import { afterEach, expect, test } from "bun:test";
import { Connection, patience } from "../src/conn.ts";

const until = async (ok: () => boolean, ms = 8_000) => {
  const t0 = Date.now();
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error("timed out");
    await Bun.sleep(10);
  }
};

function slowHome(o: { welcomeMs: number; pongMs: number }) {
  const home = { dials: 0, welcomes: 0, stop: () => server.stop(true) };
  const server = Bun.serve({
    port: 0,
    fetch: (req, s) => (s.upgrade(req, { data: {} }) ? undefined : new Response("no", { status: 400 })),
    websocket: {
      open() {
        home.dials++;
      },
      message(w, m) {
        const f = JSON.parse(String(m));
        if (f.t === "hello") setTimeout(() => (home.welcomes++, w.send(JSON.stringify({ t: "welcome", persona: "default", personaName: "Ducter", headSeq: 0, ping: true }))), o.welcomeMs);
        if (f.t === "ping") setTimeout(() => w.send(JSON.stringify({ t: "pong" })), o.pongMs);
      },
    },
  });
  return { home, url: `ws://127.0.0.1:${server.port}/ws` };
}

let stop: (() => void)[] = [];
afterEach(() => {
  for (const s of stop) s();
  stop = [];
});

test("the wait grows with the slowest answer and each dial let go, capped at the steady limit", () => {
  expect(patience(8_000, 0)).toBe(8_000);
  expect(patience(8_000, 9_000)).toBe(18_000);
  expect(patience(8_000, 0, 1)).toBe(16_000);
  expect(patience(8_000, 0, 5)).toBe(45_000);
  expect(patience(4_000, 30_000)).toBe(45_000);
});

test("a home slower to welcome than the first wait is kept, and a late pong doesn't drop it", async () => {
  // The welcome comes 2.5x the first wait after the hello: the first dial is let go, a later one is kept.
  const { home, url } = slowHome({ welcomeMs: 250, pongMs: 150 });
  const statuses: string[] = [];
  const c = new Connection(url, () => undefined, () => ({ t: "hello", client: "web" }) as never, () => {}, (s) => statuses.push(s), { welcome: 100, probe: 40 });
  stop.push(() => c.stop(), () => home.stop());
  c.start();
  await until(() => c.status === "connected");
  const dials = home.dials;
  expect(dials).toBeGreaterThan(1); // it did let the first go: the wait learned from it
  expect(c.slowest).toBeGreaterThanOrEqual(250);
  // A probe (a message written, the app back in front) on a home whose pong takes longer than the
  // plain probe wait: the socket it learned is slow is given the time.
  c.probe();
  await Bun.sleep(400);
  expect(c.status).toBe("connected");
  expect(home.dials).toBe(dials);
  // Steady: no more dials over several more probes.
  for (let i = 0; i < 3; i++) c.probe(), await Bun.sleep(250);
  expect(home.dials).toBe(dials);
  expect(statuses.at(-1)).toBe("connected");
});

test("a home that never welcomes is still let go and dialled again (D543 holds)", async () => {
  const { home, url } = slowHome({ welcomeMs: 60_000, pongMs: 0 });
  const c = new Connection(url, () => undefined, () => ({ t: "hello", client: "web" }) as never, () => {}, () => {}, { welcome: 200, probe: 30 });
  stop.push(() => c.stop(), () => home.stop());
  c.start();
  await until(() => home.dials >= 3);
  expect(c.status).not.toBe("connected");
});

test("a welcomed socket gone deaf is still let go by the probe", async () => {
  const { home, url } = slowHome({ welcomeMs: 0, pongMs: 60_000 });
  const c = new Connection(url, () => undefined, () => ({ t: "hello", client: "web" }) as never, () => {}, () => {}, { welcome: 200, probe: 60 });
  stop.push(() => c.stop(), () => home.stop());
  c.start();
  await until(() => c.status === "connected");
  c.probe();
  await until(() => home.dials >= 2, 3_000);
});

/** A home that answers no ping on its first socket: `frames` come in after the first one, `everyMs` apart. */
function dyingHome(frames: string[], everyMs: number) {
  const home = { dials: 0 };
  let said = false;
  const server = Bun.serve({
    port: 0,
    fetch: (req, s) => (s.upgrade(req) ? undefined : new Response("no", { status: 400 })),
    websocket: {
      open: () => void home.dials++,
      message(ws, raw) {
        const f = JSON.parse(String(raw)) as { t: string };
        if (f.t === "hello") return void ws.send(JSON.stringify({ t: "welcome", persona: "default", personaName: "Ducter", headSeq: 0, ping: true }));
        if (f.t !== "ping") return;
        if (home.dials > 1) return void ws.send(JSON.stringify({ t: "pong" }));
        if (said) return;
        said = true;
        frames.forEach((x, i) => setTimeout(() => ws.readyState === 1 && ws.send(x), everyMs * (i + 1)));
      },
    },
  });
  stop.push(() => server.stop(true));
  return { home, url: `ws://127.0.0.1:${server.port}/ws` };
}

test("what was already on its way when the link died proves nothing: the ask's probe goes on (D1129)", async () => {
  // The rest of the hello's answer, and the pong of an earlier ask, both land after the ask.
  for (const late of [JSON.stringify({ t: "events", events: [] }), JSON.stringify({ t: "pong" })]) {
    const { home, url } = dyingHome([late], 40);
    const c = new Connection(url, () => undefined, () => ({ t: "hello", client: "web" }) as never, () => {}, () => {}, { welcome: 500, probe: 150 });
    stop.push(() => c.stop());
    c.start();
    await until(() => c.status === "connected");
    c.probe();
    c.probe(); // the ask that matters: its own ping is never answered
    await until(() => home.dials >= 2, 3_000);
  }
});

test("a socket busy with a long answer is kept: what comes in gives the pong more time (D1129)", async () => {
  // The pong waits its turn behind frames that take several probe waits to come in.
  const busy = [...Array.from({ length: 10 }, () => JSON.stringify({ t: "events", events: [] })), JSON.stringify({ t: "pong" })];
  const { home, url } = dyingHome(busy, 60);
  const c = new Connection(url, () => undefined, () => ({ t: "hello", client: "web" }) as never, () => {}, () => {}, { welcome: 500, probe: 200 });
  stop.push(() => c.stop());
  c.start();
  await until(() => c.status === "connected");
  c.probe();
  await Bun.sleep(1_100);
  expect(home.dials).toBe(1);
  expect(c.status).toBe("connected");
});
