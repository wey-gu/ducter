// D1284: a turn the work opened, not the person: which turns those are, the reason `say` gives, and a blocked
// report that waits for the reading of whose step is next. Everything is still shown; only the record differs.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies, LogEvent } from "../../protocol/src/index.ts";
import { createPartner } from "../src/index.ts";
import { saysWhatToTell, stepLine, UNASKED_NOTE, unopened } from "../src/unasked.ts";
import { FakeClock, fakeCore, fakeRunner, type Script } from "./fakes.ts";

type Folded = Parameters<NonNullable<ReturnType<typeof fakeCore>["core"]["fold"]>>[0];

function setup(script: Script, nextRead?: ReturnType<typeof fakeCore>["core"]["nextRead"]) {
  const clock = new FakeClock();
  const fc = fakeCore(clock, mkdtempSync(join(tmpdir(), "ducter-unasked-")));
  const read: Folded[] = [];
  fc.core.fold = async (m) => void read.push(m);
  if (nextRead) fc.core.nextRead = nextRead;
  const inputs: string[] = [];
  const fr = fakeRunner(async (i, s) => (inputs.push(i), script(i, s)));
  fr.bindCards(fc.cards);
  const partner = createPartner(fc.core, fr.runner, { now: clock.now, persistState: false, onError: () => {} });
  const report = (state: Bodies["report"]["state"], summary: string, taskId = "t1") =>
    partner.onTrigger(fc.core.log.append({ stream: `task:${taskId}`, origin: "task", kind: "report", body: { taskId, state, summary, questions: [], evidence: [] } }));
  const user = (text: string) => partner.onTrigger(fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } }));
  const said = () => fc.events.filter((e) => e.kind === "ai_msg" && e.origin === "partner").map((e) => (e.body as Bodies["ai_msg"]).text);
  return { fc, partner, report, user, read, inputs, said };
}

test("words of a turn the work opened are read with their reason, and still shown", async () => {
  const x = setup(async (_i, s) => {
    s.say("The photos are being checked."); // written before the call: asked about after, never a second message by itself
    expect(await x.fc.callTool("say", { text: "All 3,412 photos are on the NAS.", why: "result" })).toMatchObject({ ok: true });
    s.end();
  });
  x.report("done", "copied");
  await x.partner.idle();
  expect(x.said()).toEqual(["All 3,412 photos are on the NAS."]);
  expect(x.read).toMatchObject([{ text: "All 3,412 photos are on the NAS.", why: "result", tasks: ["t1"] }]);
  expect(x.inputs[0]).toContain(UNASKED_NOTE);
});

test("another thing written before say is not lost: it is asked about, unless say holds it", async () => {
  const other = "All 3,412 photos are on the NAS, and 12 of them are damaged: the list is in damaged.txt.";
  for (const [text, turns] of [["The NAS needs a new password: only you can set it.", 2], [`${other} The NAS needs a new password.`, 1]] as const) {
    const x = setup(async (_i, s) => {
      if (x.inputs.length === 1) {
        s.say(other);
        await x.fc.callTool("say", { text, why: "needs" });
      }
      s.end();
    });
    x.report("done", "copied; the NAS password expires today");
    await x.partner.idle();
    expect(x.said()).toEqual([text]);
    expect(x.inputs).toHaveLength(turns);
    if (turns === 2) expect(x.inputs[1]).toContain(other);
  }
});

test("the same in a turn about several things: a line about the one say told of is asked about", async () => {
  const x = setup(async (i, s) => {
    if (x.inputs.length === 1) {
      const a = /\[\[(\w+)\]\]/.exec(i)![1];
      s.say(`[[${a}]] 12 photos are damaged.`);
      expect(await x.fc.callTool("say", { text: `[[${a}]] The NAS needs a new password.`, why: "needs" })).toMatchObject({ ok: true });
    }
    s.end();
  });
  x.report("done", "photos copied", "t1");
  x.report("done", "blog built", "t2");
  await x.partner.idle();
  expect(x.said()).toEqual(["The NAS needs a new password."]);
  expect(x.inputs.slice(1).join("\n")).toContain("12 photos are damaged.");
});

test("a line written after say, with nothing learnt since, is not said again (D1266)", async () => {
  const x = setup(async (i, s) => {
    if (!i.includes("[whose step") && i.includes("copied")) {
      await x.fc.callTool("say", { text: "The photos are on the NAS.", why: "result" });
      s.say("Noted.");
    }
    s.end();
  });
  x.report("done", "copied");
  await x.partner.idle();
  expect(x.said()).toEqual(["The photos are on the NAS."]);
  expect(x.inputs).toHaveLength(1);
});

test("words with no reason are read without one", async () => {
  const x = setup(async (_i, s) => (s.say("Still waiting for the checks."), s.end()));
  x.report("done", "round done");
  await x.partner.idle();
  expect(x.said()).toEqual(["Still waiting for the checks."]);
  expect(x.read).toHaveLength(1);
  expect(x.read[0]!.why).toBeUndefined();
});

test("a turn with the person's own words in it is never read", async () => {
  const x = setup(async (i, s) => (i.includes("When does it go out?") && s.say("It goes out tomorrow."), s.end()));
  x.user("When does it go out?");
  x.report("done", "built");
  await x.partner.idle();
  expect(x.said()).toEqual(["It goes out tomorrow."]);
  expect(x.inputs.find((i) => i.includes("When does it go out?"))).not.toContain(UNASKED_NOTE);
  expect(x.read).toHaveLength(0);
});

test("a blocked report wakes the partner with whose step it is", async () => {
  let answer: (r: { steps: { who: "outside"; what: string; pr: string }[] }) => void = () => {};
  const x = setup(async (_i, s) => s.end(), () => new Promise((r) => (answer = r)));
  x.report("blocked", "the checks are queued");
  await new Promise((r) => setTimeout(r, 5));
  expect(x.inputs).toHaveLength(0);
  answer({ steps: [{ who: "outside", what: "the checks finish", pr: "a/b#7" }] });
  await x.partner.idle();
  expect(x.inputs).toHaveLength(1);
  expect(x.inputs[0]).toContain("waits for something outside (a/b#7): the checks finish. None of it is the user's.");
});

test("a reading that fails wakes it all the same", async () => {
  const x = setup(async (_i, s) => s.end(), async () => { throw new Error("no answer"); });
  x.report("blocked", "the checks are queued");
  await x.partner.idle();
  expect(x.inputs).toHaveLength(1);
  expect(x.inputs[0]).not.toContain("[whose step");
});

test("done while its blocked report was being read: one turn, for what is so now", async () => {
  let answer: (r: undefined) => void = () => {};
  let go: () => void = () => {};
  const held = new Promise<void>((r) => (go = r));
  const x = setup(async (_i, s) => (await held, s.end()), () => new Promise((r) => (answer = r)));
  x.report("done", "earlier work", "t2"); // a turn is running, so what comes waits in line
  await new Promise((r) => setTimeout(r, 5));
  x.report("blocked", "the checks are queued");
  x.report("done", "merged");
  answer(undefined);
  await new Promise((r) => setTimeout(r, 5));
  go();
  await x.partner.idle();
  expect(x.inputs.join("\n")).toContain("merged");
  expect(x.inputs.join("\n")).not.toContain("the checks are queued");
});

test("which turns the person opened", () => {
  const e = (kind: string, body: object, seq = 5) => ({ seq, kind, body, origin: "system", stream: "channel", ts: "" }) as unknown as LogEvent;
  expect(unopened([e("report", { taskId: "t" }), e("next_step", {})])).toBe(true);
  expect(unopened([e("waiter", { setBy: "task" })])).toBe(true);
  // One the partner set may be what they asked to be told; a kind added later speaks until somebody says otherwise.
  for (const k of ["user_msg", "decision_resolved", "waiter", "web_look", "routine", "something_new"]) expect(unopened([e("report", {}), e(k, {})])).toBe(false);
  expect(unopened([e("ai_msg", {}, -1)])).toBe(false);
  expect(unopened([])).toBe(false);
  expect(stepLine("x", { steps: [] })).toBeUndefined();
  expect(stepLine("x", { steps: [{ who: "person", what: "approve it" }] })).not.toContain("None of it");
});

test("what Ducter found out itself carries its own rule about telling, so the note isn't added", () => {
  const ev = (kind: string) => ({ seq: 1, kind, body: {} }) as unknown as LogEvent;
  expect(saysWhatToTell([ev("keep_stuck")])).toBe(true);
  expect(saysWhatToTell([ev("next_step"), ev("keep_stuck")])).toBe(true);
  expect(saysWhatToTell([ev("keep_stuck"), ev("report")])).toBe(false);
  expect(unopened([ev("keep_stuck")])).toBe(true); // still read by the shadow
});
