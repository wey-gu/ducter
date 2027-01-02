// D1327: the living messages as each stood last are found without reading what they said before, and are always what the events say:
// while it isn't known of all yet, when an older Ducter wrote, when an event went or changed.
import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { openLog, type SqliteLog } from "../src/log.ts";
import { tempDir } from "./helpers.ts";

const t = tempDir();
afterAll(() => t.cleanup());
const LAST = { fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: ["living_msg"], last: true } as Parameters<SqliteLog["read"]>[0];
let n = 0;
const fresh = () => join(t.dir, `over-${++n}.db`);
const open = (path: string, starting = true) => openLog({ path, persona: "default", starting });
/** What the events themselves say. */
const truth = (path: string) => {
  using db = new Database(path, { readonly: true });
  return (db.query("SELECT seq FROM events WHERE kind = 'living_msg' AND seq NOT IN (SELECT supersedes FROM events WHERE kind = 'living_msg' AND supersedes IS NOT NULL) ORDER BY seq").all() as { seq: number }[]).map((r) => r.seq);
};
const seqs = (log: SqliteLog) => log.read(LAST).map((e) => e.seq);
const state = (path: string) => {
  using db = new Database(path, { readonly: true });
  const has = db.query("SELECT 1 FROM sqlite_master WHERE name = 'events_over_fill'").get();
  const at = has && (db.query("SELECT seen, upto FROM events_over_fill").get() as { seen: number; upto: number } | null);
  return !!at && at.seen >= at.upto;
};
const live = (log: SqliteLog, many: number) => {
  const now = new Map<string, number>();
  for (let i = 0; i < many; i++) {
    const stream = i % 3 ? "channel" : "channel:mira";
    const supersedes = i % 7 ? now.get(stream) : undefined;
    now.set(stream, log.append({ stream, origin: "system", kind: "living_msg", body: { items: [{ n: i }] }, ...(supersedes ? { supersedes } : {}) } as never).seq);
    log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: `w${i}` } } as never);
  }
};
const filled = async (path: string) => {
  const log = open(path);
  log.started();
  for (let i = 0; i < 400 && !state(path); i++) await Bun.sleep(5);
  expect(state(path)).toBe(true);
  return log;
};

test("the same before it is known, after, and as more is written", async () => {
  const path = fresh();
  const first = open(path);
  live(first, 300);
  expect(seqs(first)).toEqual(truth(path));
  first.close();
  const log = await filled(path);
  expect(seqs(log)).toEqual(truth(path));
  live(log, 40);
  expect(seqs(log)).toEqual(truth(path));
  expect(truth(path).length).toBeGreaterThan(40);
  log.close();
});

test("it goes by the numbers: what a message said before is not read", async () => {
  const path = fresh();
  const a = open(path);
  live(a, 120);
  a.close();
  (await filled(path)).close();
  // The words of those that are over are made unreadable, which a trigger of an UPDATE OF body doesn't mind: nobody looks at them.
  const db = new Database(path);
  const stand = truth(path);
  db.exec(`UPDATE events SET body = 'x' WHERE kind = 'living_msg' AND seq NOT IN (${stand.join(",")})`);
  const plan = (db.query("EXPLAIN QUERY PLAN SELECT * FROM events WHERE seq IN (SELECT seq FROM events INDEXED BY events_kind WHERE kind = 'living_msg' EXCEPT SELECT seq FROM events_over) ORDER BY seq").all() as { detail: string }[]).map((r) => r.detail).join("|");
  expect(plan).toContain("COVERING INDEX events_kind (kind=?)");
  expect(plan).toContain("SEARCH events USING INTEGER PRIMARY KEY");
  db.close();
  const log = open(path);
  expect(seqs(log)).toEqual(stand);
  log.close();
});

test("another program's writes, one deleted, one changed: always what the events say", async () => {
  const path = fresh();
  const a = open(path);
  live(a, 100);
  a.close();
  (await filled(path)).close();
  const db = new Database(path);
  const put = (sql: string) => {
    db.exec(sql);
    const log = open(path);
    expect([sql, ...seqs(log)]).toEqual([sql, ...truth(path)]);
    log.close();
  };
  const stand = truth(path);
  put(`INSERT INTO events (seq, ts, persona, stream, origin, kind, body, supersedes) SELECT MAX(seq) + 1, 't', 'default', 'channel', 'system', 'living_msg', '{"items":[]}', ${stand.at(-1)} FROM events`);
  put(`DELETE FROM events WHERE seq = (SELECT MAX(seq) FROM events)`);
  expect(state(path)).toBe(false); // not known any more, and filled again
  (await filled(path)).close();
  put(`UPDATE events SET supersedes = NULL WHERE seq = (SELECT MAX(seq) FROM events WHERE kind = 'living_msg' AND supersedes IS NOT NULL)`);
  expect(state(path)).toBe(false);
  (await filled(path)).close();
  // Its trigger away for a while (a repair by hand), then back as it was: the newest tell.
  const sql = (db.query("SELECT sql FROM sqlite_master WHERE name = 'events_over_add'").get() as { sql: string }).sql;
  db.exec("DROP TRIGGER events_over_add");
  put(`INSERT INTO events (seq, ts, persona, stream, origin, kind, body, supersedes) SELECT MAX(seq) + 1, 't', 'default', 'channel', 'system', 'living_msg', '{"items":[]}', ${truth(path).at(-1)} FROM events`);
  db.exec(sql);
  put("SELECT 1");
  db.close();
});
