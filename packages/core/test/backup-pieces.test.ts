// D1212 (a draft, design/backup.md): backups as pieces, over a store in memory.
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { type BackupSource, keyFrom, kept, lockMaster, type LogRow, logRows, newMaster, openMaster, type PieceStore, pieceName, readBackup, readPiece, seal, sweep, writeBackup } from "../src/backup-pieces.ts";

const DAY = 86_400_000;
const key = keyFrom(newMaster());
function memory(clock = { at: 0 }) {
  const all = new Map<string, { bytes: Uint8Array; at: number }>();
  const puts: string[] = [];
  const store: PieceStore = {
    put: async (n, bytes) => void (puts.push(n), all.set(n, { bytes, at: clock.at })),
    get: async (n) => all.get(n)?.bytes,
    list: async (p) => [...all].filter(([n]) => n.startsWith(p)).map(([name, x]) => ({ name, at: x.at })),
    del: async (n) => void all.delete(n),
  };
  return { store, all, puts, clock };
}
const row = (seq: number, body = `{"text":"made up 中文 ${seq} ${"x".repeat(100)}\\n"}`): LogRow => [seq, "2026-12-28T00:00:00Z", "p", "channel", "user", "user_msg", body, seq === 3 ? 2 : null];
function home(events: number) {
  const rows = Array.from({ length: events }, (_, i) => row(i + 1));
  const files = new Map<string, { bytes: Buffer; mtime: number }>([["media/a.jpg", { bytes: Buffer.alloc(2500, 7), mtime: 1 }], ["empty.json", { bytes: Buffer.alloc(0), mtime: 1 }]]);
  const changed: number[] = [];
  const reads: string[] = [];
  const source: BackupSource = {
    log: { head: () => rows.length, hashAt: (s) => (rows[s - 1] ? createHash("sha256").update(rows[s - 1]!.join("\n")).digest("hex") : undefined), rows: (from, limit) => rows.slice(from - 1, from - 1 + limit), changed: () => changed },
    *files() {
      for (const [path, f] of files) yield { path, size: f.bytes.length, mtime: f.mtime, read: async (o: number, l: number) => (reads.push(path), f.bytes.subarray(o, o + l)) };
    },
  };
  return { rows, files, changed, reads, source };
}
const back = async (m: ReturnType<typeof memory>, name: string) => {
  const b = await readBackup(m.store, key, name);
  const rows: LogRow[] = [];
  for await (const r of logRows(m.store, key, b)) rows.push(...r);
  const files = new Map<string, Buffer>();
  for (const f of b.files) files.set(f.path, Buffer.concat(await Promise.all(f.pieces.map((p) => readPiece(m.store, key, p)))));
  return { rows, files };
};
const write = async (m: ReturnType<typeof memory>, h: ReturnType<typeof home>, o: Partial<Parameters<typeof writeBackup>[0]> = {}) => {
  const r = await writeBackup({ store: m.store, key, writer: "a", source: h.source, pieceBytes: 1000, ...o });
  if (!r.ok) throw new Error(r.error);
  return r;
};

test("what comes back is what went, and only what is new is sent again", async () => {
  const [m, h] = [memory(), home(40)];
  const first = await write(m, h);
  expect(await back(m, first.name)).toEqual({ rows: h.rows, files: new Map([...h.files].map(([p, f]) => [p, f.bytes])) });
  h.reads.length = 0;
  expect((await write(m, h)).pieces).toBe(0);
  expect(h.reads).toEqual([]);
  h.rows.push(row(41));
  const third = await write(m, h);
  expect(third.pieces).toBe(1);
  expect((await back(m, third.name)).rows).toEqual(h.rows);
  expect((await back(m, first.name)).rows).toHaveLength(40);
});

test("killed anywhere, the next one goes on from the pieces there", async () => {
  const h = home(40);
  const whole = memory();
  await write(whole, h);
  for (let after = 0; after < whole.puts.length; after++) {
    const m = memory();
    const put = m.store.put;
    m.store.put = async (n, b) => (m.puts.length >= after ? Promise.reject(new Error("killed")) : put(n, b));
    await expect(write(m, h)).rejects.toThrow("killed");
    expect(await m.store.list("m/")).toEqual([]);
    m.store.put = put;
    const r = await write(m, h);
    expect(new Set(m.puts).size).toBe(m.puts.length);
    expect((await back(m, r.name)).rows).toEqual(h.rows);
  }
});

test("a forgotten row costs its own piece and moves no other", async () => {
  const [m, h] = [memory(), home(40)];
  await write(m, h);
  h.rows[11] = row(12, "{}");
  h.changed.push(12);
  const r = await write(m, h);
  expect(r.pieces).toBe(1);
  expect((await back(m, r.name)).rows).toEqual(h.rows);
});

test("a store that changes, swaps, loses or shortens something is noticed", async () => {
  const [m, h] = [memory(), home(40)];
  const r = await write(m, h);
  const [one, two] = r.backup.log.parts.map((p) => p.piece) as [string, string];
  const was = m.all.get(one)!;
  const flipped = Uint8Array.from(was.bytes);
  flipped[40]! ^= 1;
  for (const bytes of [flipped, m.all.get(two)!.bytes, was.bytes.subarray(0, 20), was.bytes.subarray(0, -1)]) {
    m.all.set(one, { ...was, bytes });
    await expect(back(m, r.name)).rejects.toThrow();
  }
  m.all.delete(one);
  await expect(back(m, r.name)).rejects.toThrow("missing");
  // The next backup sends it again.
  expect((await write(m, h)).pieces).toBe(1);
  expect((await back(m, r.name)).rows).toEqual(h.rows);
});

test("names say nothing without the key, and bytes hold no words", async () => {
  const plain = Buffer.from("a file somebody knows");
  expect(pieceName(key, plain)).not.toBe(pieceName(keyFrom(newMaster()), plain));
  expect(seal(key, "p/x", plain).includes("somebody")).toBe(false);
});

test("a passphrase opens the key, and a new one can be made without the old", () => {
  const master = newMaster();
  const file = lockMaster(master, "ABCD-EFGH-JKMN-PQRS");
  expect(openMaster(file, "abcd efgh jkmn pqrs")).toEqual(master);
  expect(openMaster(file, "ABCD-EFGH-JKMN-PQRT")).toBeUndefined();
  expect(openMaster(Buffer.from("{}"), "ABCD-EFGH-JKMN-PQRS")).toBeUndefined();
  expect(openMaster(lockMaster(master, "WXYZ-2345-6789-ABCD"), "WXYZ-2345-6789-ABCD")).toEqual(master);
});

test("two Ducters never go on from each other's backup; one that moved does", async () => {
  const [m, h] = [memory(), home(20)];
  const first = await write(m, h);
  const [mine, other] = [home(22), home(22)];
  other.rows[21] = row(22, '{"text":"somebody else"}');
  await write(m, mine, { writer: "moved" });
  const before = m.all.size;
  expect(await writeBackup({ store: m.store, key, writer: "old", source: other.source, pieceBytes: 1000 })).toMatchObject({ ok: false, error: "another" });
  expect(m.all.size).toBe(before);
  // Started from the first backup on the person's word: it goes on from there, and the newer one stays.
  const again = await write(m, other, { writer: "again", after: first.name });
  expect((await back(m, again.name)).rows).toEqual(other.rows);
  other.rows.push(row(23));
  expect((await write(m, other, { writer: "again", after: first.name })).backup.n).toBe(4);
});

test("old backups go, and only the pieces nobody needs, never a fresh one", async () => {
  const [m, h] = [memory(), home(10)];
  for (let d = 0; d < 60; d++) {
    m.clock.at = d * DAY;
    h.rows.push(row(h.rows.length + 1));
    await write(m, h, { now: d * DAY });
  }
  await m.store.put("p/killed", new Uint8Array(40));
  const gone = await sweep({ store: m.store, key, now: 59 * DAY });
  const left = await m.store.list("m/");
  expect(gone.backups + left.length).toBe(60);
  expect(left.length).toBeLessThanOrEqual(17);
  expect(gone.pieces).toBeGreaterThan(20);
  expect(m.all.has("p/killed")).toBe(true);
  for (const b of left) await back(m, b.name);
  // One it can't read: it can't know what that one needs.
  m.all.set(left[0]!.name, { bytes: new Uint8Array(50), at: 0 });
  const before = m.all.size;
  await expect(sweep({ store: m.store, key, now: 99 * DAY })).rejects.toThrow();
  expect(m.all.size).toBe(before);
});

test("seven days, four weeks, six months", () => {
  const all = Array.from({ length: 400 }, (_, i) => ({ name: `${i}`, at: i * DAY }));
  const stay = kept(all);
  for (let i = 393; i < 400; i++) expect(stay.has(`${i}`)).toBe(true);
  expect(stay.size).toBeGreaterThanOrEqual(13);
  expect(stay.size).toBeLessThanOrEqual(17);
  expect(kept([{ name: "only", at: 5 }]).has("only")).toBe(true);
});
