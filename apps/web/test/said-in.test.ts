// D-PENDING: words written in a chat app say which, once for a run; an entry with nothing to say is
// no row (its time line stood alone, and it counted as something new). The Mac's: saidin_test.go.
import { expect, test } from "bun:test";
import type { LogEvent } from "@ducter/protocol";
import { A } from "../src/app.ts";
import { Store } from "../src/store.ts";
import { foldAt, saidApp, samePlace, threadCount } from "../src/said-in-run.ts";

const said = [{ who: "other" as const, name: "Lena", text: "two titles" }];

test("which app, and never for words typed in Ducter or already told", () => {
  expect(saidApp({ text: "a", via: "slack" })).toBe("slack");
  expect(saidApp({ text: "a", via: "imessage" })).toBe("imessage");
  expect(saidApp({ text: "a" })).toBe("");
  expect(saidApp({ text: "a", via: "share" })).toBe("");
  expect(saidApp({ text: "a", via: "slack", passed: { from: "p2" } })).toBe("");
  expect(saidApp(undefined)).toBe("");
});

test("a run is one app's; coming into another thread starts a new one", () => {
  const slack = { text: "a", via: "slack" as const };
  expect(samePlace(slack, slack)).toBe(true);
  expect(samePlace({ text: "a" }, { text: "b" })).toBe(true);
  expect(samePlace({ text: "a" }, slack)).toBe(false);
  expect(samePlace(slack, { text: "a" })).toBe(false);
  expect(samePlace(slack, { text: "a", via: "wechat" })).toBe(false);
  expect(samePlace(slack, { ...slack, thread: { app: "slack", said } })).toBe(false);
  expect(samePlace(slack, { ...slack, thread: { app: "slack", said, since: true } })).toBe(true);
});

test("how many stood before, and where the fold opens", () => {
  expect(threadCount({ text: "a", via: "slack", thread: { app: "slack", said, more: 12 } })).toBe(13);
  expect(threadCount({ text: "a", via: "slack", thread: { app: "slack", unread: "scope" } })).toBe(0);
  expect([foldAt(1), foldAt(4), foldAt(5), foldAt(21)]).toEqual([0, 0, 2, 18]);
});

test("Ducter's own hand-offs are no rows; another agent's request still is", () => {
  const was = A.S;
  try {
    A.S = new Store();
    let n = 0;
    const ev = (kind: string, body: unknown, origin: string) => ({ seq: ++n, ts: new Date(1_796_877_000_000 + n * 1000).toISOString(), persona: "default", stream: "channel", origin, kind, body }) as LogEvent;
    A.S.apply({ t: "welcome", persona: "default", personaName: "Ducter", headSeq: 0 });
    A.S.apply({
      t: "events",
      events: [
        ev("user_msg", { text: "later" }, "user"),
        ev("bridge_msg", { direction: "in", messageId: "local-1", local: true, text: "PR #12 is ready" }, "peer"),
        ev("bridge_msg", { direction: "in", messageId: "m1", agent: "Codex", text: "are you there?" }, "peer"),
        ev("user_msg", { text: "use the second one", via: "slack" }, "user"),
      ],
    });
    expect(A.rows().rows.map((e) => e.firstSeq)).toEqual([1, 3, 4]);
  } finally {
    A.S = was;
  }
});
