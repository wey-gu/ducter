// D1329: what a start reads is kept packed in the Log's own database. It is only ever a copy: with it, without it, with one that is
// damaged, of another version, of before something was forgotten, or half made when Ducter was killed, a start knows exactly what the Log says.
// PACKS_MANY=500 tries so many random histories; PACKS_KILLS=100 kills it so often. (Over a second: real kills need real processes.)
import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LogEvent } from "@ducter/protocol";
import { openLog, readAhead, type SqliteLog, watchReads } from "../src/log.ts";
import { rng } from "./fixtures/big-log.ts";
import { tempDir } from "./helpers.ts";

const t = tempDir();
afterAll(() => t.cleanup());
let homes = 0;
const home = () => {
  const dir = join(t.dir, `h${++homes}`);
  mkdirSync(dir);
  return dir;
};
const ALL = { fromSeq: 0, limit: Number.MAX_SAFE_INTEGER };
const ASKS = [
  { ...ALL, kinds: ["task_state"] },
  { ...ALL, kinds: ["living_msg"], last: true },
  { ...ALL, kinds: ["task_event"], lines: true },
  { ...ALL, kinds: ["task_event"], lines: true, has: ["stands"] },
  { ...ALL, kinds: ["task_event"], lines: true, text: '"role":"user"', stream: "task:t3" },
  { ...ALL, kinds: ["task_state", "report"], stream: "channel" },
  { kinds: ["report"], limit: 500 },
  { kinds: ["report"], stream: "task:t1", limit: 3 },
  { kinds: ["task_state"], beforeSeq: 90, limit: 1000 },
  { kinds: ["task_state"], beforeSeq: 90, limit: 1000 }, // asked twice: then held
] as unknown as Parameters<SqliteLog["read"]>[0][];
const WORDS = ["权限 部署", "the build passes", "line\nbreak \u2028 \"quoted\" \\ 😀 é \ud800", "", "x".repeat(300)];
const say = (log: SqliteLog, i: number, r: () => number = () => (i * 0.37) % 1) => {
  const taskId = `t${Math.floor(r() * 7)}`;
  const text = `${WORDS[i % WORDS.length]} ${i}`;
  const persona = r() < 0.2 ? "mira" : "default";
  const put = (kind: string, body: object, stream = `task:${taskId}`, more = {}) => log.append({ stream, origin: i % 2 ? "task" : "system", persona, kind, body, ...more } as never).seq;
  const x = r();
  if (x < 0.3) put("task_state", { taskId, attention: "working", note: text });
  else if (x < 0.6) put("task_event", { taskId, role: i % 3 ? "user" : "tool", text, ...(i % 5 ? {} : { role: "system", raw: { stands: text } }) });
  else if (x < 0.75) put("report", { taskId, state: "done", summary: text }, r() < 0.3 ? "channel" : undefined);
  else {
    const last = log.read({ stream: "channel", kinds: ["living_msg"], limit: 1 }).at(-1)?.seq;
    put("living_msg", { items: [text] }, "channel", last && r() < 0.8 ? { supersedes: last } : {});
  }
};
const live = (log: SqliteLog, n: number, from = 0, r?: () => number) => {
  for (let i = from; i < from + n; i++) say(log, i, r);
};
const db = <T>(dir: string, f: (d: Database) => T): T => {
  using d = new Database(join(dir, "ducter.db"));
  d.exec("PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON"); // as every connection of Ducter's that changes the past: Linux's SQLite doesn't by itself
  return f(d);
};
const one = (dir: string, sql: string) => db(dir, (d) => Object.values((d.query(sql).get() as object | null) ?? {})[0]) as number;
const packed = (dir: string) => db(dir, (d) => (d.query("SELECT DISTINCT shape FROM events_packs ORDER BY shape").all() as { shape: string }[]).map((r) => r.shape));
/** One start: what each ask gives, and how many of the Log's own rows were gone through for it. */
const start = async (dir: string, then: (log: SqliteLog) => unknown = (log) => log.pack()) => {
  const log = openLog({ path: join(dir, "ducter.db"), persona: "default", starting: true });
  let rows = 0;
  watchReads.fn = (q, got, held) => void (held || q!.last || (rows += got.length));
  const got = ASKS.map((q) => log.read(q).map((e: LogEvent) => ({ ...e })));
  watchReads.fn = undefined;
  log.started();
  for (let i = 0; i < 500 && one(dir, "SELECT left FROM task_lines_fill"); i++) await Bun.sleep(2);
  await then(log);
  log.close();
  return { got, rows };
};
/** The Log's own answers, with nothing kept. */
const plain = (dir: string) => {
  const log = openLog({ path: join(dir, "ducter.db"), persona: "default" });
  const got = ASKS.map((q) => log.read(q).map((e: LogEvent) => ({ ...e })));
  log.close();
  return got;
};
const nothing = () => {};
const made = async (n = 200) => {
  const dir = home();
  const log = openLog({ path: join(dir, "ducter.db"), persona: "default", starting: true });
  live(log, n);
  log.close();
  await start(dir); // asked for the first time: read from the Log, and packed
  await start(dir); // the tasks' lines are whole now: packed too
  return dir;
};

test("a start reads what is packed and only the newest from the Log, and knows what the Log says", async () => {
  const dir = await made();
  expect(packed(dir)).toEqual(["report", "task_event~lines", "task_state"]);
  const first = await start(dir);
  expect(first.got).toEqual(plain(dir));
  expect(first.rows).toBe(0);
  for (let i = 1; i < 25; i++) {
    await start(dir, async (log) => (live(log, 12, 200 + 12 * i), i % 5 === 0 || (await log.pack())));
    const again = await start(dir, nothing);
    expect(again.got).toEqual(plain(dir));
    expect(again.rows).toBe(0);
  }
  expect(one(dir, "SELECT MAX(n) FROM (SELECT COUNT(*) AS n FROM events_packs GROUP BY shape)")).toBeLessThan(20); // small ones become one again
  expect(readAhead(join(dir, "ducter.db"))).toMatchObject({ all: true });
});

test("one that is damaged, has a gap, or is another version's: the Log is read, and the next start has it again", async () => {
  const dir = await made();
  await start(dir, async (log) => (live(log, 60, 300), await log.pack()));
  const broken: Record<string, string> = {
    "a byte is another": "UPDATE events_packs SET bytes = CAST(substr(bytes, 1, 40) || x'00' || substr(bytes, 42) AS BLOB)",
    "cut": "UPDATE events_packs SET bytes = substr(bytes, 1, 50)",
    "its first piece is gone": "DELETE FROM events_packs WHERE from_ = 0",
    "a piece is there twice": "INSERT INTO events_packs SELECT shape, upto + 1, from_, form, rows, sum, size, bytes FROM events_packs",
    "another version's": "UPDATE events_packs SET form = 'a later one'",
    "one shape's words under another's name": "UPDATE events_packs SET shape = CASE shape WHEN 'report' THEN 'task_state' WHEN 'task_state' THEN 'report' ELSE shape END, form = 'x'",
  };
  for (const [how, sql] of Object.entries(broken)) {
    db(dir, (d) => d.exec(sql));
    expect([how, (await start(dir)).got]).toEqual([how, plain(dir)]);
    const next = await start(dir, nothing);
    expect([how, next.rows, next.got]).toEqual([how, 0, plain(dir)]);
  }
});

test("the past changed, by whoever: nothing of before is used, in that very moment", async () => {
  const dir = await made();
  const change: Record<string, string> = {
    "an event's words": `UPDATE events SET body = '{"taskId":"t1","attention":"gone"}' WHERE seq = (SELECT MIN(seq) FROM events WHERE kind = 'task_state')`,
    "one deleted": "DELETE FROM events WHERE seq = (SELECT MIN(seq) FROM events WHERE kind = 'report')",
    "one put back among them": `INSERT INTO events (seq, ts, persona, stream, origin, kind, body) SELECT MIN(a.seq) + 1, 't', 'default', 'channel', 'system', 'report', '{"taskId":"t1","state":"done"}' FROM events a WHERE NOT EXISTS (SELECT 1 FROM events b WHERE b.seq = a.seq + 1)`,
    "one put in another's place": `INSERT OR REPLACE INTO events (seq, ts, persona, stream, origin, kind, body) SELECT MIN(seq), 't', 'default', 'channel', 'system', 'task_state', '{"taskId":"t2"}' FROM events WHERE kind = 'task_state'`,
  };
  for (const [how, sql] of Object.entries(change)) {
    db(dir, (d) => d.exec(sql));
    expect([how, packed(dir)]).toEqual([how, []]);
    expect([how, (await start(dir)).got]).toEqual([how, plain(dir)]);
    expect([how, (await start(dir, nothing)).rows]).toEqual([how, 0]);
  }
  // Undone: then nothing was changed, and the packs are there.
  db(dir, (d) => d.exec("BEGIN; UPDATE events SET body = 'x'; ROLLBACK"));
  expect((await start(dir, nothing)).rows).toBe(0);
  // Its triggers away for a while, by hand, and put back as they were: the count of such changes tells.
  db(dir, (d) => {
    const sql = (d.query("SELECT sql FROM sqlite_master WHERE name = 'events_packs_change'").get() as { sql: string }).sql;
    d.exec("DROP TRIGGER events_packs_change");
    d.exec(change["an event's words"]!.replace("gone", "changed unseen"));
    d.exec(sql);
  });
  expect(packed(dir)).not.toEqual([]);
  const after = await start(dir);
  expect(after.got).toEqual(plain(dir));
  expect(JSON.stringify(after.got[0])).toContain("changed unseen");
});

test("what is forgotten is in no pack, nor in the file, and one being made then doesn't bring it back", async () => {
  const dir = await made();
  const bytes = db(dir, (d) => (d.query("SELECT bytes FROM events_packs").all() as { bytes: Uint8Array }[]).map((r) => Buffer.from(r.bytes).subarray(-48)));
  const inFile = () => ["ducter.db", "ducter.db-wal"].some((f) => existsSync(join(dir, f)) && ((b) => bytes.some((x) => b.includes(x)))(readFileSync(join(dir, f))));
  expect(inFile()).toBe(true);
  await start(dir, async (log) => {
    live(log, 200, 300);
    const writing = log.pack();
    db(dir, (d) => d.exec(`UPDATE events SET body = replace(body, 'the build passes', 'gone') WHERE kind = 'report'`));
    log.forget({ again: [] } as never); // what the home's own forgetting does to its files after it
    await writing;
    for (let i = 0; i < 1_000 && inFile(); i++) await Bun.sleep(5);
    expect(inFile()).toBe(false);
  });
  const after = await start(dir);
  expect(after.got).toEqual(plain(dir));
  expect(JSON.stringify(after.got[6])).not.toContain("the build passes");
});

test("somebody read while the home closed after a forgetting: the next start empties what was left", async () => {
  const dir = await made();
  const bytes = db(dir, (d) => Buffer.from((d.query("SELECT bytes FROM events_packs LIMIT 1").get() as { bytes: Uint8Array }).bytes).subarray(-48));
  const wal = () => (existsSync(join(dir, "ducter.db-wal")) ? readFileSync(join(dir, "ducter.db-wal")) : Buffer.alloc(0));
  const log = openLog({ path: join(dir, "ducter.db"), persona: "default", starting: true });
  log.started();
  db(dir, (d) => d.exec("CREATE TABLE again AS SELECT bytes FROM events_packs")); // in the write-ahead file, as a pack just made is
  expect(wal().includes(bytes)).toBe(true);
  const reading = new Database(join(dir, "ducter.db"), { readonly: true });
  reading.exec("BEGIN");
  reading.query("SELECT COUNT(*) FROM events").get();
  db(dir, (d) => d.exec("DROP TABLE again"));
  log.forget({ again: [] } as never);
  log.close();
  expect(wal().length).toBeGreaterThan(0);
  reading.exec("COMMIT");
  reading.close(); // it can't empty it: it only reads
  await start(dir, async () => {
    for (let i = 0; i < 1_000 && (readFileSync(join(dir, "ducter.db")).includes(bytes) || wal().includes(bytes)); i++) await Bun.sleep(5);
    expect([readFileSync(join(dir, "ducter.db")).includes(bytes), wal().includes(bytes)]).toEqual([false, false]);
  });
}, 20_000);

test("a Log brought back from before, or copied elsewhere, has the packs of its own moment", async () => {
  const dir = await made(60);
  db(dir, (d) => d.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
  const other = home();
  copyFileSync(join(dir, "ducter.db"), join(other, "ducter.db"));
  await start(dir, async (log) => (live(log, 50, 400), await log.pack()));
  await start(other, async (log) => (live(log, 30, 700), await log.pack()));
  for (const d of [dir, other]) expect(await start(d, nothing)).toEqual({ got: plain(d), rows: 0 });
});

test("killed at any moment while packs are made: the next start knows what the Log says", async () => {
  const dir = await made(400);
  const script = join(dir, "pack.ts");
  await Bun.write(script, `
    import { Database } from "bun:sqlite";
    import { openLog } from ${JSON.stringify(join(import.meta.dir, "../src/log.ts"))};
    const log = openLog({ path: ${JSON.stringify(join(dir, "ducter.db"))}, persona: "default", starting: true });
    for (const kinds of [["task_state"], ["report"]]) log.read({ kinds, fromSeq: 0, limit: Number.MAX_SAFE_INTEGER } as never);
    log.read({ kinds: ["task_event"], lines: true, fromSeq: 0, limit: Number.MAX_SAFE_INTEGER } as never);
    log.started();
    console.log("up");
    const put = new Database(${JSON.stringify(join(dir, "ducter.db"))});
    for (let i = 0; ; i++) {
      log.append({ stream: "task:t1", origin: "task", kind: i % 2 ? "report" : "task_state", body: { taskId: "t1", summary: "after " + i, attention: "working" } } as never);
      if (i % 3 === 0) put.exec("UPDATE events_packs SET form = 'x'"); // all of it again
      await log.pack();
    }`);
  const r = rng(5);
  for (let i = 0; i < Number(process.env.PACKS_KILLS ?? 4); i++) {
    const p = Bun.spawn([process.execPath, script], { stdout: "pipe", stderr: "ignore" });
    await p.stdout.getReader().read();
    await Bun.sleep(r() * 60);
    p.kill(9);
    await p.exited;
    const truth = plain(dir);
    expect((await start(dir, nothing)).got).toEqual(truth);
  }
}, 120_000);

test("random histories: a start with packs and one without know the same", async () => {
  const many = Number(process.env.PACKS_MANY ?? 12);
  let fromPacks = 0;
  for (let k = 0; k < many; k++) {
    const r = rng(1000 + k);
    const dir = home();
    for (let life = 0; life < 4; life++) {
      const got = await start(dir, async (log) => {
        for (let step = 0; step < 4; step++) {
          live(log, Math.floor(r() * 40), Math.floor(r() * 1e6), r);
          const x = r();
          if (x < 0.5) await log.pack();
          else if (x < 0.6) void log.pack(); // closed in the middle of it
          else if (x < 0.7) db(dir, (d) => d.exec(`UPDATE events SET body = '{"taskId":"t1","text":"gone"}' WHERE seq = ${1 + Math.floor(r() * log.head())}`));
          else if (x < 0.75 && log.head() > 1) db(dir, (d) => d.exec(`DELETE FROM events WHERE seq = ${1 + Math.floor(r() * Math.max(1, log.head() - 1))}`));
        }
      });
      void got;
      const truth = plain(dir);
      const again = await start(dir, nothing);
      expect([k, life, again.got]).toEqual([k, life, truth]);
      if (!again.rows && truth[0]!.length) fromPacks++;
    }
  }
  expect(fromPacks).toBeGreaterThan(many / 2); // and it was the packs that were asked
}, 600_000);
