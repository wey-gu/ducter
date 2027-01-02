import { afterEach, expect, test } from "bun:test";
import { chmodSync, statSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { openLog } from "../src/log.ts";
import { tempDir } from "./helpers.ts";

let cleanup = () => {};
afterEach(() => cleanup());

const fresh = () => {
  const t = tempDir();
  cleanup = t.cleanup;
  const path = join(t.dir, "ducter.db");
  return { path, log: openLog({ path, persona: "default" }) };
};

test("seq is gapless and survives reopen", () => {
  const { path, log } = fresh();
  const a = log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "hi" } });
  const b = log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: "hello" } });
  expect([a.seq, b.seq]).toEqual([1, 2]);
  expect(a.persona).toBe("default");
  log.close();
  const again = openLog({ path, persona: "default" });
  expect(again.head()).toBe(2);
  expect(again.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "x" } }).seq).toBe(3);
  again.close();
});

test("supersedes round-trips and read filters work", () => {
  const { log } = fresh();
  const v1 = log.append({ stream: "channel", origin: "system", kind: "living_msg", body: { items: [] } });
  const v2 = log.append({ stream: "channel", origin: "system", kind: "living_msg", body: { items: [] }, supersedes: v1.seq });
  log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", role: "assistant", text: "x" } });
  expect(log.read({ stream: "channel" }).map((e) => e.supersedes)).toEqual([undefined, v1.seq]);
  expect(log.read({ kinds: ["task_event"] })).toHaveLength(1);
  expect(log.read({ fromSeq: 2 }).map((e) => e.seq)).toEqual([2, 3]);
  expect(log.read({ beforeSeq: 3, limit: 1 }).map((e) => e.seq)).toEqual([v2.seq]);
  expect(log.read({ limit: 2 }).map((e) => e.seq)).toEqual([2, 3]);
});

test("search finds English and Chinese, including 2-char queries", async () => {
  const { log } = fresh();
  log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "修复 foo 仓库里不稳定的测试" } });
  log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", role: "tool", tool: { name: "bash", output: "flaky test passed 10/10" }, raw: { secret: "rawonly" } } });
  expect((await log.search("不稳定")).hits.map((e) => e.seq)).toEqual([1]);
  expect((await log.search("测试")).hits.map((e) => e.seq)).toEqual([1]);
  expect((await log.search("Flaky passed")).hits.map((e) => e.seq)).toEqual([2]);
  expect((await log.search("flaky", { stream: "channel" })).hits).toEqual([]);
  expect((await log.search("rawonly")).hits).toEqual([]); // raw payloads are not indexed
  expect((await log.search('he said "quote')).hits).toEqual([]); // no FTS syntax errors
});

test("subscribers see events in seq order even when a listener appends", () => {
  const { log } = fresh();
  const seenA: number[] = [];
  const seenB: number[] = [];
  log.subscribe((e) => {
    seenA.push(e.seq);
    if (e.seq === 1) log.append({ stream: "channel", origin: "system", kind: "ai_msg", body: { text: "nested" } });
  });
  log.subscribe((e) => seenB.push(e.seq));
  log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "hi" } });
  expect(seenA).toEqual([1, 2]);
  expect(seenB).toEqual([1, 2]);
});

test("the Log and its WAL files are owner-only, also on an install made before this was enforced", () => {
  const { path, log } = fresh();
  log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "private" } });
  const mode = (f: string) => statSync(f).mode & 0o777;
  for (const f of [path, `${path}-wal`, `${path}-shm`]) expect(mode(f)).toBe(0o600);
  log.close();
  chmodSync(path, 0o644); // an older install
  const again = openLog({ path, persona: "default" });
  expect(mode(path)).toBe(0o600);
  again.close();
});

test("a fresh data dir is owner-only", async () => {
  const t = tempDir();
  cleanup = t.cleanup;
  const { startCore } = await import("../src/core.ts");
  const dir = join(t.dir, "fresh", ".ducter");
  const core = startCore({ dataDir: dir, port: 0 });
  await core.stop();
  expect(statSync(dir).mode & 0o777).toBe(0o700);
});

test("an existing loose data dir from an older install is tightened", async () => {
  const t = tempDir();
  cleanup = t.cleanup;
  const { startCore } = await import("../src/core.ts");
  const { mkdirSync, chmodSync } = await import("node:fs");
  const dir = join(t.dir, "old", ".ducter");
  mkdirSync(dir, { recursive: true });
  chmodSync(dir, 0o775);
  const core = startCore({ dataDir: dir, port: 0 });
  await core.stop();
  expect(statSync(dir).mode & 0o777).toBe(0o700);
});

// D1055 (hel: 70 s of a 126 s start parsed every task_event to find a few session ids): `has` keeps
// only the events whose body names a key, matched by the store, in seq order across streams.
test("read with has: only events naming one of the keys, across streams, in order", () => {
  const { log } = fresh();
  for (let i = 0; i < 50; i++) log.append({ stream: `task:t${i % 3}`, origin: "task", kind: "task_event", body: { taskId: `t${i % 3}`, raw: { kind: "tool_use", text: `step ${i} sessionIdish` } } as never });
  const a = log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", raw: { sessionId: "s1" } } as never });
  const b = log.append({ stream: "task:t2", origin: "task", kind: "task_event", body: { taskId: "t2", raw: { kind: "compaction_ended", compactions: 2 } } as never });
  log.append({ stream: "task:t2", origin: "task", kind: "report", body: { taskId: "t2", state: "done", summary: "sessionId in a report", questions: [], evidence: [] } as never });
  const got = log.read({ fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: ["task_event"], has: ["sessionId", "compaction_ended"] });
  expect(got.map((e) => e.seq)).toEqual([a.seq, b.seq]);
});

// D1058: `text` keeps only events whose body holds the plain text anywhere: a tool's name with its
// server's prefix (mcp__ducter__review_report), which a quoted key would miss.
test("read with text: a plain substring of the body, the latest limit of them", () => {
  const { log } = fresh();
  for (let i = 0; i < 30; i++) log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", tool: { name: "Bash", input: { cmd: `ls ${i}` } } } as never });
  const a = log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", tool: { name: "mcp__ducter__review_report", input: { prs: [] } } } as never });
  log.append({ stream: "task:t2", origin: "task", kind: "task_event", body: { taskId: "t2", tool: { name: "review_report", input: {} } } as never });
  const b = log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", tool: { name: "review_report", input: {} } } as never });
  expect(log.read({ stream: "task:t1", kinds: ["task_event"], text: "review_report" }).map((e) => e.seq)).toEqual([a.seq, b.seq]);
  expect(log.read({ stream: "task:t1", kinds: ["task_event"], text: "review_report", limit: 1 }).map((e) => e.seq)).toEqual([b.seq]);
});

test("a read within one stream searches that stream's index, never every event of its kind", () => {
  // hel, 2026-12-16: with a stream and kinds SQLite chose events_kind and walked all 132k task events
  // for each of 567 tasks at start (0.1 s each); within one stream the kind must never pick the index.
  const { path, log } = fresh();
  for (let i = 0; i < 50; i++) log.append({ stream: `task:t${i % 5}`, origin: "task", kind: "task_event", body: { taskId: `t${i % 5}`, n: i } as never });
  const seen: string[] = [];
  const query = Database.prototype.query;
  Database.prototype.query = function (this: Database, sql: string) {
    if (sql.includes("FROM events")) seen.push(sql);
    return query.call(this, sql);
  } as typeof query;
  try {
    log.read({ stream: "task:t1", kinds: ["task_event"], fromSeq: 0, has: ["n"] });
    log.read({ stream: "task:t1", kinds: ["task_event", "report"], limit: 5 });
  } finally {
    Database.prototype.query = query;
  }
  expect(seen).toHaveLength(2);
  const db = new Database(path, { readonly: true });
  try {
    for (const sql of seen) {
      const n = (sql.match(/\?/g) ?? []).length;
      const args = ["task:t1", ...Array(n - 1).fill(0)];
      const plan = (db.query(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as { detail: string }[]).map((r) => r.detail).join(" | ");
      expect(plan).toContain("INDEX events_stream");
      expect(plan).not.toMatch(/INDEX events_kind\b/);
    }
  } finally {
    db.close();
  }
});

test("a rare kind in a huge stream is sought, not walked (D1079, #810)", () => {
  // hel, 2026-12-19: "channel" held 71k events and each partner's questions read its 587 decisions
  // and their resolutions; on events_stream every read walked all 71k (64-88 ms, ~8 a listing).
  const { path, log } = fresh();
  for (let i = 0; i < 400; i++) log.append({ stream: "channel", origin: "partner", kind: i % 100 ? "partner_msg" : "decision", body: { n: i } as never });
  const seen: string[] = [];
  const query = Database.prototype.query;
  Database.prototype.query = function (this: Database, sql: string) {
    if (sql.includes("FROM events")) seen.push(sql);
    return query.call(this, sql);
  } as typeof query;
  let got: number;
  try {
    got = log.read({ stream: "channel", kinds: ["decision"], limit: 2000 }).length;
  } finally {
    Database.prototype.query = query;
  }
  expect(got).toBe(4);
  const db = new Database(path, { readonly: true });
  try {
    const plan = (db.query(`EXPLAIN QUERY PLAN ${seen[0]}`).all("decision", "channel", 2000, 2000) as { detail: string }[]).map((r) => r.detail).join(" | ");
    // D1327: by the kind's own index, where its rows lie together; never through the whole stream.
    expect(plan).toContain("events_facts (kind=?)");
  } finally {
    db.close();
  }
});

test("the person's words are found by what they are, not by going through the conversation (D1318)", () => {
  // A fresh session's first message reads every word of theirs, oldest first: it went through all that was ever written there.
  const { path, log } = fresh();
  for (let i = 0; i < 400; i++) log.append({ stream: "channel", origin: "user", kind: (["user_msg", "decision_resolved"] as const)[i % 100] ?? "living_msg", body: { n: i } as never });
  const seen: { sql: string; args: unknown[] }[] = [];
  const query = Database.prototype.query;
  Database.prototype.query = function (this: Database, sql: string) {
    const st = query.call(this, sql);
    if (!sql.includes("FROM events")) return st;
    return { all: (...args: never[]) => (seen.push({ sql, args }), st.all(...args)) } as never;
  } as typeof query;
  let got: number[];
  try {
    got = log.read({ stream: "channel", fromSeq: 2, beforeSeq: 302, kinds: ["user_msg", "decision_resolved"], limit: 500 }).map((e) => e.seq);
  } finally {
    Database.prototype.query = query;
  }
  expect(got).toEqual([2, 101, 102, 201, 202, 301]);
  const db = new Database(path, { readonly: true });
  try {
    const plan = (db.query(`EXPLAIN QUERY PLAN ${seen[0]!.sql}`).all(...(seen[0]!.args as never[])) as { detail: string }[]).map((r) => r.detail);
    expect(plan.filter((d) => d.includes("events_stream_kind (stream=? AND kind=? AND seq>? AND seq<?)"))).toHaveLength(2);
    expect(plan.filter((d) => /events USING INDEX events_stream |SCAN events/.test(d))).toEqual([]);
  } finally {
    db.close();
  }
});

test("the conversation's language is worked out again only after a new event (D1081)", async () => {
  const { talkLang } = await import("../src/lang.ts");
  const { log } = fresh();
  const read = log.read.bind(log);
  let reads = 0;
  log.read = ((o?: Parameters<typeof read>[0]) => (reads++, read(o))) as typeof log.read;
  log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "今天先把发布做完，然后看一下新的 issue" } as never });
  expect(talkLang(undefined, log)).toBe("zh");
  expect(talkLang(undefined, log)).toBe("zh");
  expect(reads).toBe(1);
  for (let i = 0; i < 3; i++) log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "Let's ship the release first and then look at the new issues today" } as never });
  expect(talkLang(undefined, log)).toBe("en");
  expect(reads).toBe(2);
});
