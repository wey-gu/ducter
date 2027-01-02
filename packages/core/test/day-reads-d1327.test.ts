// D1327: while Ducter runs, no read of the Log on its one thread goes far: a cold disk gives a page in 0.23 ms on a small server, and nobody is
// answered meanwhile (one search once read for 92 s). Here every kind of event a home has comes again on a made-up Log, a twentieth of a home in use
// for two months, and what each read goes through is counted in pages of the disk, not in the rows it finds or in this computer's milliseconds.
//
// Yours is named? What goes further uses an index that answers by itself, a view that is kept (kept.ts), `log.search`, or `inPieces`.
import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import type { LogEvent } from "@ducter/protocol";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";
import { LINE_MARKS } from "../src/log-lines.ts";
import { watchReads, WORDS_TEXTS } from "../src/log.ts";
import { makeBigLog, rng } from "./fixtures/big-log.ts";
import { tempDir } from "./helpers.ts";

const t = tempDir();
afterAll(() => ((watchReads.fn = undefined), t.cleanup()));
/** A quarter of a second from a cold disk. This Log is a twentieth of a home's: what grows with it counts twenty times, one task's own once. */
const PAGES = 1_000;
/** What goes further, and why it may. Nothing is to be added here. */
const MORE: [RegExp, number][] = [
  [/\[(one stream's )?decision(_resolved)?( with a (text|key))?\]$/, 2_000], // every card Ducter ever asked with, some thousands in all: read at nearly every event, so they stay in memory
];
const MIN = 60_000;
const NOW = Date.parse("2026-12-09T10:00:00Z");
Error.stackTraceLimit = 40;
const caller = () => (new Error().stack ?? "").split("\n").slice(2).filter((l) => /packages\//.test(l) && !/core\/src\/(log|log-start|kept|log-pieces)\.ts|partner-view\.ts|day-reads/.test(l)).slice(0, 2).map((l) => l.trim().replace(/^at /, "").replace(/\(.*\/packages\//, "(").replace(/:\d+:\d+\)?$/, ")")).join(" < ");

test("every kind of event comes again: no read on the loop goes through more than a quarter of a second of a cold disk", async () => {
  const PATH = process.env.PATH;
  process.env.PATH = "/nowhere"; // the made-up pull requests are asked of nobody
  const path = join(t.dir, "ducter.db");
  makeBigLog({ path, scale: 0.05, live: 0.05, lists: 1, seed: 5, now: NOW - MIN });
  const clock = new FakeClock(NOW);
  const core = startCore({ dataDir: t.dir, port: 0, batchMs: 5, clock, keeps: { endAsk: async () => ({}) }, deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [], kind: async () => "server" } });
  core.setPartner({ onTrigger: () => {} });
  core.setRunner({ harness: { start: async () => ({}) as never, available: async () => [] }, openTask: async () => Promise.reject(new Error("not here")), send: async () => ({ delivered: "prompted" as const }), interrupt: async () => {}, drop: async () => {} } as never);
  (core as never as { started?(): void }).started?.();
  const db = new Database(path, { readonly: true });
  /** Pages: a row by its place is one; a kind from its own index lies together, all its columns with it. */
  const through = (q: NonNullable<Parameters<NonNullable<typeof watchReads.fn>>[0]>, got: LogEvent[]) => {
    const marks = q.has?.map((k) => JSON.stringify(k)) ?? (q.text ? [q.text] : []);
    const ofTasks = q.kinds?.length === 1 && q.kinds[0] === "task_event";
    if ((ofTasks && q.lines && marks.length && marks.every((m) => LINE_MARKS.includes(m))) || (ofTasks && q.stream && (WORDS_TEXTS as readonly string[]).includes(q.text ?? ""))) return got.length;
    const narrow = marks.length || q.origin;
    const stopped = q.fromSeq == null && got.length === (q.limit ?? 1000) ? got[0]?.seq : undefined;
    const from = q.lines ? "task_lines" : "events";
    const where = [q.stream && "stream = ?1", q.kinds?.length && from === "events" && `kind IN (${q.kinds.map((k) => `'${k}'`).join(",")})`, `seq >= ${stopped ?? q.fromSeq ?? 0}`].filter(Boolean);
    const { n, b } = db.query(`SELECT count(*) AS n, sum(length(CAST(body AS BLOB)) + 120) AS b FROM ${from} WHERE ${where.join(" AND ")}`).get(...(q.stream ? [q.stream] : [])) as { n: number; b: number };
    if (q.stream?.startsWith("task:")) return narrow ? n : got.length;
    const most = narrow ? Number.MAX_SAFE_INTEGER : (q.limit ?? 1000);
    const near = (q.stream === "channel" || (q.stream?.startsWith("routine:") && q.kinds?.join() === "routine_run")) && ((q.fromSeq == null && most >= 100) || (q.fromSeq === 0 && q.limit === Number.MAX_SAFE_INTEGER)); // log.ts: by the kind's index
    return (!q.stream || near) && !q.kinds?.includes("task_event") && q.kinds?.length ? Math.ceil(Math.min(b * 20, (b / n) * most) / 4096) : Math.min(most, (narrow ? n : got.length) * 20);
  };
  const by = new Map<string, { most: number; n: number; on: Set<string> }>();
  let on = "";
  let busy = false;
  watchReads.fn = (q, got, held, log) => {
    if (held || log !== path || busy) return;
    busy = true;
    const n = through(q!, got);
    busy = false;
    const k = `${caller()} [${q!.stream ? (q!.stream.startsWith("task:") ? "a task's " : "one stream's ") : ""}${q!.kinds?.slice(0, 4)}${q!.text ? " with a text" : q!.has ? " with a key" : ""}${q!.lines ? ", lines" : ""}]`;
    const s = by.get(k) ?? { most: 0, n: 0, on: new Set() };
    (s.most = Math.max(s.most, n)), s.n++, s.on.add(on);
    by.set(k, s);
  };
  const r = rng(99);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const some = new Map<string, LogEvent[]>();
  for (const e of (on = "gather", core.log.read({ limit: 40_000 }))) (some.get(e.kind) ?? (some.set(e.kind, []), some.get(e.kind)!)).push(e);
  by.clear();
  on = "first picture";
  core.tasks.onHand();
  for (const kind of some.keys()) {
    on = kind;
    const e = structuredClone(pick(some.get(kind)!.slice(-60)));
    core.log.append({ stream: e.stream, origin: e.origin, kind: e.kind, body: e.body as never });
    core.tasks.onHand();
    await clock.advance(MIN);
    await Bun.sleep(1);
  }
  watchReads.fn = undefined;
  const far = [...by].filter(([, s]) => s.most > PAGES).sort((a, b) => b[1].most - a[1].most);
  if (process.env.DAY_READS) for (const [k, s] of far) console.log(s.most, `${s.n}x`, k, [...s.on].slice(0, 4).join(","));
  expect(far.filter(([k, s]) => s.most > (MORE.find(([x]) => x.test(k))?.[1] ?? 0)).map(([k, s]) => `${k} went through ${s.most} pages, on ${[...s.on][0]}`)).toEqual([]);
  db.close();
  await core.stop();
  process.env.PATH = PATH;
}, 120_000);
