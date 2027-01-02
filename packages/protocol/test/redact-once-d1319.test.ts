// D1319: an opened task is made again at each new step; what its other steps say is looked through for keys once.
import { expect, test } from "bun:test";
import type { LogEvent } from "../src/index.ts";
import { looked, redact, redactOnce } from "../src/redact.ts";
import { blocksOf } from "../src/transcript.ts";

test("the same as redact, key or not, however often and however much came between", () => {
  const texts = ["nothing here at all", `token=${"a1b2c3d4".repeat(4)}`, "short", ""];
  for (let round = 0; round < 3; round++) {
    for (const s of texts) expect(redactOnce(s)).toBe(redact(s));
    for (let i = 0; i < 5; i++) redactOnce(`${round}.${i} ${"x ".repeat(300_000)}`); // more than it keeps
  }
  expect(redactOnce(texts[1]!)).not.toBe(texts[1]);
});

test("one step more looks through that step only", () => {
  const step = (i: number) => ({ seq: i, ts: "2027-01-01T00:00:00.000Z", stream: "task:t", origin: "task", kind: "task_event", body: { taskId: "t", role: "tool", tool: { name: "Bash", input: { command: `run the check number ${i}` }, output: `line of output ${i}\n`.repeat(20), ok: true } } }) as unknown as LogEvent;
  const events = Array.from({ length: 300 }, (_, i) => step(i + 1));
  blocksOf("claude-code", events, true);
  const was = looked.n;
  blocksOf("claude-code", [...events, step(301)], true);
  expect(looked.n - was).toBeLessThan(8);
});
