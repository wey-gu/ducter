// D1211 (design/box.md "Arriving, and leaving"): one small HTTP door for both ends of a move, the same on a
// running Ducter and on the stand-in that takes its port while it may not run (move-away.ts), so a page
// keeps one code path through every stop and start. GET says where this folder stands; POST is one verb.
// Both are for a paired device or this computer itself, never a stranger, never another site's page.
export const MOVE_PATH = "/move";

/** What ended the last try. Nothing is lost in any of them; the words say so first. */
export type MoveBroke = "wrong_code" | "unreachable" | "broke_off" | "damaged" | "no_space" | "older" | "expired" | "passphrase" | "not_home_network" | "other_runs" | "tasks_lent" | "failed";

/** Something to sign in to again, from the bundle's own list. */
export interface MoveRedo {
  /** An agent's id, "github" or "mem": the page opens that sign-in. */
  id: string;
  name: string;
}
export interface MoveCopy {
  /** The file's name in this Ducter's folder, never a path. */
  name: string;
  bytes: number;
  at: string;
}

/** The new computer. */
export type Arriving =
  /** Nothing has been said to this Ducter yet. `fresh`: the person chose to start here (and may still change that). */
  | { at: "choose"; fresh?: boolean; copies: MoveCopy[] }
  /** `code` lasts until `until`, then a new one is here by itself. */
  | { at: "waiting"; address: string; code: string; until: string }
  /** The old one proved the code and is bringing its work to a stopping point. */
  | { at: "connected" }
  | { at: "receiving"; got: number; size: number }
  | { at: "checking" }
  /** All here and checked. `copy`: from a backup file, so only the person can say the other one is gone. */
  | { at: "received"; from: string; asOf: string; entries: number; copy?: boolean }
  /** It starts as the moved Ducter: the port is quiet for a moment. */
  | { at: "starting" }
  /** The moved Ducter runs here. Until the person closes it. */
  | { at: "arrived"; from: string; entries: number; redo: MoveRedo[] };

/** The old computer. */
export type Leaving =
  | { at: "idle" }
  | { at: "finishing"; running: string[] }
  | { at: "packing" }
  | { at: "sending"; sent: number; size: number }
  | { at: "checking" }
  /** Stopped, and not let go: send it again, or stay. */
  | { at: "held" }
  /** Let go. `taken`: the new one said it runs. `code`: to type there while it hasn't. */
  | { at: "gone"; address?: string; taken: boolean; code?: string; since: string };

export interface MoveView {
  /** Where the asked one stands; exactly one of the two. */
  arriving?: Arriving;
  leaving?: Leaving;
  broke?: { why: MoveBroke; need?: number; free?: number; /** no_space: the room is missing on this computer (the old one, to pack), not on the other. */ here?: boolean; version?: string; address?: string; tasks?: string[] };
}

export type MoveVerb =
  // The new computer.
  | { do: "fresh" }
  | { do: "choose" }
  /** `address`: the one this page was opened by, which is the one the old computer types. */
  | { do: "wait"; address: string; /** Say exactly this one, also when only this computer can open it (the command line's own `--at`, `--host`). */ exact?: boolean }
  | { do: "copy"; name: string; passphrase: string }
  /** The release, typed by hand. */
  | { do: "let_in"; code: string }
  | { do: "close" }
  // The old computer.
  | { do: "go"; address: string; code: string }
  /** Tasks still going after the wait: stop them where they are. */
  | { do: "go_now" }
  /** Before it let go: stay here. */
  | { do: "stay" }
  // Either: the person's own word that the other one never runs again. Refused while it answers.
  | { do: "other_gone" };
