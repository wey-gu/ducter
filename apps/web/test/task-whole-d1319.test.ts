// D1319: whatever happened on the way (a dropped socket, a reload, an open while news is on the line), a task opened
// and read to its top holds every step the home has, in the home's own turns. The real app against a real
// home over a real socket, by a made-up script; SEEDS=300 tries more, LAG=0 and DROPS=0 leave that out.
// Over a second: what it catches is in how the page's questions, the home's answers and live news cross.
import { afterAll, expect, test } from "bun:test";
import type { LogEvent, ServerFrame } from "@ducter/protocol";
import { indexOf, turnRange } from "@ducter/protocol/src/session.ts";
import { startCore } from "../../../packages/core/src/core.ts";
import { openTask, report, tempDir } from "../../../packages/core/test/helpers.ts";
import { A } from "../src/app.ts";
import { strings } from "../src/i18n.ts";
import { Store } from "../src/store.ts";

const SEEDS = Number(process.env.SEEDS ?? 10), FROM = Number(process.env.FROM ?? 1);
const LAG = process.env.LAG !== "0", DROPS = process.env.DROPS !== "0";
const g = globalThis as any;
const was = { matchMedia: g.matchMedia, S: A.S, L: A.L, route: A.route, sheet: A.sheet, live: A.live, can: A.homeCan };
g.matchMedia = () => ({ matches: false, addEventListener() {} });
const t = tempDir();
const core = startCore({ dataDir: t.dir, port: 0, batchMs: 1, platform: "darwin", push: false });
afterAll(async () => {
  await core.stop();
  t.cleanup();
  g.matchMedia = was.matchMedia;
  delete (A as { send?: unknown }).send;
  Object.assign(A, { ...wins, opened: [], S: was.S, L: was.L, route: was.route, sheet: was.sheet, live: was.live, homeCan: was.can });
});

/** The page and its line: what the home sent and the page hasn't read, what it said and hasn't gone out. */
class Page {
  ws?: WebSocket;
  inQ: ServerFrame[] = [];
  outQ: object[] = [];
  private heard = () => {};
  private pongs = 0;
  private seen = 0;
  /** The newest event written while it was connected. */
  owed = 0;
  async connect() {
    const ws = (this.ws = new WebSocket(core.url));
    this.owed = 0;
    ws.onmessage = (m) => {
      if (ws !== this.ws) return;
      const f = JSON.parse(String(m.data)) as ServerFrame;
      if (f.t === "pong") this.pongs++;
      else if (["welcome", "events", "on_hand", "task_history", "task_index"].includes(f.t)) this.inQ.push(f);
      if (f.t === "events") for (const e of f.events) this.seen = Math.max(this.seen, e.seq);
      this.heard();
    };
    await new Promise((r) => (ws.onopen = r as never));
    ws.send(JSON.stringify({ t: "hello", client: "web", ...(A.S.heldTo > 0 ? { cursor: A.S.heldTo } : {}) }));
    await this.sync(); // it is live from here on; what it was told is still to be read
  }
  drop() {
    this.ws?.close();
    this.ws = undefined;
    this.inQ = [];
    this.outQ = [];
  }
  /** Until the home answered everything said to it and sent everything written. */
  async sync() {
    if (!this.ws) return;
    const want = this.pongs + 1;
    this.ws.send('{"t":"ping"}');
    await new Promise<void>((ok) => {
      this.heard = () => void (this.pongs >= want && this.seen >= this.owed && ok());
      this.heard();
    });
  }
  out() {
    for (const f of this.outQ.splice(0)) this.ws?.send(JSON.stringify(f));
  }
  in(n = Infinity) {
    while (n-- > 0 && this.inQ.length) A.receive(this.inQ.shift()!);
  }
  async quiet() {
    if (!this.ws) await this.connect();
    for (let i = 0; i < 400; i++) {
      await this.sync();
      this.in();
      if (!this.outQ.length) return;
      this.out();
    }
    throw new Error("never quiet");
  }
}
const open = (id: string) => (A.S.open.clear(), (A.route = { name: "task", id } as never), A.history(id), A.S.open.add(id));
/** The page loaded again: it starts from the windows it kept on the device (taskwin.ts). */
const kept = new Map<string, string>();
const App = A as any;
const wins = { taskWins: App.taskWins, glanceDevice: App.glanceDevice };
const reload = () => {
  App.keepTaskWindows(true);
  A.S = new Store();
  for (const x of [A.historyAsked, App.hydrated, App.keptWinAt]) x.clear();
  App.opened = [];
  leave();
};
const leave = () => (A.S.open.clear(), (A.route = { name: "conv" } as never));


Object.assign(A, { glanceDevice: "d", taskWins: { keep: async (w: { taskId: string }) => void kept.set(w.taskId, JSON.stringify(w)), get: async (_: string, id: string) => JSON.parse(kept.get(id) ?? "null") ?? undefined } });

/** A fresh page on a home with these tasks, and what can happen to them. */
async function begin(ids: string[]) {
  const page = new Page();
  Object.assign(A, { S: new Store(), L: strings("en"), sheet: null, live: undefined, homeCan: [], route: { name: "conv" } });
  A.send = ((f: { t: string }) => (["task_history", "task_index"].includes(f.t) && page.outQ.push(f), true)) as never;
  const wrote = (e: LogEvent) => void (page.ws && (page.owed = e.seq));
  const step = (id: string, role: string, more: object) => wrote(core.log.append({ stream: `task:${id}`, origin: "task", kind: "task_event", body: { taskId: id, role, ...more } } as never));
  await page.connect();
  for (const id of ids) wrote(openTask(core.log, id));
  await page.quiet();
  return {
    page,
    works(id: string, n: number, tool: (i: number) => boolean = () => true) {
      for (let i = 0; i < n; i++) tool(i) ? step(id, "tool", { tool: { name: "Bash", input: { command: "ls" }, output: "x", ok: true } }) : step(id, "assistant", { text: `w${i}` });
    },
    told: (id: string) => step(id, "user", { from: "partner", text: "and the docs" }),
    reports: (id: string) => wrote(report(core.log, id, { summary: "so far" }) as LogEvent),
  };
}

/** The task on screen read to its top: what it lacks of what the home has. */
async function lacks(page: Page, id: string): Promise<string[]> {
  await page.quiet();
  const home = core.log.read({ stream: `task:${id}`, limit: 100_000 }), ix = indexOf(home), miss: string[] = [];
  for (let i = (A.S.tasks.get(id)!.index?.turns.length ?? 0) - 1; i >= 0; i--) {
    A.view(id, { first: i, last: i, dir: -1 });
    await page.quiet();
    const T = A.S.tasks.get(id)!, [lo, hi] = turnRange(T.index!, i, T.events), [a, b] = ix.turns[i] ? turnRange(ix, i, home) : [0, 0];
    const have = T.events.slice(lo, hi).map((e) => e.seq).join(), want = home.slice(a, b).map((e) => e.seq).join();
    // a turn longer than the window holds is read piece by piece
    if (b - a < 600 && have !== want) miss.push(`turn ${i}: ${hi - lo} of ${b - a}`);
  }
  if (JSON.stringify(A.S.tasks.get(id)!.index?.turns) !== JSON.stringify(ix.turns)) miss.push("its turns differ");
  return miss;
}

type Home = Awaited<ReturnType<typeof begin>>;
const ways: Record<string, (h: Home, id: string) => Promise<void> | void> = {
  "it worked while the line was down, and was told something after": async ({ page, works, told }, id) => {
    open(id), await page.quiet(), leave(), page.drop();
    works(id, 260), await page.quiet();
    told(id), works(id, 3), await page.quiet();
  },
  "the line went as it opened": async ({ page, works }, id) => {
    page.drop(), works(id, 20), await page.quiet();
    open(id), page.out(), page.drop(), leave(), await page.quiet();
  },
  "it worked while the page was closed": async ({ page, works }, id) => {
    open(id), await page.quiet(), page.drop(), reload();
    works(id, 350), await page.quiet();
  },
  "the page was closed before it caught up": async ({ page, works, told }, id) => {
    open(id), await page.quiet(), leave(), page.drop();
    works(id, 100), await page.quiet();
    told(id), works(id, 3), await page.quiet(), page.drop(), reload();
  },
  "its report was on the way as it opened": async ({ page, works, reports }, id) => {
    open(id), await page.quiet(), leave();
    works(id, 260), await page.quiet(), reports(id), await page.sync();
  },
};
Object.entries(ways).forEach(([name, way], i) =>
  test(`held whole though ${name}`, async () => {
    const id = `way${i}`, h = await begin([id]);
    await way(h, id);
    open(id);
    expect(await lacks(h.page, id)).toEqual([]);
    h.page.drop();
  }),
);

test("held whole, turn by turn, after any way there", async () => {
  const bad: string[] = [];
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    let s = seed * 7919;
    const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const pick = (n: number) => Math.floor(r() * n);
    const ids = [0, 1, 2].map((i) => `z${seed}x${i}`), { page, works, told, reports } = await begin(ids);
    const trail: string[] = [];
    for (let k = 0; k < 40; k++) {
      const o = r(), id = ids[pick(3)]!;
      if (o < 0.42) {
        const n = 1 + pick(r() < 0.2 ? 360 : 20);
        trail.push(`${id} ${n} steps`), works(id, n, () => r() < 0.8);
      } else if (o < 0.5) trail.push(`${id} told`), told(id);
      else if (o < 0.56) trail.push(`${id} report`), reports(id);
      else if (o < 0.74) trail.push(`open ${id}`), open(id);
      else if (o < 0.86) trail.push("leave"), leave();
      else if (o < 0.91 && DROPS) trail.push("drop"), page.drop();
      else if (o < 0.93 && DROPS) trail.push("reload"), page.drop(), reload();
      else trail.push("settle"), await page.quiet();
      if (!LAG) {
        if (page.ws) await page.quiet();
        continue;
      }
      const goes = r(), comes = r(), n = pick(4), again = r();
      if (goes < 0.5) page.out();
      if (comes < 0.6) await page.sync(), page.in(n || Infinity);
      if (again < 0.3 && !page.ws) await page.connect();
    }
    // the one left open is read as it stands, the others are opened
    const here = A.route.name === "task" ? A.route.id : "";
    for (const id of [...ids].sort((a, b) => +(b === here) - +(a === here))) {
      if (id !== here) open(id);
      const miss = await lacks(page, id);
      if (miss.length) bad.push(`seed ${seed} ${id}: ${miss.join(", ")} | ${trail.join("; ")}`);
    }
    page.drop();
  }
  if (process.env.SEEDS) console.log(`${bad.length} of ${SEEDS * 3}`);
  expect(bad.slice(0, 6)).toEqual([]);
}, 600_000);
