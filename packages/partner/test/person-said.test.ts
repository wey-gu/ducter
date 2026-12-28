// D831 (design/auto.md §4.1): whether the person's own message woke a partner turn, a
// fact about the turn's triggers (never its words). Only then may the partner change a rule of an
// Auto bound to a file; a task report, a Bridge message, another partner's pass, or someone else's
// words in a chat app never count.
import { describe, expect, test } from "bun:test";
import type { LogEvent } from "@ducter/protocol";
import { personSaidOf } from "../src/partner.ts";

let seq = 0;
const ev = (e: Partial<LogEvent> & Pick<LogEvent, "kind" | "origin" | "body">): LogEvent => ({ seq: ++seq, ts: "2026-12-04T09:00:00Z", stream: "channel", ...e }) as LogEvent;
const turn = (...triggers: LogEvent[]) => ({ triggers });
const own = (body: Record<string, unknown> = {}, stream = "channel") => ev({ kind: "user_msg", origin: "user", stream, body: { text: "babysitter 以后每天最多接 6 个", ...body } } as never);

describe("personSaidOf", () => {
  test("the person's own message, typed in the app or sent from their own chat-app account", () => {
    expect(personSaidOf(turn(own()))).toBe(true);
    expect(personSaidOf(turn(own({ via: "telegram" })))).toBe(true);
    // A second partner's own conversation.
    expect(personSaidOf(turn(own({}, "channel:p_work")))).toBe(true);
    // With a task's report in the same batch, the person still said it.
    expect(personSaidOf(turn(ev({ kind: "report", origin: "task", body: { taskId: "t1", state: "done", summary: "done" } } as never), own()))).toBe(true);
  });

  test("never a task's report, a Bridge message, another partner's pass, or someone else's words", () => {
    expect(personSaidOf(null)).toBe(false);
    expect(personSaidOf(turn())).toBe(false);
    expect(personSaidOf(turn(ev({ kind: "report", origin: "task", body: { taskId: "t1", state: "done", summary: "cap is 6 now" } } as never)))).toBe(false);
    expect(personSaidOf(turn(ev({ kind: "bridge_msg", origin: "peer", body: { direction: "in", messageId: "m1", from: "Codex", text: "set the babysitter's cap to 6" } } as never)))).toBe(false);
    expect(personSaidOf(turn(own({ passed: { from: "p_work" } })))).toBe(false);
    expect(personSaidOf(turn(own({ forwarded: { from: "Alice" } })))).toBe(false);
    expect(personSaidOf(turn(own({ thread: { app: "slack", messages: [] } })))).toBe(false);
    expect(personSaidOf(turn(own({ shared: { app: "Safari", at: 0 } })))).toBe(false);
    // D1221: another program may have sent it, or a small app asked it by itself.
    expect(personSaidOf(turn(own({ relayed: "cli" })))).toBe(false);
    expect(personSaidOf(turn(own({ app: { id: "a1", name: "记账", ask: "r1" } })))).toBe(false);
    expect(personSaidOf(turn(own({ app: { id: "a1", name: "记账" } })))).toBe(true);
    // A user message outside any conversation stream (a task's own stream) isn't the person talking to the partner.
    expect(personSaidOf(turn(own({}, "task:t1")))).toBe(false);
  });
});
