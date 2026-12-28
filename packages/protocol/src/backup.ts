// D1212 (design/backup.md): backups, as the screens see them. One small HTTP door on a running Ducter, like a
// move's (arrive.ts): GET says where backups stand, POST is one verb and answers with the same view. For a paired
// device or this computer itself. Bringing a backup back is the arrival's own door (`/move`), with the same places.
export const BACKUP_PATH = "/backup";

/** What is in the way. The place's name goes in the words; none of them loses anything. */
export type BackupWhy =
  /** Nothing answers there (a bucket). */
  | "unreachable"
  /** The folder isn't there now: a disk that isn't plugged in, a NAS that is off, an app that was taken away. */
  | "not_there"
  | "key_refused"
  | "no_bucket"
  /** The store wants its region named and didn't say which one (when it says, Ducter uses that by itself). */
  | "region"
  | "full"
  /** This computer's clock is more than a few minutes off, and the store refuses its keys for it. */
  | "clock"
  /** The system doesn't let Ducter in: on a Mac the person said no, or hasn't answered on that computer's own screen. */
  | "not_allowed"
  /** Another Ducter's backups are there. They stay as they are. */
  | "another"
  /** Made by a newer Ducter. */
  | "newer"
  /** The passphrase opens none of the backups there (from a backup). */
  | "passphrase"
  /** No backup there (from a backup). */
  | "nothing"
  /** A piece is missing or isn't what was sent. */
  | "damaged"
  /** What was typed isn't an address, a bucket's name or a folder. */
  | "bad_place"
  /** This computer's own disk is full. Never the place's. */
  | "no_space"
  /** Something else, here or there: its words blame neither. */
  | "failed";

/** Whose folder it is, for its picture and name. */
export type DriveApp = "google_drive" | "dropbox" | "onedrive" | "icloud" | "box" | "nutstore" | "synology";

/** A place this computer already has, by its name: pressing it is enough, nobody picks a path. */
export interface PlaceOffer {
  id: string;
  /** drive: a folder an app keeps in sync with the cloud. disk: an external one. share: a NAS or another computer's. */
  kind: "drive" | "disk" | "share";
  /** "Google Drive", "Dropbox", or the disk's own name. */
  name: string;
  app?: DriveApp;
  /** Which account, only when the same app has two here. */
  account?: string;
  /** Bytes free there, when the system knows without asking anyone. */
  free?: number;
}

/** A place that was chosen. */
export interface BackupPlace {
  kind: "drive" | "disk" | "share" | "folder" | "bucket";
  /** As the sentences say it: "Google Drive", "Backup Disk", the folder's or the bucket's name. */
  name: string;
  app?: DriveApp;
  account?: string;
  /** Where exactly, for whoever wants to look: a path, or the bucket's address. Never a key. */
  at: string;
  /** On this computer's own disk: "If you lose one, you lose both." */
  here?: boolean;
}

/** Which place, as a verb says it. */
export type PlacePick =
  /** One of the offers. */
  | { offer: string }
  /** A folder's path on the computer Ducter runs on. */
  | { folder: string }
  /** `secret` goes to that computer's key file and is never in a view again. `region`: only when a store wants one it doesn't say itself. */
  | { bucket: { address: string; bucket: string; id: string; secret: string; region?: string } };

export interface Backed {
  /** ISO. */
  at: string;
  /** What this one added there, in bytes. */
  sent: number;
}
/** How many, and the first few by name. */
export interface Some {
  n: number;
  some: string[];
}
/** A stretch of the Log's entries that couldn't be brought back, and between which moments (ISO) it was. `from` absent: from the beginning. */
export interface Missing {
  entries: number;
  from?: string;
  to: string;
}
/** What isn't as it should be although backups go on. None of it stops one, and none is ever left unsaid. */
export interface Flaws {
  /** Files (or whole folders, with a "/" at the end) Ducter can't read here: a backup has them as they last were, or not at all. */
  skipped?: Some;
  /** Files that went bad in the place and are no longer here either: the older backups are without them. */
  lost?: Some;
  /** ISO, each an earlier backup that isn't there any more, or in which something went bad for good so that it can't come back whole. */
  gone?: string[];
  /** What didn't come back right at the last look, and is looked at again every night: a drive may only be on its way still.
   *  No loss yet. Either it is well again, or after three days it is in `lost` or `gone`. `backups`: ISO, the earlier ones it would cost. */
  again?: { files?: Some; backups?: string[] };
  /** ISO: since then something that was to be forgotten is still in the place, because it can't be deleted there. */
  kept?: string;
}
/** Bytes looked through so far, of all there are (`size` 0: not counted yet). The first one sends most of them; a night's nearly none. */
export interface Going {
  done: number;
  size: number;
}
export interface Trouble {
  why: BackupWhy;
  /** ISO: the first try that failed since the last backup. */
  since: string;
  /** Seven days of tries without one: the row says it louder, and the partner has said it once. */
  long?: boolean;
}

export type Backing =
  | { at: "off"; offers: PlaceOffer[]; /** Turned off: what is there stays. */ left?: { place: BackupPlace; last?: string } }
  /** Looks whether the place takes, keeps and gives back. `asks`: that Mac may be showing its own question about the folder now.
   *  `was`: backups go on there until the new place is good. */
  | { at: "checking"; place: BackupPlace; asks?: boolean; was?: BackupPlace }
  /** Shown once, until `written`. `passphrase` is only in the answer to the device that asked for it: without it (another
   *  device, or Ducter started over) the page offers a new one. `anew`: a new one for backups that already go on. The first backup is under way meanwhile.
   *  `fresh`: `place` is a new place with a key of its own, and nothing has changed yet: until `written`, backups go on to `was`
   *  (absent: they were off). What is there goes on opening with the passphrase it has. `cancel` leaves it at that. */
  | { at: "passphrase"; place: BackupPlace; passphrase?: string; anew?: boolean; fresh?: boolean; was?: BackupPlace }
  /** No backup is there yet. `going` absent: about to start, or waiting for the next try (`trouble`). */
  | { at: "first"; place: BackupPlace; going?: Going; trouble?: Trouble; /** As while off, for a change of place. */ offers?: PlaceOffer[] }
  /** `trouble`: since the last one. `going`: one is being made now. */
  | { at: "on"; place: BackupPlace; last: Backed; going?: Going; trouble?: Trouble; offers?: PlaceOffer[]; flaws?: Flaws };

export interface BackupView {
  backup: Backing;
  /** What ended the last thing asked for here. The next verb starts clean. `place`: the one it was about.
   *  `another` comes with `last` (ISO, the newest there): the page offers `use` again with `beside`. */
  broke?: { why: BackupWhy; place?: BackupPlace; last?: string };
}

export type BackupVerb =
  /** Use this place: the first one, or another instead of the one now. The bucket there is now with a new key: only the key changes.
   *  `beside`: next to another Ducter's backups, in a folder of its own; without `place` it is the one that was just refused as `another`. */
  | { do: "use"; place: PlacePick; beside?: boolean; /** With a new key and a passphrase of its own: nobody who had the old one opens anything there. Everything is sent again. */ fresh?: boolean }
  | { do: "use"; beside: true; place?: undefined }
  /** Not that place after all (while `checking`, or at a `passphrase` that is `fresh`). */
  | { do: "cancel" }
  /** "I've written it down." Any device can say it; not while nobody was ever handed the one that waits (`broke`: `failed`). */
  | { do: "written" }
  /** Another passphrase: the one before opens nothing new. Nothing is sent again. */
  | { do: "new_passphrase" }
  | { do: "now" }
  /** No more backups. What is there stays. */
  | { do: "stop" };
