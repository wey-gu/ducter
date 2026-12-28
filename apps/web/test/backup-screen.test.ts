// D1212: every state and every reason of the backup door has its page and its words in both languages, and a
// key that was sent leaves the form.
import { describe, expect, test } from "bun:test";
import type { BackupPlace, BackupView, BackupWhy } from "@ducter/protocol/src/backup.ts";
import { backupScreen, backupWhen, brokeKey, driveSaid, emptyForm, fieldOf, flawsSaid, formPick, namesSaid, rowFacts, rowValue, sent, wantsRegion, whySaid } from "../src/backup-words.ts";
import { backupWords } from "../src/i18n-backup.ts";
import { strings } from "../src/i18n.ts";
import { screenOf } from "../src/move-screen.ts";
import { railTo } from "../src/set-land.ts";

const drive: BackupPlace = { kind: "drive", app: "google_drive", name: "Google Drive", account: "ada@example.com", at: "/Users/ada/Google Drive/Ducter Backup" };
const disk: BackupPlace = { kind: "disk", name: "Backup Disk", at: "/Volumes/Backup Disk/Ducter Backup" };
const folder: BackupPlace = { kind: "folder", name: "Backups", at: "/Users/ada/Backups" };
const bucket: BackupPlace = { kind: "bucket", name: "ducter-backup", at: "https://example.r2.cloudflarestorage.com" };
const WHYS: BackupWhy[] = ["unreachable", "not_there", "key_refused", "no_bucket", "full", "clock", "not_allowed", "another", "newer", "passphrase", "nothing", "damaged", "bad_place", "no_space", "failed"];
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
  test("changing the passphrase never says the old one stops working", () => {
    expect(strings("en").t("bk.new.ask")).toBe("The new one opens every backup. The old one is no longer in use.");
    expect(strings("zh").t("bk.new.ask")).toBe("以后用新的，旧的打不开现在的备份了。");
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

  test("a region is asked for only after a try that may have failed for it, and is sent when given", () => {
    const f = { ...emptyForm(), address: "https://s3.example.com", bucket: "b", id: "i", secret: "made-up" };
    for (const why of [undefined, ...WHYS]) expect(wantsRegion(f, why)).toBe(why === "no_bucket");
    expect(formPick("bucket", { ...f, region: " " })).toEqual({ bucket: { address: "https://s3.example.com", bucket: "b", id: "i", secret: "made-up" } });
    expect(formPick("bucket", { ...f, region: " eu-west-1 " })).toMatchObject({ bucket: { region: "eu-west-1" } });
    expect(wantsRegion({ ...f, region: "eu-west-1" })).toBe(true);
  });
});
