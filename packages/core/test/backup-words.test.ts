// D1322: a folder's three words are for people, and two keys can have the same. Each still has a folder of its own.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { PlacePick } from "@ducter/protocol/src/backup.ts";
import { lookBack } from "../src/backup-back.ts";
import { confirmLock, dropNext, flawsOf, newLock, readConfig, readMaster, readStatus, runBackup, setUpBackup } from "../src/backup-home.ts";
import { idOf, wordsOf } from "../src/backup-keys.ts";
import { openLog } from "../src/log.ts";
import { fakeS3, type FakeS3 } from "./fake-s3.ts";
import { sameWords } from "./same-words.ts";

const DAY = 86_400_000;
const T = Date.now() - 30 * DAY;
const fast = { share: 1, pieceBytes: 2000, places: { home: "/nonexistent", mounts: "" }, store: { timeoutMs: 2000, tries: 2, waitMs: 5 } };
let dir: string;
let bucket: FakeS3 | undefined;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "ducter-words-"))));
afterEach(() => (bucket?.stop(), (bucket = undefined), rmSync(dir, { recursive: true, force: true })));
const disk = (name = "disk"): PlacePick => (mkdirSync(join(dir, name), { recursive: true }), { folder: join(dir, name) });
const inBucket = (): PlacePick => ((bucket ??= fakeS3({ page: 9 })), { bucket: { address: bucket.url, bucket: "bk", id: "made-up-id", secret: "made-up-secret", region: "auto" } });

const words = (key: Buffer) => wordsOf(idOf(key));
/** A Ducter whose keys are these, in turn. */
function ducter(name: string, ...keys: Buffer[]) {
  const data = join(dir, name);
  mkdirSync(data);
  const say = () => {
    const log = openLog({ path: join(data, "ducter.db"), persona: "p" });
    log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: `${name} says something` } } as never);
    log.close();
  };
  say();
  return {
    data,
    at: () => basename(readConfig(data)!.on!.place.at),
    setUp: (pick: PlacePick, o = {}) => setUpBackup(data, pick, { ...fast, now: () => T, newKey: () => keys.shift()!, ...o }),
    async night(n: number) {
      say();
      expect(await runBackup(data, { ...fast, now: () => T + n * DAY })).toMatchObject({ ok: true });
      return flawsOf(readStatus(data), T + n * DAY);
    },
  };
}
const offered = async (pick: PlacePick, passphrase: string) => {
  const l = await lookBack(join(dir, "empty"), pick, passphrase, fast);
  return l.ok ? { n: l.backups.length, ...(l.unread ? { unread: l.unread } : {}), more: l.more?.length ?? 0 } : l;
};

test("two keys of the same three words, as they can be by chance", () => {
  const [a, b] = sameWords(0);
  expect(words(a)).toBe(words(b));
  expect(idOf(a)).not.toBe(idOf(b));
});

for (const [where, pick] of [["on a disk", disk], ["in a bucket", inBucket]] as const) {
  test(`two Ducters whose keys have the same three words have two folders ${where}`, async () => {
    const [[a, b], [c]] = [sameWords(0), sameWords(1)];
    const [one, two] = [ducter("one", a), ducter("two", b, c)];
    const first = await one.setUp(pick());
    await one.night(1);
    const second = await two.setUp(pick());
    expect([one.at(), two.at()].map((x) => x.replace(/^Ducter Backup |^ducter-backup-/, ""))).toEqual([words(a), words(c)]);
    // Neither sees anything of the other's as its own that doesn't open.
    for (const n of [2, 3, 4]) for (const x of [one, two]) expect(await x.night(n)).toBeUndefined();
    if (!first.ok || !second.ok) throw new Error("not set up");
    expect(await offered(pick(), first.passphrase!)).toEqual({ n: 4, more: 0 });
    expect(await offered(pick(), second.passphrase!)).toEqual({ n: 3, more: 0 });
  });

  test(`a new passphrase with a folder of its own never goes into the one before ${where}`, async () => {
    const [[a, b], [c]] = [sameWords(0), sameWords(1)];
    const it = ducter("one", a, b, c);
    const first = await it.setUp(pick());
    confirmLock(it.data);
    await it.night(1);
    const was = it.at();
    const next = await it.setUp(pick(), { fresh: true });
    expect(next).toMatchObject({ ok: true, next: true });
    confirmLock(it.data);
    await it.night(2);
    expect([it.at() === was, it.at().endsWith(words(c))]).toEqual([false, true]);
    if (!first.ok || !next.ok) throw new Error("not set up");
    expect([await offered(pick(), first.passphrase!), await offered(pick(), next.passphrase!)]).toEqual([{ n: 1, more: 0 }, { n: 1, more: 0 }]);
  });

  test(`going on in another place, where the folder of its words is another's, it begins anew beside it ${where}`, async () => {
    const [[a, b], [c]] = [sameWords(0), sameWords(1)];
    const [one, two] = [ducter("one", a), ducter("two", b, c)];
    await one.setUp(pick());
    await one.night(1);
    await two.setUp(disk("second"));
    confirmLock(two.data);
    await two.night(1);
    // Another folder there is another key, so its passphrase is shown and waits to be written down, as ever.
    expect(await two.setUp(pick())).toMatchObject({ ok: true, next: true });
    expect(words(readMaster(two.data)!)).toBe(words(b));
    confirmLock(two.data);
    expect(two.at().endsWith(words(c))).toBe(true);
    for (const x of [one, two]) expect(await x.night(2)).toBeUndefined();
    // Chosen once more it is known, and nothing begins anew.
    const r = await two.setUp(pick());
    expect([r.ok && !r.next && !r.passphrase, two.at().endsWith(words(c))]).toEqual([true, true]);
  });
}

test("its own folder stays its own with key files of another in it, while this home knows it or one of its own is left", async () => {
  const [a, b] = sameWords(0);
  const [one, two] = [ducter("one", a), ducter("two", b)];
  await one.setUp(disk());
  confirmLock(one.data);
  await one.night(1);
  await two.setUp(disk("second"));
  const [root, other] = [one, two].map((x) => readConfig(x.data)!.on!.place.at) as [string, string];
  for (const n of readdirSync(other).filter((x) => x.startsWith("key-"))) await Bun.write(join(root, n), Bun.file(join(other, n)));
  for (const n of readdirSync(root).filter((x) => x.startsWith(`key-${idOf(a).slice(0, 8)}`))) rmSync(join(root, n));
  expect(await one.setUp(disk())).toMatchObject({ ok: true, place: { at: root } });
  await one.night(2);
  expect(await newLock(one.data, fast)).toMatchObject({ ok: true });
  dropNext(one.data);
  expect(readdirSync(join(dir, "disk"))).toEqual([basename(root)]);
});

for (const key of ["here", "gone"])
  test(`with its folder deleted and its key ${key}, a new key takes other words still: the old folder may come back out of the trash`, async () => {
    const [[a, b], [c]] = [sameWords(0), sameWords(1)];
    const it = ducter("one", a, b, c);
    await it.setUp(disk());
    confirmLock(it.data);
    await it.night(1);
    rmSync(readConfig(it.data)!.on!.place.at, { recursive: true });
    if (key === "gone") rmSync(join(it.data, "backup.key"));
    expect(await it.setUp(disk(), { fresh: true })).toMatchObject({ ok: true, next: true, place: { at: expect.stringContaining(words(c)) } });
    expect(readdirSync(join(dir, "disk"))).toEqual([`Ducter Backup ${words(c)}`]);
  });
