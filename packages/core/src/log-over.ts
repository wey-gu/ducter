// D1327: which messages of a kind were written anew since. The living message is written again at every change, and a start wants each
// as it stood last: 970 of 43,000. Which those are was only known by reading them all, words and all, a fifth of what a start read.
// `events_over` holds just the numbers of those that are over.
//
// As with the tasks' own lines (log-lines.ts) a trigger in the database keeps it, so it is right whoever writes the Log, and it is filled in
// small steps while Ducter works: until it is whole, reads go through the events and give the same answer. Anything but a new event (one
// deleted, or made to replace another) makes it not whole, and it is filled again.
import type { Database } from "bun:sqlite";

/** The kinds it knows. */
const KINDS = ["living_msg"] as const;
const OF = KINDS.map((k) => `'${k}'`).join(", ");
const SCHEMA: Record<string, string> = {
  events_over: "CREATE TABLE events_over (seq INTEGER PRIMARY KEY)",
  // Events after `seen`, up to `upto`, are still to be looked at; what came later the trigger saw. No row: all of it.
  events_over_fill: "CREATE TABLE events_over_fill (one INTEGER PRIMARY KEY CHECK (one = 1), seen INTEGER NOT NULL, upto INTEGER NOT NULL)",
  events_over_add: `CREATE TRIGGER events_over_add AFTER INSERT ON events WHEN NEW.supersedes IS NOT NULL AND NEW.kind IN (${OF}) BEGIN INSERT OR IGNORE INTO events_over (seq) VALUES (NEW.supersedes); END`,
  events_over_change: `CREATE TRIGGER events_over_change AFTER UPDATE OF seq, kind, supersedes ON events WHEN OLD.supersedes IS NOT NULL OR NEW.supersedes IS NOT NULL BEGIN DELETE FROM events_over_fill; END`,
  events_over_drop: `CREATE TRIGGER events_over_drop AFTER DELETE ON events WHEN OLD.supersedes IS NOT NULL BEGIN DELETE FROM events_over_fill; END`,
};
/** So many of a kind at a time: each is a read of the disk or two. */
const BIT = 50;
/** So many of the newest are looked up at a start: that it was kept while no Ducter of ours was there. */
const GLANCE = 20;

export interface Over {
  /** Those of a kind that stand, by seq, if it is known of all of them: both in one view of the database. */
  standing<R>(kind: string, read: (from: string) => R): R | undefined;
  /** One step of filling it. True: there is more to do. */
  fill(ms?: number): boolean;
}

/** `facts`: reads a kind's events by the index that answers alone. `through`: a change of the schema. Only `home` makes and fills it. */
export function openOver(o: { db: Database; home: boolean; facts: string; through(change: () => void): void }): Over {
  const { db } = o;
  const ours = (): boolean => {
    const now = new Map((db.query("SELECT name, sql FROM sqlite_master WHERE name GLOB 'events_over*'").all() as { name: string; sql: string }[]).map((r) => [r.name, r.sql]));
    return Object.entries(SCHEMA).every(([name, sql]) => now.get(name) === sql);
  };
  const newest = (kind: string) => db.query(`SELECT supersedes AS seq FROM events WHERE seq IN (SELECT seq FROM events INDEXED BY events_kind WHERE kind = ? ORDER BY seq DESC LIMIT ${GLANCE}) AND supersedes IS NOT NULL AND supersedes NOT IN (SELECT seq FROM events_over)`).all(kind);
  let there = false;
  try {
    there = ours();
    if (there && o.home && whole() && KINDS.some((k) => newest(k).length)) db.exec("DELETE FROM events_over_fill");
  } catch (err) {
    console.warn(`[log] what was written anew is read the long way: ${(err as Error).message}`);
    there = false;
  }
  function whole(): boolean {
    const at = db.query("SELECT seen, upto FROM events_over_fill").get() as { seen: number; upto: number } | null;
    return !!at && at.seen >= at.upto;
  }
  const step = db.transaction((ms: number): boolean => {
    let at = db.query("SELECT seen, upto FROM events_over_fill").get() as { seen: number; upto: number } | null;
    if (!at) {
      db.exec("DELETE FROM events_over; INSERT INTO events_over_fill (one, seen, upto) SELECT 1, 0, COALESCE(MAX(seq), 0) FROM events");
      at = db.query("SELECT seen, upto FROM events_over_fill").get() as { seen: number; upto: number };
    }
    if (at.seen >= at.upto) return false;
    const end = performance.now() + ms;
    const next = db.query(`SELECT max(seq) AS to_, count(*) AS n FROM (SELECT seq FROM events INDEXED BY events_kind WHERE kind IN (${OF}) AND seq > ? AND seq <= ? ORDER BY seq LIMIT ${BIT})`);
    const put = db.query(`INSERT OR IGNORE INTO events_over (seq) SELECT supersedes FROM ${o.facts} AND kind IN (${OF}) AND seq > ? AND seq <= ? AND supersedes IS NOT NULL`);
    let seen = at.seen;
    do {
      const n = next.get(seen, at.upto) as { to_: number | null; n: number };
      const to = n.n === BIT ? n.to_! : at.upto;
      put.run(seen, to);
      seen = to;
    } while (seen < at.upto && performance.now() < end);
    db.query("UPDATE events_over_fill SET seen = ?").run(seen);
    return seen < at.upto;
  });
  return {
    standing: (kind, read) =>
      there && (KINDS as readonly string[]).includes(kind)
        ? db.transaction(() => (whole() ? read(`events WHERE seq IN (SELECT seq FROM events INDEXED BY events_kind WHERE kind = '${kind}' EXCEPT SELECT seq FROM events_over)`) : undefined))()
        : undefined,
    fill(ms = 25) {
      if (!o.home) return false;
      if (!there) {
        // Triggers first: one left without its table would refuse every write to the Log.
        o.through(() => {
          for (const { type, name } of db.query("SELECT type, name FROM sqlite_master WHERE name GLOB 'events_over*' AND sql IS NOT NULL ORDER BY type = 'trigger' DESC").all() as { type: string; name: string }[]) db.exec(`DROP ${type} ${name}`);
          for (const sql of Object.values(SCHEMA)) db.exec(sql);
        });
        there = true;
      }
      return step.immediate(ms);
    },
  };
}
