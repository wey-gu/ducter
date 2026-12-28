// D473: what the partner reads when Ducter hands it a task it couldn't mend by itself.
import { expect, test } from "bun:test";
import type { Bodies, CantStart } from "../../protocol/src/index.ts";
import { renderTrigger, renderMend } from "../src/render.ts";

const cant: CantStart = { why: "no_folder", computer: "Hetzner Server", what: "mem", path: "/root/dev/mem" };

test("a start Ducter couldn't mend: why, where, what it tried, what is left, and find another way before asking", () => {
  const m: Bodies["mend"] = { taskId: "smx2jjb3", cls: "start", rung: "rethink", attempt: 2, tried: [{ how: "reopen", ok: true, at: "" }], why: "no_folder", state: "ok" };
  const s = renderMend(m, "在 hel 用 Gemini 审阅 Mem 长文案", { ...cant, elsewhere: { device: "local", name: "MacBook" } });
  expect(s).toContain("couldn't start on Hetzner Server: that folder isn't there (/root/dev/mem)");
  expect(s).toContain("Ducter already started it again, fresh");
  expect(s).toContain("Still possible: MacBook has a copy");
  expect(s).toContain('task_open with replaces "smx2jjb3"');
  expect(s).toContain("its repository as place.remote");
  expect(s).toContain("The user hasn't been told");
  expect(s).not.toContain("Ask the user once now");
});

test("the second time it comes back, the partner asks once, with the one real fix", () => {
  const s = renderMend({ taskId: "t", cls: "start", rung: "rethink", attempt: 3, tried: [], why: "agent", state: "ok", again: true }, "Fix the README", { why: "agent", computer: "haswell", what: "Codex" });
  expect(s).toContain("its agent couldn't start there");
  expect(s).toContain("Ask the user once now");
});

test("a stall: carry it on, never redo anything outward", () => {
  const s = renderMend({ taskId: "t", cls: "stall", rung: "rethink", attempt: 1, tried: [], why: "stall", state: "ok" }, "Fix the README");
  expect(s).toContain("stopped without a report");
  expect(s).toContain("Never ask it to redo anything it already sent");
});

// D1164: the second in a row says so, since when, and what more of the same is worth.
test("the second stop in a row: how many, how long, its last words, and something else than more words", () => {
  const m: Bodies["mend"] = { taskId: "rel01", cls: "stall", rung: "rethink", attempt: 2, tried: [], why: "stall", state: "ok" };
  const f = { agent: "Codex", computer: "hel", ranMs: 9_000, toolCalls: 3, lastWords: "Still looking." };
  const s = renderMend({ ...m, inRow: { n: 2, since: new Date(Date.now() - 12 * 60_000).toISOString() } }, "Release 0.10.137", undefined, f);
  expect(s).toContain("turn 2 in a row that ended with no report and nothing from the user in between (the first ended 12 min ago)");
  expect(s).toContain("Still looking.");
  expect(s).toContain("another agent (task_switch), a narrower ask that one turn can finish, or one short question to the user");
  expect(s).toContain("Ducter pauses it and asks the user itself");
  expect(renderMend(m, "Release 0.10.137", undefined, f)).not.toContain("in a row");
  // Waiting for CI isn't a fault: the wait is the partner's to set, at the first stop already.
  for (const inRow of [undefined, { n: 2 }]) expect(renderMend({ ...m, ...(inRow ? { inRow } : {}) }, "Release 0.10.137", undefined, f)).toContain('set that wait for it yourself now, wait_for with taskId "rel01"');
  expect(s).toContain("If it waits for something outside, only wait_for ends this.");
});

// D477: a hand-over carries facts for the partner to judge, never a verdict code made.
test("a stall's facts and the person's recorded word go to the partner as facts", () => {
  const s = renderMend({ taskId: "lint01", cls: "stall", rung: "rethink", attempt: 1, tried: [], why: "stall", state: "ok" }, "Fix the lint warnings in foo", undefined, { agent: "Antigravity", computer: "MacBook", ranMs: 9_000, toolCalls: 0, lastWords: "You have exhausted your capacity on this model.", where: "only on hel" });
  expect(s).toContain("its agent: Antigravity on MacBook; it ran 9 s; 0 tool calls; its last words:");
  expect(s).toContain("The user said this work runs only on hel");
  expect(s).toContain("Judge from the facts");
  expect(s).toContain('replaces "lint01"');
});

test("#363: a task that ran couldn't carry on: the answer is held, keep this same task (task_switch, never task_open), say one line", () => {
  const m: Bodies["mend"] = { taskId: "g3630001", cls: "start", rung: "rethink", attempt: 1, tried: [], why: "not_installed", state: "ok", same: true };
  const s = renderMend(m, "Write the 0.1.137 release notes", { why: "not_installed", computer: "windows-book", what: "pi", harness: "pi", device: "w1", resume: true, detail: "harness pi is not installed" });
  expect(s).toContain("couldn't carry on on windows-book: its agent isn't installed on that computer");
  expect(s).toContain("the task holds it, and it goes first with the next words");
  expect(s).toContain("task_switch this same task there (never task_open");
  expect(s).toContain("they said Go to what, not to who or where");
  expect(s).not.toContain("couldn't start");
  expect(s).not.toContain('task_open with replaces "g3630001"');
  const again = renderMend({ ...m, again: true }, "Write the 0.1.137 release notes", { why: "not_installed", computer: "windows-book", what: "pi", harness: "pi", resume: true });
  expect(again).toContain("Tell the user once now");
});

test("D1127: a download that broke off: the connection is the cause, not the agent, and where a copy is", () => {
  const s = renderMend({ taskId: "pi8wgj9w", cls: "start", rung: "rethink", attempt: 2, tried: [{ how: "reopen", ok: true, at: "" }], why: "download", state: "ok" }, "Mobile Mem", { why: "clone_failed", download: true, computer: "Macbook Pro M3", what: "mem", elsewhere: { device: "w2", name: "haswell" } });
  expect(s).toContain("connection to the Git host broke off");
  expect(s).toContain("Still possible: haswell has a copy");
  expect(s).not.toContain("something went wrong");
});

test("D1206: an agent that lost its sign-in in the middle of its work: hand it on, and say the one thing that is theirs", () => {
  const s = renderMend({ taskId: "t9", cls: "start", rung: "rethink", attempt: 1, tried: [], state: "ok", why: "signed_out" } as never, "Morning notes", { why: "signed_out", computer: "server", harness: "claude-code", device: "local", resume: true, midway: true, detail: "Failed to authenticate: this login reached its time limit" });
  expect(s).toContain("broke off in the middle of its work on server");
  expect(s).toContain("task_switch this same task");
  expect(s).toContain("sign in again");
  expect(s).not.toContain("answer"); // nobody's answer is waiting
});

test("D1214: a task told twice what comes next: the partner looks, asks only what the user alone can do, never whether to stop it", () => {
  const s = renderTrigger({ seq: 1, ts: "2026-12-28T08:00:00Z", stream: "task:t1", origin: "system", kind: "next_step", body: { taskId: "t1", key: "k", steps: [{ who: "person", what: "say yes to the merge", pr: "acme/app#42" }], stuck: true } } as never, { taskTitle: () => "Fix the login" } as never)!;
  expect(s).toContain('"Fix the login" (t1)');
  expect(s).toContain("- the user's: say yes to the merge (acme/app#42)");
  expect(s).toContain("Never ask whether to stop it");
});
