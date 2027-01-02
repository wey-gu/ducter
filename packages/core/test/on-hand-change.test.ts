// D1095: On hand goes whole once, then only what changed; both ends' parts add up to the whole.
import { afterEach, expect, test } from "bun:test";
import { onHandSame } from "@ducter/protocol/src/on-hand-change.ts";
import { onHandChange, onHandParts, onHandWith, type OnHand, type OnHandChange, type ServerFrame } from "@ducter/protocol";
import { startCore } from "../src/core.ts";
import { openTask, tempDir } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const card = (taskId: string, x = 0) => ({ taskId, title: `T ${taskId}`, x });
const board = (tasks: unknown[], more: object = {}) => ({ tasks, counts: { working: tasks.length }, waiters: [], ...more }) as unknown as OnHand;

test("a change made whole is the same On hand: changed, new, gone and reordered cards, parts that came and went", () => {
  const steps = [
    board([card("a"), card("b"), card("c")], { away: ["z"] }),
    board([card("a"), card("b", 1), card("c")], { away: ["z"] }),
    board([card("d"), card("a"), card("b", 1), card("c")]),
    board([card("b", 1), card("d")], { groups: [{ id: "g" }] }),
    board([]),
    board([card("a", 5)]),
  ];
  const held = onHandParts(steps[0]!);
  for (let i = 1; i < steps.length; i++) {
    const change = JSON.parse(JSON.stringify(onHandChange(steps[i]!, onHandParts(steps[i - 1]!), onHandParts(steps[i]!)))) as OnHandChange;
    expect(onHandWith(held, change)).toEqual(steps[i]!);
  }
  // D1316: when it was looked at, and up to which event, is no change; a question more is.
  const asks = (ids: string[], asOf: number) => onHandParts(board([], { openAsks: { ids, asOf }, truth: { done: [], at: `${asOf}`, asOf } }));
  const made = (ids: string[], asOf: number) => onHandSame(onHandChange(board([], { openAsks: { ids, asOf }, truth: { done: [], at: `${asOf}`, asOf } }), asks(["q"], 1), asks(ids, asOf)), asks(["q"], 1));
  expect([made(["q"], 1), made(["q"], 9), made([], 9)]).toEqual([true, true, false]);
  const one = onHandChange(steps[1]!, onHandParts(steps[0]!), onHandParts(steps[1]!));
  expect(one).toEqual({ t: "on_hand_change", cards: [card("b", 1)] } as never);
  expect(onHandChange(steps[0]!, onHandParts(steps[0]!), onHandParts(steps[0]!))).toEqual({ t: "on_hand_change" });
});

test("a window that reads changes gets On hand whole, then the changed card alone; another gets it whole each time", async () => {
  const t = tempDir();
  const core = startCore({ dataDir: t.dir, port: 0, batchMs: 5, platform: "darwin", push: false });
  stops.push(t.cleanup, () => core.stop());
  for (let i = 0; i < 30; i++) openTask(core.log, `task${i}xx`, `Work number ${i}`);
  const window = async (hello: object) => {
    const ws = new WebSocket(core.url);
    stops.push(() => ws.close());
    const got: ServerFrame[] = [];
    ws.onmessage = (m) => void got.push(JSON.parse(String(m.data)));
    await new Promise<void>((res, rej) => ((ws.onopen = () => res()), (ws.onerror = rej)));
    ws.send(JSON.stringify({ t: "hello", ...hello }));
    return { ws, boards: () => got.filter((f) => f.t === "on_hand" || f.t === "on_hand_change") };
  };
  const until = async (ok: () => boolean) => {
    for (const end = Date.now() + 3000; !ok(); await Bun.sleep(10)) if (Date.now() > end) throw new Error("never came");
  };
  const a = await window({ changes: true });
  const b = await window({});
  await until(() => a.boards().length > 0 && b.boards().length > 0);
  await Bun.sleep(50);
  const n = a.boards().length;
  core.log.append({ stream: "task:task3xx", origin: "task", kind: "task_state", body: { taskId: "task3xx", attention: "needs_you", residency: "active" } });
  await until(() => a.boards().length > n);
  await Bun.sleep(50);
  expect(a.boards()[0]!.t).toBe("on_hand");
  const later = a.boards().slice(1) as OnHandChange[];
  expect(later.every((f) => f.t === "on_hand_change")).toBe(true);
  expect(later.flatMap((f) => (f.cards ?? []).map((c) => c.taskId))).toEqual(expect.arrayContaining(["task3xx"]));
  expect(later.at(-1)!.cards?.length ?? 0).toBeLessThan(3);
  expect(b.boards().every((f) => f.t === "on_hand")).toBe(true);
  // Added up, it is what the other window was sent whole.
  const held = onHandParts((a.boards()[0] as { onHand: OnHand }).onHand);
  let whole: OnHand | undefined;
  for (const c of later) whole = onHandWith(held, c);
  expect(whole).toEqual((b.boards().at(-1) as { onHand: OnHand }).onHand);
  // A second hello on the same socket starts from the whole again.
  const m = a.boards().length;
  a.ws.send(JSON.stringify({ t: "hello", changes: true }));
  await until(() => a.boards().length > m);
  expect(a.boards()[m]!.t).toBe("on_hand");
});

test("D1316: when something stirred and the list is the same, a window that reads changes is sent nothing, unless it said something itself", async () => {
  const t = tempDir();
  const core = startCore({ dataDir: t.dir, port: 0, batchMs: 60, platform: "darwin", push: false });
  stops.push(t.cleanup, () => core.stop());
  openTask(core.log, "task1xx", "Work");
  const window = async () => {
    const ws = new WebSocket(core.url);
    stops.push(() => ws.close());
    const boards: ServerFrame[] = [];
    ws.onmessage = (m) => ((f: ServerFrame) => void (/^on_hand/.test(f.t) && boards.push(f)))(JSON.parse(String(m.data)));
    await new Promise<void>((res, rej) => ((ws.onopen = () => res()), (ws.onerror = rej)));
    ws.send(JSON.stringify({ t: "hello", changes: true }));
    await until(() => boards.length > 0);
    return { boards, say: (...fs: object[]) => fs.forEach((f) => ws.send(JSON.stringify(f))) };
  };
  const until = async (ok: () => boolean) => {
    for (const end = Date.now() + 3000; !ok(); await Bun.sleep(10)) if (Date.now() > end) throw new Error("never came");
  };
  const [quiet, other] = [await window(), await window()];
  /** Another window pins it and takes the pin off again: everyone is told something changed, and nothing did. */
  const stir = async () => {
    const n = other.boards.length;
    other.say(...["pin", "unpin"].map((op) => ({ t: "sidebar", op, ref: { kind: "task", id: "task1xx" } })));
    await until(() => other.boards.length > n);
    await Bun.sleep(100);
  };
  await stir(); // what a start still had to say is said
  const n = quiet.boards.length;
  await stir();
  expect(quiet.boards.slice(n)).toEqual([]);
  // What a window shows ahead of the home's answer ends with the next On hand: it gets one, if only to say nothing changed.
  quiet.say({ t: "asks_get", ids: [] });
  await stir();
  const later = quiet.boards.slice(n) as OnHandChange[];
  expect([later.length, later[0]!.cards, later[0]!.order, later[0]!.drop, Object.keys(later[0]!.set ?? {}).filter((k) => k !== "truth")]).toEqual([1, undefined, undefined, undefined, []]);
  // A question that reached it is checked against the next On hand: one comes, though this one was answered and the list is the same.
  const ask = { stream: "channel", origin: "partner", kind: "decision", body: { decisionId: "d1", question: "q", goLabel: "g", defaultOption: "hold", reversible: true } } as const;
  core.log.append(ask);
  core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: "d1", choice: "hold", by: "user" } });
  await Bun.sleep(200);
  await stir();
  const m = quiet.boards.length;
  core.log.append(ask);
  await until(() => quiet.boards.length > m);
  // What wasn't sent is owed, not lost: added up, it holds what the home says.
  openTask(core.log, "task2xx", "More");
  await until(() => quiet.boards.length > m + 1);
  const held = onHandParts((quiet.boards[0] as { onHand: OnHand }).onHand);
  let whole: OnHand | undefined;
  for (const c of quiet.boards.slice(1) as OnHandChange[]) whole = onHandWith(held, c);
  const { truth: _t, ...now } = JSON.parse(JSON.stringify(core.tasks.onHand())) as OnHand & { truth: unknown };
  expect(whole).toMatchObject(now);
});
