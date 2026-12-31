// D1271: what has happened in a piece of work, as facts in order: its path. Never written to the Log: read from what is there
// (core/src/paths.ts). Names are kinds; the words come from each client's own strings.

export const MILESTONE_KINDS = [
  "begun", // the first change it made
  "pr_up",
  "changes_asked", // somebody asked for changes in the code
  "changes_answered", // the pull request moved on after that
  "checks_failed",
  "checks_passed", // only after they had failed
  "merged",
  "released",
  "item_made", // a thing on its list
  "closer", // more of its goal is met than ever before
  "shown", // pictures or files for the person
  "answered", // the person answered its question
  "outside", // Ducter's own act somewhere else: sent, changed, deleted, called, or paid by the person's own tap
  "done", // it says it is done
] as const;
export type MilestoneKind = (typeof MILESTONE_KINDS)[number];

export interface MilestoneAbout {
  what: "task" | "pr" | "item" | "goal" | "file" | "question" | "act";
  /** The task, owner/repo#n, the thing on the list, the media, the decision, the call. */
  ref: string;
  /** Its own name where it has one: the thing, the file, the question, the app it was done in. */
  name?: string;
  /** changes_asked: who asked. */
  by?: string;
  /** released: in which release. */
  tag?: string;
  url?: string;
  /** closer: how much of how much; shown: how many. */
  n?: number;
  of?: number;
  /** outside: what was done there. */
  did?: "sent" | "changed" | "deleted" | "called" | "paid";
}

export interface Milestone {
  kind: MilestoneKind;
  /** When it happened. A list is read a while after its things were made, so this can be before the time of a milestone that came earlier: show them by `at` (byTime). */
  at: string;
  /** The line of the Log it stands on. */
  seq: number;
  taskId: string;
  about: MilestoneAbout;
}

export const byTime = (path: readonly Milestone[]): Milestone[] => [...path].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.seq - b.seq));

/** What a task under way says it is doing: the last sentence it wrote. */
export interface PathNow {
  taskId: string;
  text: string;
  at: string;
}

/**
 * One path's news for a window that looks at it. A path only ever grows, so after the first (`whole`) come just the new
 * milestones; `now` when that changed (null: nothing is said to be under way).
 */
export interface PathChange {
  id: string;
  whole?: true;
  add?: Milestone[];
  now?: PathNow | null;
}

/** At most this many paths, and tasks in one, are looked at by one window. */
export const PATHS_MAX = 80;
export const PATH_TASKS_MAX = 60;
