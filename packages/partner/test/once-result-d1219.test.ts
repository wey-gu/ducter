// D1219 (#969, kikko-me): a report the partner sends back without a word to the person shows nothing yet.
// Its result card and files used to go out alone at the end of that silent turn, and again under the
// partner's words when the task reported the same result the second time.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies, MediaRef, RichUi } from "../../protocol/src/index.ts";
import { createPartner } from "../src/partner.ts";
import { FakeClock, fakeCore, fakeRunner } from "./fakes.ts";

const stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.splice(0)) await s();
});

const folds = (summary: string) => [{ type: "sections", summary, sections: [{ label: "A", line: "cheaper", body: "Good." }], plain: `${summary}\n\n- A: cheaper\nGood.` }] as RichUi[];
const file = (id: string) => ({ id, mime: "image/png", bytes: 3, name: `${id}.png` }) as MediaRef;
type Step = "back" | "back fails" | "quiet" | string;

/** One turn per report; each does what its step says. */
function rig(steps: Step[]) {
  const dir = mkdtempSync(join(tmpdir(), "ducter-once-"));
  const clock = new FakeClock();
  const fc = fakeCore(clock, dir);
  const fr = fakeRunner(async (_i, s, n) => {
    const step = steps[n] ?? "quiet";
    if (step.startsWith("back")) {
      const input = { taskId: "t9", text: "fix the refs and report again" };
      s.emit({ role: "tool", tool: { name: "mcp__ducter__task_send", input } });
      const r = await fc.callTool("task_send", input).catch((e: unknown) => ({ ok: false, error: String(e) }));
      s.emit({ role: "tool", tool: { name: "mcp__ducter__task_send", output: JSON.stringify(r), ok: true } });
    } else if (step !== "quiet") s.say(step);
    s.end();
  });
  fr.bindCards(fc.cards);
  if (steps[0] === "back fails") fr.runner.send = async () => Promise.reject(new Error("its computer is away"));
  const p = createPartner(fc.core, fr.runner, { now: clock.now, persistState: false, settleMs: 0, onError: () => {}, memory: undefined });
  stops.push(async () => (await p.close(), rmSync(dir, { recursive: true, force: true })));
  fc.cards.set("t9", { taskId: "t9", persona: "p1", title: "Compare", project: "", place: { kind: "none" }, harness: "claude-code", attention: "done_claimed", residency: "hot", openedAt: "", updatedAt: "" });
  const report = async (o: { ui?: RichUi[]; media?: MediaRef[] }) => {
    p.onTrigger(fc.core.log.append({ stream: "task:t9", origin: "task", kind: "report", body: { taskId: "t9", state: "done", summary: "Pick A.", questions: [], evidence: [], ...o } as Bodies["report"] }));
    await p.idle();
  };
  /** Each message that shows something: its first line, its folds' verdicts, its files. */
  const shown = () => fc.events.filter((e) => e.kind === "ai_msg").map((e) => e.body as Bodies["ai_msg"]).filter((b) => b.ui?.length || b.media?.length).map((b) => [b.text.split("\n")[0], (b.ui ?? []).map((u) => (u as { summary?: string }).summary), (b.media ?? []).map((m) => m.id)]);
  return { report, shown };
}

test("sent back in silence, nothing shows; the next report's result shows once, under the words", async () => {
  const r = rig(["back", "A is cheaper."]);
  await r.report({ ui: folds("Pick A."), media: [file("m1")] });
  expect(r.shown()).toEqual([]);
  await r.report({ ui: folds("Pick A."), media: [file("m1")] });
  expect(r.shown()).toEqual([["A is cheaper.", ["Pick A."], ["m1"]]]);
});

test("the next report doesn't repeat the result: what the first one held comes with it; a new one takes its place", async () => {
  const kept = rig(["back", "A is cheaper."]);
  await kept.report({ ui: folds("Pick A."), media: [file("m1")] });
  await kept.report({});
  expect(kept.shown()).toEqual([["A is cheaper.", ["Pick A."], ["m1"]]]);
  const fresh = rig(["back", "B after all."]);
  await fresh.report({ ui: folds("Pick A."), media: [file("m1")] });
  await fresh.report({ ui: folds("Pick B."), media: [file("m2")] });
  expect(fresh.shown()).toEqual([["B after all.", ["Pick B."], ["m2"]]]);
});

test("the same card is shown once, a changed one again", async () => {
  const r = rig(["A is cheaper.", "Checked again, still A.", "B after all."]);
  await r.report({ ui: folds("Pick A.") });
  await r.report({ ui: folds("Pick A.") });
  await r.report({ ui: folds("Pick B.") });
  expect(r.shown()).toEqual([["A is cheaper.", ["Pick A."], []], ["B after all.", ["Pick B."], []]]);
});

test("a silent turn that didn't send it back, or couldn't, still shows the result alone", async () => {
  for (const step of ["quiet", "back fails"]) {
    const r = rig([step]);
    await r.report({ ui: folds("Pick A."), media: [file("m1")] });
    expect(r.shown().flatMap((x) => [...(x[1] as string[]), ...(x[2] as string[])])).toEqual(["Pick A.", "m1"]);
  }
});
