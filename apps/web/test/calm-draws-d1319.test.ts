// D1319: a draw costs what changed: steps nobody has open draw at most once a second, and nothing that matters waits for it.
import { afterAll, expect, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LogEvent } from "@ducter/protocol";
import { A } from "../src/app.ts";
import { Store } from "../src/store.ts";

const g = globalThis as any;
const was = { S: A.S, route: A.route, sheet: A.sheet, setTimeout: g.setTimeout };
afterAll(() => {
  setSystemTime();
  g.setTimeout = was.setTimeout;
  Object.assign(A, { S: was.S, route: was.route, sheet: was.sheet });
});
const step = (taskId: string, seq: number) => ({ seq, ts: "2027-01-01T00:00:00.000Z", persona: "default", stream: `task:${taskId}`, origin: "task", kind: "task_event", body: { taskId, role: "tool", tool: { name: "Bash", input: { command: "ls" }, output: "x", ok: true } } }) as unknown as LogEvent;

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
    expect(drawn).toBe(3);
    // within the second: a question, a result, an end, a failure, words said to it; alone and behind steps in one frame
    const report = (state: string) => ["report", { taskId: "b", state, summary: "x", questions: [], evidence: [] }] as const;
    const state = (attention: string) => ["task_state", { taskId: "b", attention, residency: "hot" }] as const;
    const matters = [report("needs_input"), report("blocked"), report("done"), report("failed"), report("progress"), state("needs_input"), state("blocked"), state("failed"), state("done"), state("dropped"), ["task_event", { taskId: "b", role: "system", text: "x" }] as const, ["task_event", { taskId: "b", role: "user", text: "x" }] as const, ["decision", { decisionId: "d", taskId: "b", kind: "question", title: "x", options: [] }] as const];
    let seq = 300;
    for (const [kind, body] of matters)
      for (const steps of [0, 3]) {
        A.receive({ t: "events", events: [step("b", ++seq)] }); // one that waits
        const before = drawn;
        A.receive({ t: "events", events: [...Array.from({ length: steps }, () => step("b", ++seq)), { ...step("b", ++seq), kind, body } as never, ...Array.from({ length: steps }, () => step("b", ++seq))] });
        expect([kind, body, drawn - before]).toEqual([kind, body, 1]);
      }
  } finally {
    off();
    g.setTimeout = was.setTimeout;
  }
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

