// D1212: what `ducter backup` says and takes, with the jobs done in this process. Against a running Ducter, and killed:
// backup-switch.test.ts.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jobStarter } from "@ducter/core/src/backup-job.ts";
import { openLog } from "@ducter/core/src/log.ts";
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
async function ducter(words: string[], o: { stdin?: string; to?: string; json?: boolean; at?: string; beside?: boolean; places?: ReturnType<typeof mac>; zh?: boolean } = {}) {
  const out: string[] = [];
  const places = o.places ?? mac();
  const code = await cmdBackup({ t: translator(o.zh ? "zh" : "en"), dataDir: join(dir, o.to ?? "home"), port: 1, json: Boolean(o.json), rest: words, self: [], running: async () => false, start: async () => 0, print: (s) => void out.push(s), stdin: async () => o.stdin ?? "", tty: false, places, job: jobStarter([], { places, store: { timeoutMs: 2000, tries: 1 } }), ...(o.at ? { at: o.at } : {}), ...(o.beside ? { beside: true } : {}) });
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
