// D1212: what `ducter backup` says and takes, with the jobs done in this process. Against a running Ducter, and killed:
// backup-switch.test.ts.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type EngineOpts, newLock, openWhere, readMaster, setUpBackup } from "@ducter/core/src/backup-home.ts";
import { jobStarter } from "@ducter/core/src/backup-job.ts";
import { keyFrom, Shelf } from "@ducter/core/src/backup-pieces.ts";
import { openLog } from "@ducter/core/src/log.ts";
import { arrive } from "@ducter/core/src/move-state.ts";
import { fakeS3, type FakeS3 } from "@ducter/core/test/fake-s3.ts";
import { cmdBackup } from "../src/backup-cmd.ts";
import { translator } from "../src/i18n.ts";

let dir: string;
let bucket: FakeS3 | undefined;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "ducter-backup-cmd-")));
  process.env.DUCTER_SAVED_KEY = "file";
  mkdirSync(join(dir, "home"));
  const log = openLog({ path: join(dir, "home", "ducter.db"), persona: "p" });
  log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "the blue door" } } as never);
  log.close();
});
afterEach(() => {
  delete process.env.DUCTER_SAVED_KEY;
  bucket?.stop();
  bucket = undefined;
  rmSync(dir, { recursive: true, force: true });
});
/** A Mac with these drives. */
const mac = (...folders: string[]) => {
  for (const f of folders) mkdirSync(join(dir, "person", "Library", "CloudStorage", f), { recursive: true });
  return { home: join(dir, "person"), platform: "darwin" as const, env: {}, mounts: "" };
};
async function ducter(words: string[], o: { stdin?: string; to?: string; json?: boolean; at?: string; beside?: boolean; places?: ReturnType<typeof mac>; zh?: boolean; tty?: boolean; fresh?: boolean; engine?: EngineOpts } = {}) {
  const out: string[] = [];
  const places = o.places ?? mac();
  const code = await cmdBackup({ t: translator(o.zh ? "zh" : "en"), dataDir: join(dir, o.to ?? "home"), port: 1, json: Boolean(o.json), rest: words, self: [], running: async () => false, start: async () => 0, print: (s) => void out.push(s), stdin: async () => o.stdin ?? "", tty: Boolean(o.tty), places, job: jobStarter([], { places, store: { timeoutMs: 2000, tries: 1 }, ...o.engine }), ...(o.at ? { at: o.at } : {}), ...(o.beside ? { beside: true } : {}), ...(o.fresh ? { fresh: true } : {}) });
  return { code, out: out.join("\n") };
}
const passphraseIn = (out: string) => /^ {2}((?:[A-Z0-9]{4}-){3}[A-Z0-9]{4})$/m.exec(out)![1]!;

test("a drive by its name: offered, set, made, and back on another computer, from an earlier day too", async () => {
  const places = mac("Dropbox", "GoogleDrive-ada@example.com", "GoogleDrive-studio@example.com");
  const off = await ducter([], { places });
  expect(off.out).toContain('ducter backup to "Dropbox"');
  expect(off.out).toContain('ducter backup to "Google Drive ada@example.com"');
  expect((await ducter(["to", "Google", "Drive"], { places })).code).toBe(1); // which of the two has to be said
  const set = await ducter(["to", "dropbox"], { places });
  expect(set.out).toContain(join(dir, "person/Library/CloudStorage/Dropbox/Ducter Backup"));
  const passphrase = passphraseIn(set.out);
  expect((await ducter([])).out).toContain("isn't there yet");
  expect((await ducter(["now"])).out).toMatch(/Last one: /);
  expect((await ducter([])).out).toMatch(/every night to Dropbox[^]*isn't running/);
  const noDay = await ducter(["restore", "Dropbox"], { places, to: "new", stdin: passphrase, at: "2001-01-01" });
  expect(noDay.code).toBe(1);
  const back = await ducter(["restore", "Dropbox"], { places, to: "new", stdin: `${passphrase}\n`, at: new Date().toLocaleDateString("sv") });
  expect([back.code, back.out]).toEqual([0, expect.stringContaining("ducter move --other-is-gone")]);
  expect((await ducter(["restore", "Dropbox"], { places, to: "new", stdin: passphrase })).out).toContain("already waits here");
  expect((await ducter(["restore", "Dropbox"], { places, stdin: passphrase })).out).toContain("Nothing was changed");
});

test("a bucket: its key from two lines, said nowhere, and why it doesn't work when it doesn't", async () => {
  bucket = fakeS3({ region: "us-east-1" });
  const to = ["to", bucket.url, "bk"];
  expect((await ducter(["to", bucket.url, "other"], { stdin: "made-up-id\nmade-up-secret\n" })).out).toBe("There is no bucket called other there.");
  expect((await ducter(to, { stdin: "made-up-id\nwrong\n" })).out).toBe("bk doesn't take that key.");
  expect((await ducter(to, { stdin: "made-up-id\n", zh: true })).code).toBe(1);
  const set = await ducter(to, { stdin: "made-up-id\nmade-up-secret\n", json: true });
  expect(set.code).toBe(0);
  const now = await ducter(["now"]);
  const status = await ducter([], { json: true });
  expect(JSON.parse(status.out)).toMatchObject({ on: true, place: { kind: "bucket", name: "bk" }, last: {} });
  for (const s of [set.out, now.out, status.out, readFileSync(join(dir, "home", "backup.json"), "utf8")]) expect(s).not.toContain("made-up-secret");
  const anew = passphraseIn((await ducter(["passphrase"])).out);
  expect((await ducter(["restore", bucket.url, "bk"], { to: "new", stdin: `made-up-id\nmade-up-secret\n${anew}\n` })).code).toBe(0);
  expect((await ducter(["stop"])).out).toContain("What's in bk stays there");
  expect((await ducter(["now"])).out).toBe("Backup is off.");
  expect(readFileSync(join(dir, "home", "keys.env"), "utf8")).not.toContain("made-up");
});

test("another Ducter's place, a folder that isn't there, words that mean nothing", async () => {
  mkdirSync(join(dir, "disk"));
  expect((await ducter(["to", join(dir, "disk")])).code).toBe(0);
  mkdirSync(join(dir, "home2"));
  writeFileSync(join(dir, "home2", "x"), "");
  openLog({ path: join(dir, "home2", "ducter.db"), persona: "p" }).close();
  const other = await ducter(["to", join(dir, "disk")], { to: "home2" });
  expect([other.code, other.out]).toEqual([1, expect.stringContaining("--beside")]);
  expect((await ducter(["to", join(dir, "disk")], { to: "home2", beside: true })).out).toContain("Ducter Backup 2");
  expect((await ducter(["to", join(dir, "gone")])).out).toContain("isn't there");
  expect((await ducter(["to", "Somebody's", "Drive"])).out).toContain("no place called Somebody's Drive");
  expect((await ducter(["what"])).code).toBe(2);
  expect((await ducter(["now"], { to: "nowhere" })).code).toBe(1);
});

test("a new passphrase that nobody has said is written down: said each time, with a failure for a script, and the one before still opens it", async () => {
  mkdirSync(join(dir, "disk"));
  const on = ["to", join(dir, "disk")];
  const restore = async (to: string, words: string) => (await ducter(["restore", join(dir, "disk")], { to, stdin: words })).code;
  // Cut off after it was made and before it was shown: the first one, and later a new one.
  const first = await ducter(on);
  const had = passphraseIn(first.out);
  await ducter(["now"]);
  expect((await ducter([])).code).toBe(0);
  expect((await newLock(join(dir, "home"), { places: mac() })).ok).toBe(true);
  for (const zh of [false, true]) {
    const said = await ducter([], { zh });
    expect(said.code).toBe(1);
    expect(said.out).toContain(zh ? "之前的那个还能打开全部备份" : "The one before still opens everything");
  }
  expect(JSON.parse((await ducter([], { json: true })).out)).toMatchObject({ on: true, unconfirmed: true });
  await ducter(["now"]);
  expect(await restore("new1", had)).toBe(0);
  // One whose answer from the place got lost: it says no, and nothing has changed.
  const over: EngineOpts["over"] = (s) => ({ ...s, put: async (n, b) => (await s.put(n, b), Promise.reject(new Error("the line dropped"))) });
  expect((await ducter(["passphrase"], { engine: { over } })).code).toBe(1);
  expect(await restore("new2", had)).toBe(0);
  // And one that arrives: from then on it is the one, at once.
  const anew = passphraseIn((await ducter(["passphrase"])).out);
  expect((await ducter([])).code).toBe(0);
  expect([await restore("new3", had), await restore("new3", anew)]).toEqual([1, 0]);
});

test("--at is the day on this computer's own clock, east of Greenwich too", async () => {
  const zone = process.env.TZ;
  process.env.TZ = "Asia/Shanghai";
  try {
    mkdirSync(join(dir, "disk"));
    const words = passphraseIn((await ducter(["to", join(dir, "disk")])).out);
    // 3:12 on the 1st and on the 2nd here; the evening before in Greenwich.
    for (const at of ["2026-11-30T19:12:00Z", "2026-12-01T19:12:00Z"]) expect((await ducter(["now"], { engine: { now: () => Date.parse(at) } })).code).toBe(0);
    expect((await ducter(["restore", join(dir, "disk")], { to: "new", stdin: words, at: "2026-12-01" })).out).toContain("as it was at 2026-12-01 03:12");
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test("two folders there that the passphrase opens: both are named, and naming one takes it; one that was let in is left alone", async () => {
  mkdirSync(join(dir, "disk"));
  const words = passphraseIn((await ducter(["to", join(dir, "disk")])).out);
  await ducter(["now"]);
  cpSync(join(dir, "home"), join(dir, "second"), { recursive: true });
  writeFileSync(join(dir, "second", "device-name"), "the-second-one");
  expect((await ducter(["to", join(dir, "disk")], { to: "second", beside: true })).code).toBe(0);
  await ducter(["now"], { to: "second" });
  const both = await ducter(["restore", join(dir, "disk")], { to: "new", stdin: words });
  expect(both.out).toMatch(/more than one folder[^]*the-second-one[^]*Ducter Backup 2[^]*name its folder/);
  expect((await ducter(["restore", join(dir, "disk", "Ducter Backup")], { to: "other", stdin: words })).out).not.toContain("the-second-one");
  arrive(join(dir, "new"));
  const again = await ducter(["restore", join(dir, "disk")], { to: "new", stdin: words });
  expect([again.code, again.out]).toEqual([1, expect.stringContaining("already brought here")]);
});

test("somebody else may have the passphrase: a new place with one of its own, unchanged until it is said, and what a bucket's region is", async () => {
  for (const d of ["disk", "disk2"]) mkdirSync(join(dir, d));
  const had = passphraseIn((await ducter(["to", join(dir, "disk")])).out);
  await ducter(["now"]);
  const to = await ducter(["to", join(dir, "disk2")], { fresh: true });
  const anew = passphraseIn(to.out);
  expect([to.code, anew === had]).toEqual([0, false]);
  expect(to.out).toContain("with a passphrase of its own");
  await ducter(["now"]);
  const restore = async (from: string, words: string) => (await ducter(["restore", join(dir, from)], { to: `new-${from}-${words === had}`, stdin: words })).code;
  expect([await restore("disk2", anew), await restore("disk2", had), await restore("disk", had)]).toEqual([0, 1, 0]);
  // Made, and cut off before anybody could write it down.
  expect((await setUpBackup(join(dir, "home"), { folder: join(dir, "disk") }, { places: mac(), fresh: true, beside: true })).ok).toBe(true);
  const said = await ducter([]);
  expect([said.code, said.out]).toEqual([1, expect.stringContaining("everything is as it was")]);
  expect(JSON.parse((await ducter([], { json: true })).out)).toMatchObject({ unconfirmed: true, place: { name: "disk2" }, next: { name: "disk" } });
});

test("a bucket whose store wants a region and doesn't say which: that is what it says, and the region goes last", async () => {
  bucket = fakeS3({ region: "eu-made-1", mute: true });
  const stdin = "made-up-id\nmade-up-secret\n";
  expect((await ducter(["to", bucket.url, "bk"], { stdin })).out).toContain("the store doesn't say which");
  expect((await ducter(["to", bucket.url, "bk", "eu-made-1"], { stdin })).code).toBe(0);
});

test("back from a backup that lacks something: each day says how much before it is chosen, and the end says what", async () => {
  mkdirSync(join(dir, "disk"));
  const engine: EngineOpts = { pieceBytes: 2000 };
  const log = openLog({ path: join(dir, "home", "ducter.db"), persona: "p" });
  for (let i = 0; i < 60; i++) log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: `the green door ${i}` } } as never);
  log.close();
  mkdirSync(join(dir, "home", "media"));
  writeFileSync(join(dir, "home", "media", "a.jpg"), "a photo");
  const words = passphraseIn((await ducter(["to", join(dir, "disk")], { engine })).out);
  const day = (n: number) => ({ ...engine, now: () => Date.parse(`2026-12-0${n}T03:00:00Z`) });
  for (const n of [1, 2]) await ducter(["now"], { engine: day(n) });
  const at = join(dir, "disk", "Ducter Backup");
  const shelf = await new Shelf(openWhere({ root: at }, undefined), keyFrom(readMaster(join(dir, "home"))!)).open();
  const b = shelf.lists[0]!.b;
  const cut = b.log.parts[1]!;
  for (const p of [cut.piece, b.files.find((f) => f.path === "media/a.jpg")!.pieces[0]!]) writeFileSync(join(at, p), "");
  const n = cut.to - cut.from + 1;
  const r = await ducter(["restore", join(dir, "disk")], { to: "new", stdin: `${words}\n1\n`, tty: true });
  expect(r.code).toBe(0);
  expect(r.out.match(new RegExp(`^ {2}[12] .*1 files missing {2}${n} entries missing$`, "gm"))).toHaveLength(2);
  expect(r.out).toMatch(new RegExp(`Went bad in .*disk, so they couldn't come back: ${n} entries of the conversation and the tasks, from [-0-9]+ [:0-9]+ to [-0-9]+ [:0-9]+\\.`));
  expect(r.out).toContain("These couldn't come back (1): media/a.jpg");
  const zh = await ducter(["restore", join(dir, "disk")], { to: "zh", stdin: words, zh: true });
  expect(zh.out).toContain(`坏了，没能回来：从 `);
  const json = JSON.parse((await ducter(["restore", join(dir, "disk")], { to: "json", stdin: words, json: true })).out);
  expect(json).toMatchObject({ ok: true, without: { n: 1 }, missing: [{ entries: n }] });
});
