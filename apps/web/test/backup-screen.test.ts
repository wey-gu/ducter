// D1212: every state and every reason of the backup door has its page and its words in both languages, and a
// key that was sent leaves the form.
import { describe, expect, test } from "bun:test";
import type { BackupPlace, BackupView, BackupWhy } from "@ducter/protocol/src/backup.ts";
import { backupScreen, backupWhen, brokeKey, backupWhenIn, driveSaid, emptyForm, fieldOf, flawsSaid, forgotSaid, formPick, namesSaid, passSaid, passWrong, rowFacts, rowValue, sent, wantsRegion, whySaid } from "../src/backup-words.ts";
import { backupWords } from "../src/i18n-backup.ts";
import { strings } from "../src/i18n.ts";
import { foundIn, screenOf } from "../src/move-screen.ts";
import { railTo } from "../src/set-land.ts";

const drive: BackupPlace = { kind: "drive", app: "google_drive", name: "Google Drive", account: "ada@example.com", at: "/Users/ada/Google Drive/Ducter Backup" };
const disk: BackupPlace = { kind: "disk", name: "Backup Disk", at: "/Volumes/Backup Disk/Ducter Backup" };
const folder: BackupPlace = { kind: "folder", name: "Backups", at: "/Users/ada/Backups" };
const bucket: BackupPlace = { kind: "bucket", name: "ducter-backup", at: "https://example.r2.cloudflarestorage.com" };
const WHYS: BackupWhy[] = ["unreachable", "not_there", "key_refused", "no_bucket", "full", "clock", "not_allowed", "another", "newer", "passphrase", "nothing", "damaged", "bad_place", "region", "no_space", "failed"];
const V = (backup: object, broke?: object) => ({ backup, ...(broke ? { broke } : {}) }) as BackupView;
const now = Date.parse("2026-12-28T09:00:00");
const last = { at: "2026-12-28T03:12:00", sent: 1 };

describe("D1212 which page a view is", () => {
  test("each state has one", () => {
    expect(backupScreen(V({ at: "off", offers: [] }))).toEqual({ id: "places", change: false });
    expect(backupScreen(V({ at: "checking", place: drive }))).toEqual({ id: "checking" });
    expect(backupScreen(V({ at: "passphrase", place: drive }))).toEqual({ id: "pass" });
    expect(backupScreen(V({ at: "first", place: drive }))).toEqual({ id: "status" });
    expect(backupScreen(V({ at: "on", place: drive, last }))).toEqual({ id: "status" });
    expect(backupScreen(V({ at: "on", place: drive, last }), { open: "places" })).toEqual({ id: "places", change: true });
  });

  test("a try that ended opens where it can be put right, once", () => {
    for (const why of WHYS)
      for (const place of [drive, disk, folder, bucket]) {
        const v = V({ at: "off", offers: [] }, { why, place });
        const own = (place.kind === "bucket" || place.kind === "folder") && fieldOf(why, place.kind) ? place.kind : "places";
        expect({ why, kind: place.kind, id: backupScreen(v).id }).toEqual({ why, kind: place.kind, id: own });
        expect(backupScreen(v, { shut: brokeKey(v) })).toEqual({ id: "places", change: false });
      }
    // Backups go on under a change that failed, and putting it away goes back to them.
    const v = V({ at: "on", place: drive, last }, { why: "key_refused", place: bucket });
    expect(backupScreen(v)).toMatchObject({ id: "bucket", change: true });
    expect(backupScreen(v, { shut: brokeKey(v) })).toEqual({ id: "status" });
  });

  test("a new passphrase that didn't come to be is said where it was asked for", () => {
    const broke = { why: "unreachable", place: bucket } as const;
    expect(backupScreen(V({ at: "on", place: bucket, last }, broke), { anew: true })).toEqual({ id: "status", broke });
    expect(backupScreen(V({ at: "passphrase", place: bucket }, broke))).toEqual({ id: "pass", broke });
  });
});

describe("D1212 words", () => {
  test("every reason is said with something to do, for every kind of place, in both languages", () => {
    for (const l of ["zh", "en"] as const)
      for (const why of WHYS.filter((w) => w !== "passphrase")) // the passphrase's own field says that one (arr.from.passphrase)
        for (const place of [drive, disk, folder, bucket, undefined])
          for (const mac of [true, false])
            for (const picking of [true, false]) {
              const s = whySaid(strings(l), why, place, { computer: "Ada's MacBook", mac }, picking);
              expect(s.title + s.how).not.toMatch(/bk\.|%s|undefined/);
              expect(why === "failed" || s.title !== strings(l).t("bk.why.failed")).toBe(true);
            }
  });

  test("a night that failed is quiet; seven days are not", () => {
    for (const l of ["zh", "en"] as const) {
      const L = strings(l);
      expect(rowFacts(L, V({ at: "on", place: drive, last }), now)).toEqual({ facts: [backupWhen(L, last.at, now), "Google Drive"] });
      expect(rowFacts(L, V({ at: "on", place: drive, last, trouble: { why: "full", since: last.at } }), now).bad).toBeUndefined();
      const long = rowFacts(L, V({ at: "on", place: drive, last: { at: "2026-12-19T03:12:00", sent: 1 }, trouble: { why: "full", since: "2026-12-20T03:10:00", long: true } }), now);
      expect(long).toEqual({ facts: [L.t("bk.long", 9)], bad: true });
      expect(rowValue(L, undefined)).toBe("");
    }
  });

  test("both languages say the same things, with the same blanks, joined by no dots", () => {
    expect(Object.keys(backupWords.en).sort()).toEqual(Object.keys(backupWords.zh).sort());
    for (const [k, zh] of Object.entries(backupWords.zh)) {
      expect({ k, n: backupWords.en[k]!.split("%s").length }).toEqual({ k, n: zh.split("%s").length });
      expect(zh + backupWords.en[k]).not.toContain(" · ");
    }
  });

  test("every word is used", async () => {
    const src = (await Promise.all(["backup-settings.tsx", "backup-places.tsx", "backup-words.ts", "move.tsx", "setfind.ts"].map((f) => Bun.file(new URL(`../src/${f}`, import.meta.url)).text()))).join("\n");
    const made = /^(bk\.(why|do|kind)\.|bk\.(in|out)(\.what)?$|arr\.(looking|found)$)/;
    expect(Object.keys(backupWords.zh).filter((k) => !made.test(k) && !src.includes(`"${k.replace(/\.one$/, "")}"`))).toEqual([]);
  });
});

describe("D1212 what isn't as it should be", () => {
  const f = { computer: "Ada's MacBook", mac: true };
  test("a file that can't be read is a quiet line; a loss is not, and the row says it", () => {
    for (const l of ["zh", "en"] as const) {
      const L = strings(l);
      const quiet = { skipped: { n: 1, some: ["Private/a.pdf"] } };
      expect(flawsSaid(L, quiet, drive, f, now).map((x) => [x.id, x.loud])).toEqual([["skipped", false]]);
      expect(rowFacts(L, V({ at: "on", place: drive, last, flaws: quiet }), now)).toEqual({ facts: [backupWhen(L, last.at, now), "Google Drive"] });
      for (const flaws of [{ lost: { n: 2, some: ["a", "b"] } }, { gone: [last.at] }]) expect(rowFacts(L, V({ at: "on", place: drive, last, flaws }), now)).toEqual({ facts: [backupWhen(L, last.at, now), L.t("bk.row.lost")] });
      const all = flawsSaid(L, { ...quiet, lost: { n: 2, some: ["a", "saved/logins.json"] }, gone: [last.at, last.at], kept: last.at }, drive, f, now);
      expect(all.map((x) => x.id)).toEqual(["gone", "lost", "kept", "skipped"]);
      expect(all.filter((x) => x.how.includes(L.t("bk.flaw.again"))).map((x) => x.id)).toEqual(["lost"]);
      for (const x of all) expect(x.title + x.how).not.toMatch(/bk\.|%s|undefined/);
      expect(all.at(-1)!.how).toContain("Ada's MacBook"); // the computer's doing, never the place's
    }
  });
  test("names: the first few, sign-ins and cards by what they are, and how many more", () => {
    expect(namesSaid(strings("en"), { n: 6, some: ["a.txt", "saved/logins.json", "saved/cards.json"] })).toEqual(["a.txt", "Saved sign-ins and cards", "and 3 more"]);
    expect(namesSaid(strings("zh"), { n: 1, some: ["a.txt"] })).toEqual(["a.txt"]);
  });
  test("a drive's folder is named with its computer, in each language's own order", () => {
    expect(driveSaid(strings("en"), false, "Google Drive", "Ada's MacBook")).toBe("It's in the Google Drive folder on Ada's MacBook. Google Drive's own app sends it up from there.");
    expect(driveSaid(strings("zh"), false, "Dropbox", "小雨的电脑").replace(/\s/g, "")).toBe("已放进小雨的电脑上的Dropbox文件夹，由Dropbox自己传上去。");
  });
  test("what an arrival says is missing reaches its page", () => {
    const without = { n: 2, some: ["a", "b"] };
    expect(screenOf({ arriving: { at: "received", from: "x", asOf: last.at, entries: 1, copy: true, without } })).toMatchObject({ id: "sure", without });
    expect(screenOf({ arriving: { at: "found", from: "x", place: drive, backups: [], unread: last.at } })).toMatchObject({ id: "found", place: drive, unread: last.at });
  });
  test("what didn't read back right may only be on its way: a quiet line, never a loss, and the row says nothing", () => {
    for (const l of ["zh", "en"] as const) {
      const L = strings(l);
      const again = { files: { n: 5, some: ["a.jpg", "saved/logins.json"] }, backups: [last.at] };
      const [x] = flawsSaid(L, { again }, drive, f, now);
      expect(x).toMatchObject({ id: "again", loud: false });
      expect(x!.title).toContain("6");
      expect(x!.how).toContain("Google Drive");
      expect(x!.names).toEqual([L.t("bk.flaw.wait.day", backupWhenIn(L, last.at, now)), "a.jpg", L.t("bk.flaw.saved"), L.t("bk.flaw.more", 3)]);
      expect(flawsSaid(L, { again: { backups: [last.at] } }, drive, f, now)[0]!.title).toBe(L.t("bk.flaw.wait.one", 1));
      expect(flawsSaid(L, { again: { files: { n: 0, some: [] } } }, drive, f, now)).toEqual([]);
      expect(rowFacts(L, V({ at: "on", place: drive, last, flaws: { again } }), now)).toEqual({ facts: [backupWhen(L, last.at, now), "Google Drive"] });
      const all = flawsSaid(L, { again, skipped: { n: 1, some: ["a"] }, kept: last.at, gone: [last.at] }, drive, f, now);
      expect(all.map((y) => y.id)).toEqual(["gone", "kept", "again", "skipped"]);
    }
  });
  test("several folders the passphrase opens: each by its computer, told apart by the folder when that is one name twice", () => {
    const at = (n: string, from: string, id: string) => ({ place: { ...drive, at: `/Users/ada/Google Drive/${n}` }, from, backups: [{ id, at: last.at, entries: 1, bytes: 1 }] });
    const one = at("Ducter Backup", "Ada's MacBook", "a"), two = at("Ducter Backup 2", "studio-server", "b"), three = at("Ducter Backup 3", "Ada's MacBook", "c");
    const s = screenOf({ arriving: { at: "found", ...one, more: [two] } });
    expect(s).toMatchObject({ id: "found", more: [two] });
    expect(foundIn(s as never).map((x) => [x.from, x.folder])).toEqual([["Ada's MacBook", undefined], ["studio-server", undefined]]);
    expect(foundIn({ ...one, more: [two, three] }).map((x) => x.folder)).toEqual(["Ducter Backup", undefined, "Ducter Backup 3"]);
    expect(foundIn(one)).toHaveLength(1);
  });
  test("what a move couldn't bring reaches its pages too", () => {
    const without = { n: 2, some: ["a", "b"] };
    const v = { arriving: { at: "received", from: "x", asOf: last.at, entries: 1, without } } as const;
    expect(screenOf(v, { sure: true })).toMatchObject({ id: "sure", copy: false, without });
    expect(screenOf(v, {}, 60_000)).toMatchObject({ id: "stuck", without });
  });
});

describe("D1212 the passphrase page", () => {
  test("a new passphrase: the old one works until the new one is written down", () => {
    expect(strings("en").t("bk.new.ask")).toBe("The new one will open every backup. Until you've written it down, the old one still does.");
    expect(strings("zh").t("bk.new.ask")).toBe("以后所有备份都用新的打开。你抄好之前，旧的还能用。");
    for (const l of ["zh", "en"] as const) expect(passSaid(strings(l), { at: "passphrase", place: drive, passphrase: "x", anew: true }).lead).toBe(strings(l).t("bk.new.ask"));
  });
  test("at a new place with its own: where backups go meanwhile, and what the old one still opens", () => {
    for (const l of ["zh", "en"] as const) {
      const L = strings(l);
      const said = passSaid(L, { at: "passphrase", place: bucket, passphrase: "x", fresh: true, was: drive });
      expect(said.title).toBe(L.t("bk.pass.anew"));
      expect(said.lead).toContain("ducter-backup");
      expect(said.lead).toContain("Google Drive");
      expect(said.old).toBe(L.t("bk.fresh.old"));
      expect(passSaid(L, { at: "passphrase", place: bucket, passphrase: "x", fresh: true }).lead).toBe(L.t("bk.fresh", "ducter-backup"));
      const other = passSaid(L, { at: "passphrase", place: bucket, fresh: true, was: drive });
      expect(other.title).toBe(L.t("bk.pass.else"));
      expect(other.lead).toContain("Google Drive");
      expect(passSaid(L, { at: "passphrase", place: bucket, passphrase: "x" })).toEqual({ title: L.t("bk.pass"), lead: L.t("bk.pass.how") });
    }
  });
  test("one nobody was shown can't have been written down, and that isn't a change that failed", () => {
    const L = strings("en"), f = { computer: "Ada's MacBook", mac: true };
    expect(passWrong(L, { why: "failed", place: bucket }, false, f)!.title).toBe(L.t("bk.pass.unseen"));
    expect(passWrong(L, { why: "failed", place: bucket }, true, f)!.title).toBe(L.t("bk.new.no"));
    expect(passWrong(L, { why: "unreachable", place: bucket }, false, f)!.title).toBe(L.t("bk.new.no"));
    expect(passWrong(L, undefined, false, f)).toBeUndefined();
  });
});

describe("D1212 forgetting", () => {
  test("where backups work, it says when what was forgotten leaves them; a drive keeps its own a while", () => {
    const L = strings("en");
    expect(forgotSaid(L, V({ at: "on", place: bucket, last }))).toBe(L.t("bk.forgot"));
    expect(forgotSaid(L, V({ at: "on", place: drive, last }))).toBe(`${L.t("bk.forgot")} ${L.t("bk.forgot.drive")}`);
    for (const v of [undefined, V({ at: "off", offers: [] }), V({ at: "first", place: drive }), V({ at: "on", place: drive, last, trouble: { why: "full", since: last.at } })]) expect(forgotSaid(L, v)).toBe("");
  });
});

describe("the wide Settings' list", () => {
  test("every tab is seen whole in a short window, clear of the fade, and one in sight moves nothing", () => {
    for (const view of [120, 200, 340, 900])
      for (let i = 0; i < 11; i++)
        for (const from of [0, 300, 500]) {
          const y = i * 64, to = railTo(from, view, y, 56);
          expect(y).toBeGreaterThanOrEqual(to);
          expect(y + 56 + 32).toBeLessThanOrEqual(to + view);
          expect(railTo(to, view, y, 56)).toBe(to);
        }
    expect(railTo(0, 340, 64, 56)).toBe(0);
  });
});

describe("D1212 a place that is typed", () => {
  test("a bucket needs all four, and its key leaves the form once it was heard", () => {
    const f = { ...emptyForm(), address: " example.r2.cloudflarestorage.com/ ", bucket: "b", id: "i" };
    expect(formPick("bucket", f)).toBeUndefined();
    f.secret = " made-up ";
    const want = { bucket: { address: "https://example.r2.cloudflarestorage.com", bucket: "b", id: "i", secret: "made-up" } };
    expect(formPick("bucket", f)).toEqual(want);
    sent(f);
    expect(f.secret).toBe("");
    expect(formPick("bucket", f)).toEqual(want); // another try doesn't ask for it again
    expect(formPick("folder", { ...emptyForm(), folder: "  " })).toBeUndefined();
  });

  test("a region is asked for only when the store wants one and didn't say which, and is sent when given", () => {
    const f = { ...emptyForm(), address: "https://s3.example.com", bucket: "b", id: "i", secret: "made-up" };
    for (const why of [undefined, ...WHYS]) expect(wantsRegion(f, why)).toBe(why === "region");
    expect(fieldOf("region", "bucket")).toBe("region");
    expect(wantsRegion({ ...f, region: "" })).toBe(true); // once asked for, it doesn't leave while it is typed over
    expect(formPick("bucket", { ...f, region: " " })).toEqual({ bucket: { address: "https://s3.example.com", bucket: "b", id: "i", secret: "made-up" } });
    expect(formPick("bucket", { ...f, region: " eu-west-1 " })).toMatchObject({ bucket: { region: "eu-west-1" } });
    expect(wantsRegion({ ...f, region: "eu-west-1" })).toBe(true);
  });
});
