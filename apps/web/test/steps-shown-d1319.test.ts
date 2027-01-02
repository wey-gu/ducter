// D1319: what the page tells the home it shows, and how often steps nobody has open draw it.
import { afterAll, expect, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LogEvent } from "@ducter/protocol";
import { A } from "../src/app.ts";
import { Store } from "../src/store.ts";
import { strings } from "../src/i18n.ts";

const g = globalThis as any;
const was = { matchMedia: g.matchMedia, S: A.S, route: A.route, sheet: A.sheet, live: A.live, L: A.L, can: A.homeCan, setTimeout: g.setTimeout };
afterAll(() => {
  setSystemTime();
  g.matchMedia = was.matchMedia;
  g.setTimeout = was.setTimeout;
  delete (A as { send?: unknown }).send;
  Object.assign(A, { S: was.S, route: was.route, sheet: was.sheet, live: was.live, L: was.L, homeCan: was.can });
});
const step = (taskId: string, seq: number) => ({ seq, ts: "2027-01-01T00:00:00.000Z", persona: "default", stream: `task:${taskId}`, origin: "task", kind: "task_event", body: { taskId, role: "tool", tool: { name: "Bash", input: { command: "ls" }, output: "x", ok: true } } }) as unknown as LogEvent;

test("the conversation shows no task's steps, a task's page its own, any list or sheet all; said once each", () => {
  let wide = false;
  g.matchMedia = () => ({ matches: wide });
  Object.assign(A, { S: new Store(), L: strings("en"), sheet: null, live: undefined, homeCan: ["steps_for"] });
  A.S.welcomed = true;
  const said: unknown[] = [];
  A.send = ((f: unknown) => void said.push(f)) as never;
  const at = (route: unknown, more: object = {}) => (Object.assign(A, { route, sheet: null, ...more }), A.saySteps(), A.saySteps(), A.stepsShown());
  expect(at({ name: "conv" })).toEqual([]);
  expect(at({ name: "task", id: "t1" })).toEqual(["t1"]);
  expect(at({ name: "onhand" })).toBeUndefined();
  expect(at({ name: "conv" }, { sheet: { kind: "settings" } })).toBeUndefined();
  expect(at({ name: "conv" })).toEqual([]);
  wide = true;
  expect(at({ name: "conv" })).toBeUndefined(); // the tasks stand beside it
  expect(said).toEqual([{ t: "steps_for", tasks: [] }, { t: "steps_for", tasks: ["t1"] }, { t: "steps_for" }, { t: "steps_for", tasks: [] }, { t: "steps_for" }]);
  A.homeCan = []; // a home from before
  wide = false;
  at({ name: "conv" });
  expect(said.length).toBe(5);
});

test("a hundred steps of closed tasks in a second draw twice; one of an open task, and anything else, at once", () => {
  const timers: (() => void)[] = [];
  g.setTimeout = (f: () => void) => timers.push(f);
  let now = Date.parse("2027-01-01T10:00:00Z");
  setSystemTime(now);
  Object.assign(A, { S: new Store(), sheet: null, route: { name: "onhand" } });
  (A as any).drewAt = 0;
  let drawn = 0;
  const off = A.onChange(() => void drawn++);
  try {
    now += 5000;
    setSystemTime(now);
    timers.length = 0;
    for (let i = 0; i < 100; i++) A.receive({ t: "events", events: [step(i % 2 ? "a" : "b", i + 1)] });
    expect(drawn).toBe(1);
    now += 1000;
    setSystemTime(now);
    timers.forEach((f) => f());
    expect(drawn).toBe(2);
    expect(A.S.tasks.get("a")!.events.length).toBe(50);
    A.S.open.add("a");
    A.receive({ t: "events", events: [step("a", 200)] });
    A.receive({ t: "events", events: [step("b", 201), { ...step("b", 202), kind: "report", body: { taskId: "b", state: "progress", summary: "x", questions: [], evidence: [] } } as never] });
    expect(drawn).toBe(4);
  } finally {
    off();
    g.setTimeout = was.setTimeout;
  }
});

test("steps that weren't sent: the task is asked again when it opens, and nothing says it is held whole", () => {
  const S = new Store();
  S.apply({ t: "task_history", taskId: "a", events: [step("a", 1), step("a", 2)], more: false } as never);
  expect([S.tasks.get("a")!.histStale, S.tasks.get("a")!.spans.at(-1)?.to]).toEqual([false, Infinity]);
  S.apply({ t: "events", events: [step("a", 9)], missed: true });
  expect([S.tasks.get("a")!.histStale, S.tasks.get("a")!.spans.at(-1)?.to, S.tasks.get("a")!.events.length]).toEqual([true, 2, 3]);
});

test("the page's language is written only when it changes: each write has the browser style every element again", () => {
  const main = readFileSync(join(import.meta.dir, "../src/main.tsx"), "utf8");
  expect(main).toContain("if (document.documentElement.lang !== A.L.style.intl) document.documentElement.lang = A.L.style.intl;");
  expect(main.match(/documentElement\.lang = /g)?.length).toBe(1);
});

test("the pebbles beside a message are made only where app.css would show them: with a mouse", () => {
  const reply = readFileSync(join(import.meta.dir, "../src/reply.tsx"), "utf8");
  const css = readFileSync(join(import.meta.dir, "../static/app.css"), "utf8");
  const where = "(hover: hover) and (pointer: fine)";
  expect(reply).toContain(`matchMedia("${where}")`);
  expect(reply).toContain("if (!k || !pointerHovers()) return null;");
  // The one place that shows them: another would show nothing on a phone.
  const shown = [...css.matchAll(/\n *\.hover-reply \{[^}]*display: (?!none)/g)];
  expect(shown.length).toBe(1);
  expect(css.slice(0, shown[0]!.index).match(/@media [^{]+/g)!.at(-1)!.trim()).toBe(`@media ${where}`);
});

test("what a page wasn't sent is asked for: by the task on screen at once, and by a result once it is shown", () => {
  g.matchMedia = () => ({ matches: false });
  const asked: string[] = [];
  Object.assign(A, { S: new Store(), sheet: null, live: undefined, homeCan: ["steps_for"], route: { name: "conv" }, stepsSaid: undefined });
  A.S.welcomed = true;
  A.send = ((f: { t: string; taskId?: string }) => void asked.push([f.t, f.taskId].filter(Boolean).join(" "))) as never;
  for (const id of ["a", "b"]) A.S.apply({ t: "task_history", taskId: id, events: [step(id, 1)], more: false } as never);
  A.saySteps();
  // opened again: the home is told first, and the history follows once it says some weren't sent
  A.route = { name: "task", id: "a" } as never;
  A.S.open.add("a");
  asked.length = 0;
  A.history("a");
  expect(asked[0]).toBe("steps_for");
  expect(asked).not.toContain("task_history a");
  A.receive({ t: "events", events: [step("a", 9)], missed: true });
  expect(asked).toContain("task_history a");
  // b worked and finished unseen: its result counts files from the whole of it
  A.receive({ t: "events", events: [{ ...step("b", 12), kind: "report", body: { taskId: "b", state: "done", summary: "x", questions: [], evidence: [] } } as never] });
  A.history("b");
  expect(asked).toContain("task_history b");
  A.S.open.clear();
});
