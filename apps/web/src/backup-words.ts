// D1212: how a backup stands, in words; pure, one place for the row, its page, Find a setting and the
// arrival page. The door's reasons become a sentence and the one thing to do, never a code.
import type { BackupPlace, BackupView, BackupWhy, PlacePick } from "@ducter/protocol/src/backup.ts";
import { clock, when } from "./format.ts";
import type { Strings } from "./i18n.ts";
import { backupWords } from "./i18n-backup.ts";

const DAY = 86_400_000;

/** "昨晚 3:12" / "Last night, 3:12" for the small hours of today, else as every moment is said. */
export function backupWhen(L: Strings, iso: string, now = Date.now()): string {
  const d = new Date(iso), n = new Date(now);
  if (now - +d < 60_000) return L.t("bk.now");
  if (d.toDateString() === n.toDateString() && d.getHours() < 6) return L.t("bk.night", clock(iso));
  const w = when(L, iso, now);
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** The same moment inside a sentence. */
export function backupWhenIn(L: Strings, iso: string, now = Date.now()): string {
  const d = new Date(iso);
  return d.toDateString() === new Date(now).toDateString() && d.getHours() < 6 ? L.t("bk.night.in", clock(iso)) : when(L, iso, now);
}

/** Whole days without a backup, never under seven: said only once it is long. */
export const daysWithout = (from: string, now = Date.now()) => Math.max(7, Math.floor((now - Date.parse(from)) / DAY));

/** The row's line: one or two short facts, and whether it is in trouble. */
export function rowFacts(L: Strings, v: BackupView, now = Date.now()): { facts: string[]; bad?: boolean } {
  const b = v.backup;
  switch (b.at) {
    case "off":
      return { facts: [L.t("bk.row.off")] };
    case "checking":
      return b.was ? { facts: [L.t("bk.every"), b.was.name] } : { facts: [L.t("bk.row.checking", b.place.name)] };
    case "passphrase":
      return { facts: [L.t("bk.row.pass")] };
    case "first":
      if (b.trouble?.long) return { facts: [L.t("bk.long", daysWithout(b.trouble.since, now))], bad: true };
      return { facts: [L.t(b.trouble ? "bk.first.wait" : "bk.first"), b.place.name] };
    case "on":
      if (b.trouble?.long) return { facts: [L.t("bk.long", daysWithout(b.last.at, now))], bad: true };
      return { facts: [backupWhen(L, b.last.at, now), b.place.name] };
  }
}

/** Find a setting's value. */
export function rowValue(L: Strings, v: BackupView | undefined): string {
  if (!v) return "";
  return v.backup.at === "off" ? L.t("setfind.off") : L.t("setfind.on");
}

export interface WhyFacts {
  /** The computer Ducter runs on, and whether it is a Mac. */
  computer: string;
  mac: boolean;
}

/** What is in the way, and the one thing to do. `picking`: said while a place is being chosen, not after a night's try. */
export function whySaid(L: Strings, why: BackupWhy, place: BackupPlace | undefined, f: WhyFacts, picking = false): { title: string; how: string } {
  const has = (k: string) => k in backupWords.en;
  const name = place?.name ?? L.t("bk.there");
  const kind = place?.kind ?? "folder";
  const key = has(`bk.why.${why}`) ? why : "failed";
  const how = [`bk.do.${key}.${picking ? "pick" : "night"}`, `bk.do.${key}.${kind}`, `bk.do.${key}.${f.mac ? "mac" : "other"}`, `bk.do.${key}`].find(has)!;
  return { title: L.t(`bk.why.${key}`, name), how: L.t(how, key === "not_allowed" || key === "clock" ? f.computer : name) };
}

/** Which field of the form a reason is about; undefined: it is about the place as a whole. */
export function fieldOf(why: BackupWhy, kind: BackupPlace["kind"]): "address" | "bucket" | "key" | "folder" | undefined {
  if (kind === "bucket") return why === "unreachable" || why === "bad_place" ? "address" : why === "no_bucket" ? "bucket" : why === "key_refused" ? "key" : undefined;
  if (kind === "folder") return why === "bad_place" || why === "not_there" || why === "not_allowed" ? "folder" : undefined;
  return undefined;
}

// ---------- a place being typed ----------

/** What is typed for a folder or a bucket, on this page only. */
export interface PlaceForm {
  folder: string;
  address: string;
  bucket: string;
  id: string;
  /** Empty again as soon as it was heard. */
  secret: string;
  /** The one sent last, held in this page's memory only, so another try doesn't ask for it again. */
  held?: string;
}
export const emptyForm = (): PlaceForm => ({ folder: "", address: "", bucket: "", id: "", secret: "" });

/** An address as it was meant: a bare host is https. */
export const storeAddress = (s: string) => {
  const v = s.trim().replace(/\/+$/, "");
  return !v || /^https?:\/\//i.test(v) ? v : `https://${v}`;
};

/** The form as a place, or undefined while something is missing. */
export function formPick(kind: "folder" | "bucket", f: PlaceForm): PlacePick | undefined {
  if (kind === "folder") return f.folder.trim() ? { folder: f.folder.trim() } : undefined;
  const b = { address: storeAddress(f.address), bucket: f.bucket.trim(), id: f.id.trim(), secret: f.secret.trim() || f.held || "" };
  return b.address && b.bucket && b.id && b.secret ? { bucket: b } : undefined;
}

/** It was heard: the secret leaves the field. */
export function sent(f: PlaceForm) {
  if (f.secret.trim()) f.held = f.secret.trim();
  f.secret = "";
}

// ---------- which page it is ----------

/** What the person opened on the page, beside where the door stands. */
export interface BackupAsk {
  open?: "places" | "folder" | "bucket";
  /** The ended try they have put away. */
  shut?: string;
}
export type BackupScreen =
  /** `change`: backups go on meanwhile, so there is a way back to them. */
  | { id: "places" | "folder" | "bucket"; broke?: NonNullable<BackupView["broke"]>; change: boolean }
  | { id: "checking" | "pass" | "status" };

export const brokeKey = (v: BackupView | undefined) => (v?.broke ? JSON.stringify(v.broke) : undefined);

/** Pure: a try that ended opens where it can be put right: its form, or the places. */
export function backupScreen(v: BackupView, ask: BackupAsk = {}): BackupScreen {
  const at = v.backup.at;
  if (at === "checking") return { id: "checking" };
  if (at === "passphrase") return { id: "pass" };
  const broke = v.broke && ask.shut !== brokeKey(v) ? v.broke : undefined;
  if (at !== "off" && !ask.open && !broke) return { id: "status" };
  const kind = broke?.place?.kind;
  const own = broke && (kind === "bucket" || kind === "folder") && fieldOf(broke.why, kind) ? kind : undefined;
  return { id: ask.open ?? own ?? "places", ...(broke ? { broke } : {}), change: at !== "off" };
}

/** The place of a try as it can be asked for again; undefined: a bucket, whose key only the person has. */
export function pickOf(place: BackupPlace | undefined, offers: { id: string; name: string; kind: string; account?: string }[]): PlacePick | undefined {
  if (!place || place.kind === "bucket") return undefined;
  const o = offers.find((x) => x.kind === place.kind && x.name === place.name && x.account === place.account);
  return o ? { offer: o.id } : place.kind === "folder" ? { folder: place.at } : undefined;
}
