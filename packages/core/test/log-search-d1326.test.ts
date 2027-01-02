// D1326: a search finds what the one before it found, from the indexes alone, and the home goes on answering meanwhile.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { bigramQuery, fuseRanks } from "@ducter/protocol/src/search.ts";
import { holdLine, took, watchHolds } from "../src/hold-watch.ts";
import { openReader, type LogReader } from "../src/log-reader.ts";
import { createSearch } from "../src/log-search.ts";
import { openLog, type SqliteLog } from "../src/log.ts";
import { tempDir } from "./helpers.ts";

const t = tempDir();
const path = join(t.dir, "ducter.db");
let log: SqliteLog;
let db: Database;
const N = Number(process.env.SEARCH_N ?? 6_000);
const WORDS = "部署 权限 权 限 数据库 服务器 测试不稳定 预算表 登录 PR pr ci 的 了 API v2 50% a_b a%b deploy Deploying server export.ts packages/core login Élan élan naïve カタカナ ア・イ テスト 한국어 \"quoted\" it's C++ 1,024 日本語 搜索先用FTS5 merge release worktree".split(" ");
let seed = 7;
const rnd = (n: number) => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648), Math.floor((seed / 2_147_483_648) * n));
const words = (n: number) => Array.from({ length: n }, () => WORDS[rnd(WORDS.length)]!);
beforeAll(() => {
  log = openLog({ path, persona: "default" });
  for (let i = 0; i < N; i++) {
    const text = words(1 + rnd(9)).join(rnd(3) ? " " : rnd(2) ? "，" : "");
    if (i % 3 === 0) log.append({ stream: "channel", origin: "user", kind: i % 2 ? "ai_msg" : "user_msg", body: { text } } as never);
    else log.append({ stream: `task:t${i % 40}`, origin: "task", kind: i % 7 ? "task_event" : "checkpoint", body: { taskId: `t${i % 40}`, text } } as never);
  }
  db = new Database(path, { readonly: true });
}, 60_000); // thousands of writes: over 5 s on a busy disk
afterAll(() => (log.close(), db.close(), t.cleanup()));

/** The search as it was before D1326, word for word. */
function before(query: string, { stream, limit = 20, beforeSeq }: { stream?: string; limit?: number; beforeSeq?: number } = {}): number[] {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scopeArgs = [...(stream ? [stream] : []), ...(beforeSeq != null ? [beforeSeq] : [])];
  const where = `${stream ? "AND e.stream = ?" : ""} ${beforeSeq != null ? "AND e.seq < ?" : ""}`;
  const whole = terms.every((x) => [...x].length >= 3);
  const match = whole ? "events_fts MATCH ?" : terms.map(() => "events_fts.text LIKE ? ESCAPE '\\'").join(" AND ");
  const args = whole ? [terms.map((x) => `"${x.replaceAll('"', '""')}"`).join(" AND ")] : terms.map((x) => `%${x.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const exact = db.query(`SELECT e.seq, e.kind FROM events_fts JOIN events e ON e.seq = events_fts.rowid WHERE ${match} ${where} ORDER BY e.seq DESC LIMIT ?`).all(...args, ...scopeArgs, 50) as { seq: number; kind: string }[];
  const q = bigramQuery(query);
  const ranked = q ? (db.query(`SELECT e.seq, e.kind FROM events_bg JOIN events e ON e.seq = events_bg.rowid WHERE events_bg MATCH ? ${where} ORDER BY bm25(events_bg) LIMIT ?`).all(q, ...scopeArgs, 50) as { seq: number; kind: string }[]) : [];
  const kinds = new Map([...exact, ...ranked].map((r) => [r.seq, r.kind]));
  return fuseRanks([{ seqs: exact.map((r) => r.seq), weight: 1 }, { seqs: ranked.map((r) => r.seq), weight: 1 }, { seqs: [...kinds.keys()].sort((a, b) => b - a), weight: 0.3 }], (s) => (kinds.get(s) === "user_msg" ? 1.15 : 1)).slice(0, limit);
}

test("it finds what the search before it found, in the same order: Chinese, English, both, quotes, % and _", async () => {
  const odd: string[] = [];
  const asks = [...WORDS, ...Array.from({ length: 160 }, () => words(1 + rnd(4)).join(" ")), "部署 PR", "权限 数据库 élan", "不稳", "稳定 测", "ア・", "・イ", "没有这个词", "zzz 部署", "%", "_", "\"", "  "];
  for (const [i, q] of asks.entries())
    for (const o of [{}, { stream: "channel", limit: 100 }, { stream: "task:t7", limit: 100 }, { beforeSeq: Math.floor(N / 2), limit: 8 }].slice(i % 2, (i % 2) + 2)) {
      const { hits, backTo } = await log.search(q, o);
      if (backTo || JSON.stringify(hits.map((e) => e.seq)) !== JSON.stringify(before(q, o))) odd.push(`${q} ${JSON.stringify(o)}`);
    }
  expect(odd).toEqual([]);
}, 60_000);

/** Every statement of a search, with what it did to the texts and rows that lie one by one on the disk. */
const watched = (real: LogReader) => {
  const said: { sql: string; args: (string | number)[]; rows: number }[] = [];
  const r: LogReader = { close: () => real.close(), all: async <T>(sql: string, args: (string | number)[]) => ((rows) => (said.push({ sql, args, rows: rows.length }), rows))(await real.all<T>(sql, args)) };
  const plan = (x: (typeof said)[number]) => (db.query(`EXPLAIN QUERY PLAN ${x.sql}`).all(...x.args) as { detail: string }[]).map((d) => d.detail);
  return { r, said, plan };
};

test("one short word beside long ones no longer goes through every text: by the index, and only the few kept are fetched", async () => {
  const w = watched(openReader(path));
  const search = createSearch({ reader: w.r, head: () => log.head() });
  for (const q of ["packages/core 权限 部署 export.ts", "权限", "deploy server", "权限 部署"]) await search(q, { limit: 12 });
  w.r.close();
  const fetched = w.said.filter((x) => /FROM events_fts_content|SELECT \* FROM events|SELECT ts FROM events/.test(x.sql));
  expect(fetched.every((x) => x.sql.startsWith("SELECT * FROM events WHERE seq IN") && x.rows <= 12)).toBe(true);
  // What goes by the event's number looks it up where the index alone answers.
  for (const x of w.said) for (const d of w.plan(x)) if (!fetched.includes(x) && /\b(SCAN|SEARCH) events\b/.test(d)) expect(d).toContain("COVERING INDEX");
});

test("only short words: the newest first, so many texts and no more, and it says how far back it looked", async () => {
  const w = watched(openReader(path));
  const search = createSearch<{ seq: number }>({ reader: w.r, head: () => log.head(), texts: 1_000 });
  const none = await search("q7");
  const looked = w.said.filter((x) => x.sql.includes("events_fts_content")).reduce((n, x) => n + (JSON.parse(x.args[0] as string) as number[]).length, 0);
  expect(none.rows).toEqual([]);
  expect(looked).toBe(1_000);
  expect(none.backTo).toBe(log.read({ fromSeq: log.head() - 999, limit: 1 })[0]!.ts);
  expect((await search("PR")).backTo).toBeUndefined(); // enough found on the way
  w.r.close();
});

test("a gone asker's search reads nothing more, and the next one is answered", async () => {
  const w = watched(openReader(path));
  const search = createSearch<{ seq: number }>({ reader: w.r, head: () => log.head() });
  const gone = new AbortController();
  const first = search("q7", { signal: gone.signal });
  const waits = search("q8", { signal: gone.signal });
  const next = search("权限");
  while (!w.said.length) await Bun.sleep(0);
  gone.abort();
  const at = w.said.length;
  for (const p of [first, waits]) expect(await p.then(() => "found", () => "ended")).toBe("ended");
  expect((await next).rows.length).toBeGreaterThan(0);
  expect(w.said.slice(at + 1).every((x) => !x.args.some((a) => `${a}`.includes("q7") || `${a}`.includes("q8")))).toBe(true);
  w.r.close();
});

test("a long read goes on beside the loop, and a broken one leaves the next whole", async () => {
  const r = openReader(path);
  let turns = 0;
  const timer = setInterval(() => turns++, 5);
  const t0 = performance.now();
  await r.all("WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 3000000) SELECT count(*) AS n FROM c", []);
  const ms = performance.now() - t0;
  clearInterval(timer);
  expect(turns).toBeGreaterThan(ms / 5 / 4);
  expect(await r.all("SELECT nothing", []).then(() => "", (e: Error) => e.message)).toContain("nothing");
  expect(await r.all("SELECT 1 AS one", [])).toEqual([{ one: 1 }]);
  expect(await r.all("CREATE TABLE x (y)", []).then(() => "", (e: Error) => e.message)).not.toBe("");
  r.close();
});

test("a hold is said in one line that names the read, never its words; none when nothing held", async () => {
  const lines: string[] = [];
  const stop = watchHolds({ ms: 100, every: 20, log: (l) => lines.push(l) });
  await Bun.sleep(70);
  expect(lines).toEqual([]);
  log.read({ kinds: ["checkpoint"], text: "secretword", fromSeq: 0, limit: 9 });
  took(() => "task_event in all with a text", 4_200, 7);
  Bun.sleepSync(160);
  await Bun.sleep(40);
  stop();
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(/^\[ducter\] nothing was answered for 0\.\d s \(0\.\d s of it computing\)\. Reading the Log: 4\.2 s: 4\.2 s task_event in all with a text, 7 rows\. The longest was for .+/);
  expect(lines[0]).not.toContain("secretword");
  expect(holdLine(3_000, 2_900)).toContain("Not the Log");
});

test("what is forgotten while it is looked for isn't found", async () => {
  const own = tempDir();
  const l = openLog({ path: join(own.dir, "ducter.db"), persona: "default" });
  for (let i = 0; i < 20; i++) l.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: `权限 ${i}` } } as never);
  const looking = l.search("权限");
  const db = new Database(join(own.dir, "ducter.db"));
  db.exec("DELETE FROM events_bg; DELETE FROM events_fts;");
  db.close();
  l.forget({ again: [] } as never);
  expect((await looking).hits).toEqual([]);
  l.close();
  own.cleanup();
});

/** A reader whose answers come when the test says. */
const held = () => {
  const said: { sql: string; args: (string | number)[]; go: () => void }[] = [];
  const real = openReader(path);
  const r: LogReader = { close: () => real.close(), all: <T>(sql: string, args: (string | number)[]) => new Promise<T[]>((ok, no) => void said.push({ sql, args, go: () => void real.all<T>(sql, args).then(ok, no) })) };
  const next = async () => {
    for (let i = 0; i < 2_000 && !said.length; i++) await Bun.sleep(1);
    return said.shift()!;
  };
  return { r, said, next };
};

test("what the person waits for goes before a tool's search, between two of its statements", async () => {
  const h = held();
  const search = createSearch<{ seq: number }>({ reader: h.r, head: () => log.head() });
  const done: string[] = [];
  const tool = search("q7").then(() => done.push("tool"));
  const another = search("q8").then(() => done.push("another tool"));
  const running = await h.next();
  const find = search("权限", { first: true }).then(() => done.push("find"));
  const theirs = await h.next(); // while the tool's statement still runs
  expect(theirs.args.join()).toContain("权限");
  running.go(); // the tool's came back: its next one waits
  await Bun.sleep(20);
  expect(h.said).toHaveLength(0);
  theirs.go();
  while (!done.length) {
    const x = await h.next();
    expect(x.args.join()).not.toContain("q7");
    x.go();
    await Bun.sleep(5);
  }
  expect(done).toEqual(["find"]);
  while (done.length < 3) (await h.next()).go(), await Bun.sleep(2);
  await Promise.all([tool, another, find]);
  expect(done).toEqual(["find", "tool", "another tool"]);
  h.r.close();
});

test("who gave up waiting is told at once, though its statement still runs, and holds nobody back after it", async () => {
  const h = held();
  const search = createSearch<{ seq: number }>({ reader: h.r, head: () => log.head() });
  const gone = new AbortController();
  const first = search("权限", { first: true, signal: gone.signal }).then(() => "found", () => "ended");
  const running = await h.next();
  const tool = search("部署");
  gone.abort();
  expect(await first).toBe("ended");
  running.go();
  let over = false;
  void tool.then(() => (over = true));
  while (!over) {
    const x = h.said.shift();
    if (x) expect(x.args.join()).not.toContain("权限"), x.go();
    await Bun.sleep(1);
  }
  expect((await tool).rows.length).toBeGreaterThan(0);
  h.r.close();
});
