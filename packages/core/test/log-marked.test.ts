import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLog, readAhead, type SqliteLog } from "../src/log.ts";

// D1178: what a start looks for among the task events comes from an index of just the marked ones.
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const at = () => {
  const d = mkdtempSync(join(tmpdir(), "log-marked-"));
  dirs.push(d);
  return join(d, "l.db");
};
const ev = (log: SqliteLog, task: string, raw: Record<string, unknown>) =>
  log.append({ stream: `task:${task}`, origin: "task", kind: "task_event", body: { taskId: task, role: "system", raw } as never }).seq;
const all = { fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: ["task_event"] as ["task_event"] };
const seqs = (evs: { seq: number }[]) => evs.map((e) => e.seq);

test("marked reads give the same events, in order, across tasks, and later ones too", () => {
  const log = openLog({ path: at(), persona: "p" });
  const a = ev(log, "a", { sessionId: "s1" });
  ev(log, "a", { note: "sessionId in words only" });
  const b = ev(log, "b", { compaction_ended: 1 });
  const r = ev(log, "b", { tool: "mcp__ducter__review_report" });
  const other = ev(log, "b", { unlisted: true });
  expect(seqs(log.read({ ...all, has: ["sessionId", "compaction_ended"] }))).toEqual([a, b]);
  expect(seqs(log.read({ ...all, has: ["sessionId"] }))).toEqual([a]);
  expect(seqs(log.read({ ...all, text: "review_report" }))).toEqual([r]);
  // A key the index doesn't hold is still found, by the walk.
  expect(seqs(log.read({ ...all, has: ["unlisted"] }))).toEqual([other]);
  expect(seqs(log.read({ ...all, has: ["sessionId", "unlisted"] }))).toEqual([a, other]);
  expect(seqs(log.read({ ...all, text: "unlisted" }))).toEqual([other]);
  const c = ev(log, "c", { sessionId: "s2" });
  expect(seqs(log.read({ ...all, has: ["sessionId"] }))).toEqual([a, c]);
  expect(seqs(log.read({ limit: 1, kinds: ["task_event"], has: ["sessionId"] }))).toEqual([c]);
  log.close();
});

test("a Log written before the index, or with an older one, gets this version's on open", () => {
  const path = at();
  const log = openLog({ path, persona: "p" });
  const a = ev(log, "a", { sessionId: "s1" });
  const b = ev(log, "a", { settled: { state: "merged" } });
  log.close();
  const sqlOf = () => {
    const db = new Database(path);
    const sql = (db.query("SELECT sql FROM sqlite_master WHERE name = 'events_marked'").get() as { sql: string } | null)?.sql;
    db.close();
    return sql;
  };
  const want = sqlOf();
  expect(want).toContain("review_report");
  for (const old of ["", "CREATE INDEX events_marked ON events(seq) WHERE kind = 'task_event' AND instr(body, 'sessionId') > 0"]) {
    const db = new Database(path);
    db.exec(`DROP INDEX events_marked; ${old}`);
    db.close();
    const again = openLog({ path, persona: "p" });
    expect(seqs(again.read({ ...all, has: ["sessionId", "settled"] }))).toEqual([a, b]);
    again.close();
    expect(sqlOf()).toBe(want);
  }
});

// D1190: every kind but the task events is read from one place, kept by kind, never row by row across the file.
test("reads by kind come whole from the facts index: same events, same order, same limits", () => {
  const path = at();
  const log = openLog({ path, persona: "p" });
  const say = (kind: "user_msg" | "ai_msg", text: string, supersedes?: number) =>
    log.append({ stream: "channel", origin: "user", kind, body: { text } as never, ...(supersedes ? { supersedes } : {}) }).seq;
  const u1 = say("user_msg", "one");
  ev(log, "a", { note: 1 });
  const a1 = say("ai_msg", "two");
  const u2 = say("user_msg", "three", u1);
  const t = ev(log, "a", { note: 2 });
  const both = { kinds: ["user_msg", "ai_msg"] as ("user_msg" | "ai_msg")[] };
  expect(seqs(log.read({ ...both, fromSeq: 0, limit: 100 }))).toEqual([u1, a1, u2]);
  expect(seqs(log.read({ ...both, limit: 2 }))).toEqual([a1, u2]);
  expect(seqs(log.read({ ...both, beforeSeq: u2 }))).toEqual([u1, a1]);
  expect(seqs(log.read({ ...both, text: "three" }))).toEqual([u2]);
  expect(seqs(log.read({ kinds: ["user_msg", "task_event"], limit: 2 }))).toEqual([u2, t]);
  expect(log.read({ kinds: ["user_msg"], limit: 1 })[0]).toEqual(log.read({ fromSeq: u2, limit: 1 })[0]!);
  log.close();
  const db = new Database(path);
  const plan = (db.query("EXPLAIN QUERY PLAN SELECT * FROM events INDEXED BY events_facts WHERE kind IN (?) AND kind <> 'task_event' ORDER BY seq").all("user_msg") as { detail: string }[]).map((r) => r.detail).join(" ");
  db.close();
  expect(plan).toContain("COVERING INDEX events_facts");
});

// D1214: the words said to a task are read from their own index, whatever else its stream holds.
test("a task's words come from the words index: same events, same order; an older Log gets it on open", () => {
  const path = at();
  const log = openLog({ path, persona: "p" });
  const say = (stream: string, body: object) => log.append({ stream, origin: "user", kind: "task_event", body: { taskId: "a", ...body } as never }).seq;
  const w1 = say("task:a", { role: "user", from: "user", text: "one" });
  say("task:a", { role: "assistant", text: "a step" });
  say("task:b", { role: "user", from: "user", text: "elsewhere" });
  const w2 = say("task:a", { role: "user", from: "partner", text: "two" });
  const n = say("task:a", { role: "system", raw: { notHere: "c1" } });
  const words = { stream: "task:a", kinds: ["task_event"] as ["task_event"], limit: Number.MAX_SAFE_INTEGER };
  const check = (l: ReturnType<typeof openLog>) => {
    expect(seqs(l.read({ ...words, text: '"role":"user"' }))).toEqual([w1, w2]);
    expect(seqs(l.read({ ...words, text: '"role":"user"', limit: 1 }))).toEqual([w2]);
    expect(seqs(l.read({ ...words, text: '"notHere"' }))).toEqual([n]);
  };
  check(log);
  log.close();
  const db = new Database(path);
  db.exec("DROP INDEX events_words");
  db.close();
  const again = openLog({ path, persona: "p" });
  check(again);
  again.close();
  const now = new Database(path);
  expect(now.query("SELECT 1 AS one FROM sqlite_master WHERE name = 'events_words'").get()).toBeTruthy();
  now.close();
});

// D1205: a start's reads of the channel's whole history come from there too; a task's own and a bounded read don't change.
test("the channel's whole history of a kind is the same from the facts index", () => {
  const log = openLog({ path: at(), persona: "p" });
  const say = (stream: string, text: string) => log.append({ stream, origin: "user", kind: "user_msg", body: { text } as never }).seq;
  const a = say("channel", "one");
  const t = say("task:a", "elsewhere");
  const b = say("channel", "two");
  const whole = { fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: ["user_msg"] as ["user_msg"] };
  expect(seqs(log.read({ ...whole, stream: "channel" }))).toEqual([a, b]);
  expect(seqs(log.read({ ...whole, stream: "task:a" }))).toEqual([t]);
  expect(seqs(log.read({ stream: "channel", kinds: ["user_msg"], limit: 1 }))).toEqual([b]);
  log.close();
});

test("reading ahead reads all of it while the Log is written, stops when its time is up, and never throws", () => {
  const path = at();
  expect(readAhead(path)).toEqual({ steps: 0, all: false });
  const log = openLog({ path, persona: "p" });
  ev(log, "a", { sessionId: "s1" });
  log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "one" } as never });
  // One kind, the marked events, the rows.
  expect(readAhead(path)).toEqual({ steps: 3, all: true });
  let t = 0;
  expect(readAhead(path, 10, () => (t += 20))).toEqual({ steps: 1, all: false });
  expect(log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "two" } as never }).seq).toBe(3);
  log.close();
  const db = new Database(path);
  db.exec("DROP INDEX events_facts");
  db.close();
  expect(readAhead(path)).toEqual({ steps: 0, all: false });
});
