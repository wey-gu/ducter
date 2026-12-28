// D1194: a message is held while it is read whose it is, and may reach the partner after newer things
// were done. A restart in between loses none of them: found again by who has them, not by how old they are.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies } from "../../protocol/src/index.ts";
import { createPartner } from "../src/index.ts";
import { FakeClock, fakeCore, fakeMemory, fakeRunner } from "./fakes.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s();
});

test("a restart while it was being read, or waiting its turn behind newer things: answered, once; what a task has isn't", async () => {
  const fc = fakeCore(new FakeClock(), mkdtempSync(join(tmpdir(), "ducter-straight-restart-")));
  const log = fc.core.log;
  const heard: string[] = [];
  let stuck = false;
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const fr = fakeRunner(async (input, s) => {
    if (stuck) await gate; // the turn the restart cuts off
    heard.push(...[...input.matchAll(/\[user\] ([^\n]+)/g)].map((m) => m[1]!));
    s.say("ok");
    s.end();
  });
  const boot = () => {
    const p = createPartner(fc.core, fr.runner, { persistState: true, prewarm: false, settleMs: 0, onError: () => {}, memory: fakeMemory().memory, bridge: null });
    stops.push(() => p.close());
    return p;
  };
  const say = (text: string) => log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } });
  const who = (msgSeq: number, b: Partial<Bodies["straight"]>) => log.append({ stream: "channel", origin: "system", kind: "straight", body: { msgSeq, by: "read", ...b } });

  const p = boot();
  p.onTrigger(say("hello"));
  await p.idle();
  const task = say("make it green");
  const reading = say("how is it all going");
  const late = say("and the weather");
  who(task.seq, { taskId: "t1", title: "Page" });
  who(reading.seq, { reading: true });
  who(late.seq, { reading: true });
  p.onTrigger(say("newer"));
  await p.idle();
  stuck = true;
  who(late.seq, {}); // Ducter's after all, and its turn is cut off
  p.onTrigger(late);
  await Bun.sleep(20); // killed there: nothing of it is closed or finished
  stuck = false;
  heard.length = 0;

  const q = boot();
  await q.idle();
  expect(heard.sort()).toEqual(["and the weather", "how is it all going"]);
  await q.close();
  heard.length = 0;
  // Said as Ducter starts, and still being read whose it is: it comes from there, not from the Log as well.
  const now = say("just now");
  who(now.seq, { reading: true });
  fc.core.straightHeld = (seq) => seq === now.seq;
  const r = boot();
  await r.idle();
  expect(heard).toEqual([]);
  fc.core.straightHeld = undefined;
  who(now.seq, {});
  r.onTrigger(now);
  await r.idle();
  expect(heard).toEqual(["just now"]);
  release();
});

test("a message a task may have got before it came back: the partner hears that beside it, once", async () => {
  const fc = fakeCore(new FakeClock(), mkdtempSync(join(tmpdir(), "ducter-straight-restart-")));
  const log = fc.core.log;
  const heard: string[] = [];
  const fr = fakeRunner(async (input, s) => {
    heard.push(input);
    s.say("ok");
    s.end();
  });
  const p = createPartner(fc.core, fr.runner, { prewarm: false, settleMs: 0, onError: () => {}, memory: fakeMemory().memory, bridge: null });
  stops.push(() => p.close());
  const say = (text: string) => log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } });
  const m = say("make it green");
  log.append({ stream: "channel", origin: "system", kind: "straight", body: { msgSeq: m.seq, by: "read", taskId: "t1", title: "Page" } });
  log.append({ stream: "channel", origin: "system", kind: "straight", body: { msgSeq: m.seq, by: "read", mayHave: { taskId: "t1", title: "Page" } } });
  p.onTrigger(m);
  await p.idle();
  expect(heard).toHaveLength(1);
  expect(heard[0]).toContain('went to task t1 "Page" first');
  expect(heard[0]).toContain("make it green");
  expect(heard[0]).not.toContain("don't answer these");
  p.onTrigger(say("thanks"));
  await p.idle();
  expect(heard[1]).not.toContain("went to task");
});
