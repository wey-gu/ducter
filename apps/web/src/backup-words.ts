// D1212: how a backup stands, in words; pure, one place for the row, its page, Find a setting and the
// arrival page. The door's reasons become a sentence and the one thing to do, never a code.
import type { Backing, BackupPlace, BackupView, BackupWhy, Flaws, PlacePick, Some } from "@ducter/protocol/src/backup.ts";
import { clock, when } from "./format.ts";
import type { Strings } from "./i18n.ts";
import { backupWords } from "./i18n-backup.ts";

const DAY = 86_400_000;

/** "昨晚 3:12" / "Last night, 3:12" for the small hours of today, else as every moment is said. */
export function backupWhen(L: Strings, iso: string, now = Date.now()): string {
  const d = new Date(iso), n = new Date(now);
  if (now - +d < 60_000) return L.t("bk.now");
  if (d.toDateString() === n.toDateString() && d.getHours() < 6) return L.t("bk.night", clock(iso));
  return cap(when(L, iso, now));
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
      // A real loss is said here too; a file that can't be read is only on the page.
      return { facts: [backupWhen(L, b.last.at, now), b.flaws?.lost || b.flaws?.gone ? L.t("bk.row.lost") : b.place.name] };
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
  return { title: L.t(`bk.why.${key}`, key === "no_space" ? f.computer : name), how: L.t(how, key === "not_allowed" || key === "clock" ? f.computer : name) };
}

/** A key said of one thing, or of several: English says them apart. */
export const count = (L: Strings, key: string, n: number, ...args: unknown[]) => L.t(n === 1 ? `${key}.one` : key, ...args);

/** Names on demand: the first few, the sign-ins and cards as one, and how many more there are. */
export function namesSaid(L: Strings, s: Some): string[] {
  const names = [...new Set(s.some.map((p) => (p.startsWith("saved/") ? L.t("bk.flaw.saved") : p)))];
  return s.n > s.some.length ? [...names, L.t("bk.flaw.more", s.n - s.some.length)] : names;
}

export interface FlawSaid {
  id: "gone" | "lost" | "kept" | "again" | "skipped";
  title: string;
  how: string;
  /** Which ones: behind one tap. */
  names?: string[];
  /** Something is lost, or still there that shouldn't be: said like what is in the way. Else a quiet line. */
  loud: boolean;
}
/** What isn't as it should be although backups go on: the losses first, then what may only be on its way still, a file that can't be read last. */
export function flawsSaid(L: Strings, x: Flaws | undefined, place: BackupPlace, f: WhyFacts, now = Date.now()): FlawSaid[] {
  if (!x) return [];
  const out: FlawSaid[] = [];
  const { gone, lost, kept, again, skipped } = x;
  if (gone?.length) out.push({ id: "gone", loud: true, title: count(L, "bk.flaw.gone", gone.length, gone.length), how: count(L, "bk.flaw.gone.how", gone.length, place.name), names: gone.map((at) => cap(when(L, at, now))) });
  if (lost) out.push({ id: "lost", loud: true, title: count(L, "bk.flaw.lost", lost.n, lost.n), how: count(L, "bk.flaw.lost.how", lost.n, place.name, f.computer), names: namesSaid(L, lost) });
  // What helps is said once, under the last of them.
  if (out.length) out.at(-1)!.how += (L.style.spaced ? " " : "") + L.t("bk.flaw.again");
  if (kept) out.push({ id: "kept", loud: true, title: L.t("bk.flaw.kept"), how: L.t(place.kind === "bucket" ? "bk.flaw.kept.how.bucket" : "bk.flaw.kept.how", place.name) });
  const waits = (again?.files?.n ?? 0) + (again?.backups?.length ?? 0);
  if (waits) out.push({ id: "again", loud: false, title: count(L, "bk.flaw.wait", waits, waits), how: count(L, "bk.flaw.wait.how", waits, place.name), names: [...(again!.backups ?? []).map((at) => L.t("bk.flaw.wait.day", backupWhenIn(L, at, now))), ...(again!.files?.n ? namesSaid(L, again!.files) : [])] });
  if (skipped) out.push({ id: "skipped", loud: false, title: count(L, "bk.flaw.skipped", skipped.n, skipped.n), how: count(L, "bk.flaw.skipped.how", skipped.n, f.computer), names: namesSaid(L, skipped) });
  return out;
}
/** A drive's folder is on that computer, and its own app sends it up from there. */
export const driveSaid = (L: Strings, first: boolean, place: string, computer: string) => L.t(first ? "bk.drive.first" : "bk.drive", ...(L.style.spaced ? [place, computer] : [computer, place]), place);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What a forgetting adds where backups work: when it leaves them, and who keeps it longer. "" where it isn't so. */
export function forgotSaid(L: Strings, v: BackupView | undefined): string {
  const b = v?.backup;
  if (b?.at !== "on" || b.trouble) return "";
  return joined(L, L.t("bk.forgot"), b.place.kind === "drive" ? L.t("bk.forgot.drive") : "");
}
/** Two sentences on one line, as each language sets them. */
export const joined = (L: Strings, ...s: string[]) => s.filter(Boolean).join(L.style.spaced ? " " : "");

/** The passphrase's page: `old`, what the one before still opens and what to do if somebody else has it. */
export function passSaid(L: Strings, b: Extract<Backing, { at: "passphrase" }>): { title: string; lead: string; old?: string } {
  const until = b.fresh && b.was ? L.t("bk.fresh.until", b.was.name) : "";
  if (!b.passphrase) return { title: L.t("bk.pass.else"), lead: joined(L, L.t("bk.pass.else.how"), until) };
  if (b.fresh) return { title: L.t("bk.pass.anew"), lead: joined(L, L.t("bk.fresh", b.place.name), until), old: L.t("bk.fresh.old") };
  return b.anew ? { title: L.t("bk.pass.anew"), lead: L.t("bk.new.ask") } : { title: L.t("bk.pass"), lead: L.t("bk.pass.how") };
}
/** What ended the last try there. `anew`: a new one was asked for here; else "failed" is one that nobody was ever shown. */
export function passWrong(L: Strings, broke: BackupView["broke"], anew: boolean, f: WhyFacts): { title: string; how: string } | undefined {
  if (!broke) return undefined;
  if (broke.why === "failed" && !anew) return { title: L.t("bk.pass.unseen"), how: L.t("bk.pass.unseen.how") };
  const why = whySaid(L, broke.why, broke.place, f);
  return { title: L.t("bk.new.no"), how: L.t("bk.err", why.title, why.how) };
}

/** Which field of the form a reason is about; undefined: it is about the place as a whole. */
export function fieldOf(why: BackupWhy, kind: BackupPlace["kind"]): "address" | "bucket" | "region" | "key" | "folder" | undefined {
  if (kind === "bucket") return why === "unreachable" || why === "bad_place" ? "address" : why === "no_bucket" ? "bucket" : why === "region" ? "region" : why === "key_refused" ? "key" : undefined;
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
  /** Asked for only when the store wants its region named and didn't say which one it is. */
  region?: string;
}
/** The region has its field: the store asked for it, now or in an earlier try. */
export const wantsRegion = (f: PlaceForm, why?: BackupWhy) => why === "region" || f.region !== undefined;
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
  const region = f.region?.trim();
  return b.address && b.bucket && b.id && b.secret ? { bucket: { ...b, ...(region ? { region } : {}) } } : undefined;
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
  /** What was asked for last is a new passphrase: what ended it is said where it was asked, not over the places. */
  anew?: boolean;
}
export type BackupScreen =
  /** `change`: backups go on meanwhile, so there is a way back to them. */
  | { id: "places" | "folder" | "bucket"; broke?: NonNullable<BackupView["broke"]>; change: boolean }
  | { id: "checking" }
  | { id: "pass" | "status"; broke?: NonNullable<BackupView["broke"]> };

export const brokeKey = (v: BackupView | undefined) => (v?.broke ? JSON.stringify(v.broke) : undefined);

/** Pure: a try that ended opens where it can be put right: its form, or the places. */
export function backupScreen(v: BackupView, ask: BackupAsk = {}): BackupScreen {
  const at = v.backup.at;
  if (at === "checking") return { id: "checking" };
  const broke = v.broke && ask.shut !== brokeKey(v) ? v.broke : undefined;
  if (at === "passphrase") return { id: "pass", ...(broke ? { broke } : {}) };
  if (at !== "off" && !ask.open && broke && ask.anew) return { id: "status", broke };
  if (at !== "off" && !ask.open && !broke) return { id: "status" };
  const kind = broke?.place?.kind;
  const own = broke && (kind === "bucket" || kind === "folder") && fieldOf(broke.why, kind) ? kind : undefined;
  return { id: ask.open ?? own ?? "places", ...(broke ? { broke } : {}), change: at !== "off" };
}
