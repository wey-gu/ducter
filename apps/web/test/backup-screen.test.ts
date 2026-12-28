// D1212: every state and every reason of the backup door has its page and its words in both languages, and a
// key that was sent leaves the form.
import { describe, expect, test } from "bun:test";
import type { BackupPlace, BackupView, BackupWhy } from "@ducter/protocol/src/backup.ts";
import { backupScreen, backupWhen, brokeKey, emptyForm, fieldOf, formPick, pickOf, rowFacts, rowValue, sent, whySaid } from "../src/backup-words.ts";
import { backupWords } from "../src/i18n-backup.ts";
import { strings } from "../src/i18n.ts";

const drive: BackupPlace = { kind: "drive", app: "google_drive", name: "Google Drive", account: "ada@example.com", at: "/Users/ada/Google Drive/Ducter Backup" };
const disk: BackupPlace = { kind: "disk", name: "Backup Disk", at: "/Volumes/Backup Disk/Ducter Backup" };
const folder: BackupPlace = { kind: "folder", name: "Backups", at: "/Users/ada/Backups" };
const bucket: BackupPlace = { kind: "bucket", name: "ducter-backup", at: "https://example.r2.cloudflarestorage.com" };
const WHYS: BackupWhy[] = ["unreachable", "not_there", "key_refused", "no_bucket", "full", "clock", "not_allowed", "another", "newer", "passphrase", "nothing", "damaged", "bad_place", "failed"];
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
    expect(Object.keys(backupWords.zh).filter((k) => !made.test(k) && !src.includes(`"${k}"`))).toEqual([]);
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

  test("the same place asked for again, but never a bucket: only the person has its key", () => {
    const offers = [{ id: "a", kind: "drive", name: "Google Drive", account: "studio@example.com" }, { id: "b", kind: "drive", name: "Google Drive", account: "ada@example.com" }];
    expect(pickOf(drive, offers)).toEqual({ offer: "b" });
    expect(pickOf(folder, offers)).toEqual({ folder: folder.at });
    expect(pickOf(bucket, offers)).toBeUndefined();
  });
});
