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
  expect(text).toContain('words {task: "t1", file: "merged.md"}');
});

test("a plain file, or a mark on something that isn't a file, says nothing of it", () => {
  expect(line([{ kind: "file", label: "x", ref: "/e/a.md" }]).text).not.toContain("keep_change");
  const u = line([{ kind: "url", label: "x", ref: "https://a.test/x", auto: "书店订单" }]);
  expect(u.body.evidence[0]).not.toHaveProperty("auto");
  expect(u.text).not.toContain("keep_change");
});
