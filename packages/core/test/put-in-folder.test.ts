// D1202: what's done goes in the person's folder only on their own words: found in the Log, read by
// another model, and merged by Ducter's own checked merge. Fakes only: no git, no model.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Runner, TaskCard } from "@ducter/protocol";
import { startCore } from "../src/core.ts";
import { folderQuestion } from "../src/folder-read.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});
const TASK = "hall";
const SAID = "Two outputs, please. What's done has to end up in my folder.";
const mark = (words: string, note = "") => `<user-words at="2026-12-28T00:00:00Z">\n${words}\n</user-words>${note ? `\n\n<partner-note>\n${note}\n</partner-note>` : ""}`;

function boot(o: { brief?: string; pick?: string; merge?: object; untrusted?: true } = {}) {
  const t = tempDir();
  const reads: string[] = [];
  const pick = { now: o.pick ?? "yes" };
  const core = startCore({
    dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5,
    decide: { backend: () => ({ id: "model", read: async (q) => (reads.push(q.state), { pick: pick.now }) }) },
    deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [{ harness: "claude-code", installed: true, loggedIn: true, canBePartner: true }], kind: async () => "laptop" } as never,
  });
  stops.push(t.cleanup, () => core.stop());
  core.setPartner({ onTrigger: () => {} });
  const merges: unknown[] = [];
  core.setRunner({
    harness: { start: async () => Promise.reject(new Error("no model")), available: async () => [] },
    openTask: async (): Promise<TaskCard> => Promise.reject(new Error("no")),
    send: async () => ({ delivered: "prompted" as const }),
    interrupt: async () => {},
    drop: async () => {},
    merge: async (_: string, how: unknown) => (merges.push(how), o.merge ?? { ok: true, message: "Merged.", ref: "1f2e3d4c5b6a79880123456789abcdef01234567" }),
  } as unknown as Runner);
  core.log.append({ stream: `task:${TASK}`, origin: "partner", kind: "task_open", body: { taskId: TASK, title: "Hall", project: "", place: { kind: "repo", device: "local", repoPath: "/r/hall", branch: "ducter/hall", baseBranch: "main" }, harness: "codex", brief: o.brief ?? mark(SAID, "Merge it into main when done."), ...(o.untrusted ? { untrusted: { from: ["web"] } } : {}) } as never });
  core.tasks.setState(TASK, "working", "hot");
  const call = (their_words: string) => core.mcp.call({ role: "task", taskId: TASK } as never, "put_in_folder", { their_words }) as Promise<{ ok: boolean; error?: string }>;
  const say = (text: string) => core.log.append({ stream: `task:${TASK}`, origin: "user", kind: "task_event", body: { taskId: TASK, role: "user", from: "user", text } as never });
  const listed = () => core.mcp.listed({ role: "task", taskId: TASK } as never) as unknown as string[];
  return { core, reads, merges, call, say, listed, pick };
}

test("their words, read as yes: merged in the task's own turn, said in Done for you with the words, asked once until they say more", async () => {
  const b = boot();
  expect(b.listed()).toContain("put_in_folder");
  expect(await b.call("What's done has to end up  in my folder.")).toMatchObject({ ok: true, folder: "/r/hall" });
  expect((await b.call("What's done has to end up  in my folder.")).ok).toBe(true);
  expect(b.merges).toEqual([{ commit: "Hall", byTask: true }, { commit: "Hall", byTask: true }]);
  expect(b.reads).toHaveLength(1);
  const job = b.core.log.read({ stream: "channel", kinds: ["job_status"], limit: 9 }).map((e) => e.body as Bodies["job_status"]).find((j) => j.act === "merge");
  expect(job).toMatchObject({ taskId: TASK, by: "rule", said: "What's done has to end up  in my folder." });
  // A later word may take it back, so everything is read again.
  b.say("Wait with my folder for now, I want to look first.");
  b.pick.now = "no";
  expect((await b.call("What's done has to end up in my folder.")).ok).toBe(false);
  expect(b.reads[1]).toContain("I want to look first");
  // Another sentence is another question.
  await b.call("Two outputs, please.");
  expect(b.reads).toHaveLength(3);
  expect(b.merges).toHaveLength(2);
});

test("the partner's note, made-up words, a no and a read that fails never merge", async () => {
  const b = boot();
  expect((await b.call("Merge it into main when done.")).ok).toBe(false); // Ducter's note, not theirs
  expect((await b.call("put it in my folder")).ok).toBe(false); // never said
  expect((await b.call("a")).ok).toBe(false); // too little to be a sentence of theirs
  expect(b.reads).toHaveLength(0);
  for (const pick of ["no", "perhaps"]) expect((await boot({ pick }).call(SAID)).ok).toBe(false);
  expect(b.merges).toHaveLength(0);
});

test("a brief that isn't in their own words holds none; a refused merge is said and logs nothing", async () => {
  expect((await boot({ brief: SAID }).call(SAID)).ok).toBe(false);
  const b = boot({ merge: { ok: false, message: "main has changes of yours in the way." } });
  const r = await b.call(SAID);
  expect(r.error).toContain("changes of yours in the way");
  expect(b.core.log.read({ stream: "channel", kinds: ["job_status"], limit: 9 }).some((e) => (e.body as Bodies["job_status"]).act === "merge")).toBe(false);
});

test("a task that began with other people's words has no such tool", async () => {
  const b = boot({ untrusted: true });
  expect(b.listed()).not.toContain("put_in_folder");
});

test("too much said: the newest words are the ones read", () => {
  const q = folderQuestion({ folder: "/r", base: "main", said: ["a".repeat(11_990), "put it in my folder", "no, wait"], sentence: "put it in my folder" });
  expect(q.state).toContain("no, wait");
  expect(q.state).not.toContain("aaaa");
});

test("a read that nobody answered is asked once more, and is never told as a no", async () => {
  const b = boot({ pick: "perhaps" }); // no such answer: it falls back
  const r = await b.call(SAID);
  expect(b.reads).toHaveLength(2);
  expect(r.error).toContain("couldn't be checked just now");
  b.pick.now = "yes";
  expect((await b.call(SAID)).ok).toBe(true);
});
