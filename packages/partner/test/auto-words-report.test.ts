// D1221: a report's file that is an Auto's whole new text says so to the partner, as something to put in now.
import { expect, test } from "bun:test";
import type { LogEvent } from "@ducter/protocol";
import { normalizeReport } from "../../runner/src/tools.ts";
import { renderTrigger, type RenderCtx } from "../src/render.ts";

const ctx = { taskTitle: () => "对一对", decision: () => undefined } as unknown as RenderCtx;
const line = (evidence: unknown[]) => {
  const body = normalizeReport("t1", { state: "done", summary: "合好了", evidence });
  return { body, text: renderTrigger({ seq: 9, ts: "2026-12-28T10:00:00.000Z", persona: "p", stream: "task:t1", origin: "task", kind: "report", body } as LogEvent, ctx) };
};

test("the task's mark on the file reaches the partner with the call to make", () => {
  const { body, text } = line([{ kind: "file", label: "全文", ref: "/e/t1/merged.md", auto: " 书店\n订单 " }]);
  expect(body.evidence[0]).toEqual({ kind: "file", label: "全文", ref: "/e/t1/merged.md", auto: "书店 订单" });
  expect(text).toContain('the Auto "书店 订单" is told');
  expect(text).toContain('words {task: "t1", file: "/e/t1/merged.md"}');
});

test("a plain file, or a mark on something that isn't a file, says nothing of it", () => {
  expect(line([{ kind: "file", label: "x", ref: "/e/a.md" }]).text).not.toContain("keep_change");
  const u = line([{ kind: "url", label: "x", ref: "https://a.test/x", auto: "书店订单" }]);
  expect(u.body.evidence[0]).not.toHaveProperty("auto");
  expect(u.text).not.toContain("keep_change");
});

test("a Go that couldn't be carried out, and words typed on the card, reach the partner with what to do", () => {
  const keep = { id: "k1", title: "书店订单", ask: "words", words: { said: "x", was: { said: "y" }, task: "t1" } };
  const own = { ...ctx, decision: () => ({ decisionId: "d1", question: "照这样改吗？", goLabel: "照这样改", keep }) } as unknown as RenderCtx;
  const at = (kind: string, body: unknown) => renderTrigger({ seq: 9, ts: "2026-12-28T10:00:00.000Z", persona: "p", stream: "channel", origin: "user", kind, body } as LogEvent, own);
  const failed = at("keep_words_failed", { keepId: "k1", title: "书店订单", why: "moved", taskId: "t1" });
  expect(failed).toContain("nothing changed: its words changed after that card was shown");
  expect(failed).toContain("Tell them so in one line");
  expect(at("keep_words_failed", { keepId: "k1", title: "书店订单", why: "failed", error: "It has ended" })).toContain("It has ended");
  const reply = at("decision_resolved", { decisionId: "d1", option: "reply", text: "退款那句不要", by: "user" });
  expect(reply).toContain("user: 退款那句不要. Nothing has changed");
  expect(reply).toContain("task_send task t1");
});
