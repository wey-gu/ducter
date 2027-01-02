// D341: 待办来源 / To-do sources. One adapter per outside app: GitHub and Obsidian now, Jira and a
// company's own tracker later (design/task-sources.md §8). An adapter only reads its app and does
// the one write it is asked for; the gate (who allowed it), the Log and the bindings are the
// service's (index.ts), so a new app never decides consent by itself.
import type { SourceItem, SourceKind, SourceOp, SourceView } from "@ducter/protocol";

export interface AdapterStatus {
  state: SourceView["state"];
  /** github: the login; obsidian: the vault's name. */
  account?: string;
  error?: string;
}

export interface Totals {
  open: number;
  atLeast?: boolean;
  review?: number;
  /** D357: the newest few PRs waiting for the person's review (review: true). */
  reviewItems?: SourceItem[];
  /** D357: the newest few assigned ones that mention the person. */
  mentioned?: SourceItem[];
}

export interface BrowseOpts {
  /** 1-based; BROWSE_PAGE a page. */
  page: number;
  query?: string;
  /** github: one repository ("owner/repo"). */
  where?: string;
  /** github: a label. */
  tag?: string;
  /** github: the PRs waiting for the person's review instead of what is assigned. */
  review?: boolean;
}

/** D357: the app asked to slow down (GitHub's rate limit). */
export class RateLimited extends Error {
  override name = "RateLimited";
}

export interface WriteResult {
  ok: boolean;
  /** Nobody knows whether it is there: no clear answer came, now or the last time (then nothing was written now). */
  unsure?: true;
  /** What the app gave back (a comment's address). */
  link?: string;
  /** A short reason in English (Details only), or one of the known refusals below. */
  error?: string;
  /**
   * busy      the file changed while it was being written (someone is editing it): try later
   * repeats   an Obsidian Tasks 🔁 line: the person ticks it in Obsidian (the plugin makes the next one)
   * changed   the line isn't what was bound any more (ticked, edited or moved by hand)
   * offline   the file isn't on this computer right now (iCloud kept it in the cloud)
   */
  refused?: "busy" | "repeats" | "changed" | "offline";
}

export interface SourceAdapter {
  readonly kind: SourceKind;
  /** Can it read now, and as whom. Cheap; called on every look. */
  status(): Promise<AdapterStatus>;
  /** Open items in scope, newest first. */
  list(): Promise<SourceItem[]>;
  /**
   * How many are open in scope when list() reads only the recent ones (GitHub: a page of 50 of
   * maybe hundreds). atLeast: only a lower bound is known. review: PRs waiting for the person's review.
   * Absent: list() is all of them.
   */
  total?(): Promise<Totals>;
  /**
   * D357: a page of the open ones beyond list() (GitHub: its pages, or its search when there is a
   * query, a repository, a label scope or the review requests). Absent: list() is all of them and
   * the service pages it itself.
   */
  browse?(o: BrowseOpts): Promise<{ items: SourceItem[]; more: boolean }>;
  /**
   * D359: every open one in scope, up to max, for the sort (GitHub: its list's pages of 100). more:
   * there are more than max. Absent: list() is all of them.
   */
  all?(max: number): Promise<{ items: SourceItem[]; more: boolean }>;
  /** D359: a PR's diff for the pre-read (GitHub only), cut long. */
  diff?(ref: string): Promise<{ text: string; cut: boolean }>;
  /** D385: a PR's checks for review together (GitHub only); undefined when none are known. */
  checks?(ref: string): Promise<{ state: "passed" | "failed" | "running"; failed?: number } | undefined>;
  /** One item by its ref, closed ones too; undefined when it is gone (deleted, the line removed). */
  get(ref: string): Promise<SourceItem | undefined>;
  /** What it can write. */
  readonly ops: readonly SourceOp[];
  /** One write. comment carries text. Never more than asked: no other line, field or label. */
  write(ref: string, op: SourceOp, text?: string): Promise<WriteResult>;
}

/** The comment's last line, so whoever reads the issue knows an AI wrote it for the person. */
export const SIGNATURE = "\n\n<sub>Written with Ducter</sub>";
