// An in-place agent update (e.g. pi updated via npm) replaces bundle chunks on disk while a
// pre-warmed or idle partner process still holds the old entry in memory. Dropping idle sessions on
// that harness makes the next turn start a fresh process on the new copy without interrupting a
// turn already in flight. Fakes only: no real CLI process is started.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies, LogEvent } from "../../protocol/src/index.ts";
import { createPartner } from "../src/index.ts";
import { FakeClock, fakeCore, fakeMemory, fakeRunner, type FakeSession } from "./fakes.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const partnerSaid = (events: LogEvent[]) =>
  events.filter((e) => e.stream === "channel" && e.origin === "partner" && e.kind === "ai_msg").map((e) => e.body as Bodies["ai_msg"]);

const settle = async (p: { idle(): Promise<void> }) => {
  for (let i = 0; i < 5; i++) {
    await p.idle();
    await Bun.sleep(5);
  }
};

test("pre-warmed idle pi session is closed on harness update so the first turn runs on a fresh process", async () => {
  const fc = fakeCore(new FakeClock(), mkdtempSync(join(tmpdir(), "ducter-partner-update-")));
  // One earlier turn in the Log so a fresh session receives the <conversation_so_far> seed.
  fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "earlier note" } });
  fc.core.log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: "noted" } });
  let gen = 0;
  const sessionGen = new WeakMap<FakeSession, number>();
  const started: number[] = [];
  const closed: number[] = [];
  const errors: unknown[] = [];

  const fr = fakeRunner(async (input: string, s: FakeSession) => {
    const g = sessionGen.get(s)!;
    // Simulate a stale v1 process whose lazy chunk was replaced on disk by v2.
    if (g === 1) {
      s.emit({
        role: "system",
        text: "Cannot find module '.../chunks/google-interactions-OLD.js'",
        turnEnd: true,
        raw: { kind: "turn_ended", outcome: "failed", failure: "error", reason: "Cannot find module" },
      });
      return;
    }
    expect(input).toContain("<conversation_so_far>");
    expect(input).toContain("earlier note");
    s.say(`v${g} answered`);
    s.end();
  });

  const origStart = fr.runner.harness.start.bind(fr.runner.harness);
  fr.runner.harness.start = async (spec) => {
    const s = (await origStart(spec)) as FakeSession;
    const g = ++gen;
    sessionGen.set(s, g);
    started.push(g);
    const origClose = s.close.bind(s);
    s.close = async () => {
      closed.push(g);
      await origClose();
    };
    return s;
  };

  const partner = createPartner(fc.core, fr.runner, {
    harness: "pi",
    prewarm: true,
    persistState: false,
    settleMs: 0,
    onError: (e) => errors.push(e),
    memory: fakeMemory().memory,
    bridge: null,
  });
  stops.push(() => partner.close());

  // Wait for boot prewarm (generation 1) to complete.
  for (let i = 0; i < 50 && started.length < 1; i++) await Bun.sleep(5);
  expect(started).toEqual([1]);

  // Updating another harness leaves the pre-warmed pi session alone.
  await partner.dropIdleHarness?.("claude-code");
  expect(closed).toEqual([]);

  // Updating pi closes the pre-warmed v1 process before the user sends anything.
  expect(typeof partner.dropIdleHarness).toBe("function");
  await partner.dropIdleHarness!("pi");
  expect(closed).toEqual([1]);

  const msg = fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "hello after pi update" } });
  partner.onTrigger(msg);
  await settle(partner);

  expect(errors).toEqual([]);
  expect(started).toEqual([1, 2]);
  expect(partnerSaid(fc.events).map((m) => m.text)).toEqual(["noted", "v2 answered"]);
});

test("harness update during an active turn finishes that turn and starts a fresh process on the next turn", async () => {
  const fc = fakeCore(new FakeClock(), mkdtempSync(join(tmpdir(), "ducter-partner-busy-update-")));
  let gen = 0;
  const sessionGen = new WeakMap<FakeSession, number>();
  const started: number[] = [];
  const closed: number[] = [];
  let releaseTurn!: () => void;
  let inFirstTurn!: () => void;
  const enteredFirstTurn = new Promise<void>((r) => {
    inFirstTurn = r;
  });

  const fr = fakeRunner(async (_input: string, s: FakeSession) => {
    const g = sessionGen.get(s)!;
    if (g === 1) {
      inFirstTurn();
      await new Promise<void>((r) => {
        releaseTurn = r;
      });
    }
    s.say(`turn on v${g}`);
    s.end();
  });

  const origStart = fr.runner.harness.start.bind(fr.runner.harness);
  fr.runner.harness.start = async (spec) => {
    const s = (await origStart(spec)) as FakeSession;
    const g = ++gen;
    sessionGen.set(s, g);
    started.push(g);
    const origClose = s.close.bind(s);
    s.close = async () => {
      closed.push(g);
      await origClose();
    };
    return s;
  };

  const partner = createPartner(fc.core, fr.runner, {
    harness: "pi",
    prewarm: false,
    persistState: false,
    settleMs: 0,
    onError: () => {},
    memory: fakeMemory().memory,
    bridge: null,
  });
  stops.push(() => partner.close());
  stops.push(() => releaseTurn?.());

  const m1 = fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "first" } });
  partner.onTrigger(m1);
  await enteredFirstTurn;

  // Update happens while turn 1 is mid-flight: must not close the active session immediately.
  expect(typeof partner.dropIdleHarness).toBe("function");
  await partner.dropIdleHarness!("pi");
  expect(closed).toEqual([]);

  releaseTurn();
  await settle(partner);
  expect(partnerSaid(fc.events).map((m) => m.text)).toEqual(["turn on v1"]);

  // Next turn must drop v1 and start v2.
  const m2 = fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "second" } });
  partner.onTrigger(m2);
  await settle(partner);

  expect(closed).toEqual([1]);
  expect(started).toEqual([1, 2]);
  expect(partnerSaid(fc.events).map((m) => m.text)).toEqual(["turn on v1", "turn on v2"]);
});
