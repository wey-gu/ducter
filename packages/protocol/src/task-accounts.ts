// D1218 (issue #972): 用它做事 / Use it for tasks, per computer. One place says whether an agent
// may do tasks on a computer (`tasksOn`), read by every door that picks an agent (core's blockOf,
// the runner, the clients), and one place says what a change to it means (`patchTaskAccount`): the
// home merges with it, a client only to show the change at once.
import { accountKey } from "./harnesses.ts";

/** One account's switch, as Settings.taskAccounts keeps it (keyed by accountKey). */
export interface TaskAccount {
  /** Every computer's value where `on` doesn't name one: also a computer added later. */
  enabled: boolean;
  /**
   * Explicit opt-in for harnesses marked `noWebTasks` (D416/D241): allow this agent to take
   * browser/web tasks even though OAR cannot exclude the user's own config/MCP/skills for the
   * session (or cannot deny individual tools). Off (absent) by default so D241's isolation
   * boundary stays intact unless the user deliberately opts in.
   */
  web?: boolean;
  /** D1218: the computers that differ from `enabled`, by device id ("local" the home). */
  on?: Record<string, boolean>;
}

/**
 * A change to one account. `on`: these computers only (a computer's card). `enabled`: every
 * computer. An older client sends only `enabled`, and some send every account's as they read it, so
 * `enabled` as it already stands changes nothing; `everywhere` says it is meant for every computer
 * even then (the partner's list, when some computers differ).
 */
export interface TaskAccountPatch {
  enabled?: boolean;
  web?: boolean;
  on?: Record<string, boolean>;
  everywhere?: true;
}

export type TaskAccounts = Readonly<Record<string, TaskAccount | undefined>>;

/** The id Use it for tasks knows a computer by ("local" the home). */
export const tasksDevice = (c: { id: string; home?: boolean }): string => (c.home ? "local" : c.id);

/** One account's own switch on a computer. */
export const switchedOn = (a: TaskAccount | undefined, device: string): boolean => (a?.on && Object.hasOwn(a.on, device) ? a.on[device]! : (a?.enabled ?? true));

/** Whether this agent (on this account) may do tasks on this computer ("local" the home): the agent's own switch, and an extra account's (D820). */
export function tasksOn(accounts: TaskAccounts | undefined, harness: string, slot: number | undefined, device: string): boolean {
  return switchedOn(accounts?.[harness], device) && (!slot || slot < 2 || switchedOn(accounts?.[accountKey(harness, slot)], device));
}

/** `on` as kept: device ids and booleans, nothing else. */
export function cleanOn(raw: unknown): Record<string, boolean> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rows = Object.entries(raw as Record<string, unknown>).filter((x): x is [string, boolean] => /^[A-Za-z0-9][\w.-]{0,63}$/.test(x[0]) && typeof x[1] === "boolean");
  return rows.length ? Object.fromEntries(rows) : undefined;
}

/**
 * The account after a change. computers: the ones that run tasks now ("local" and the workers'
 * ids), when known: a computer that is gone is forgotten, and when every computer says the same,
 * that is the one value for all (so with one computer its card's switch is the whole switch).
 */
export function patchTaskAccount(prev: TaskAccount | undefined, patch: TaskAccountPatch, computers?: readonly string[]): TaskAccount {
  let enabled = prev?.enabled ?? true;
  let on: Record<string, boolean> = { ...prev?.on };
  if (typeof patch.enabled === "boolean") {
    if (patch.everywhere || patch.enabled !== enabled) on = {};
    enabled = patch.enabled;
  }
  Object.assign(on, cleanOn(patch.on));
  const keep = (d: string) => on[d] !== enabled && (!computers || computers.includes(d));
  on = Object.fromEntries(Object.entries(on).filter(([d]) => keep(d)));
  if (computers?.length && computers.every((d) => on[d] === !enabled)) (enabled = !enabled), (on = {});
  const web = typeof patch.web === "boolean" ? patch.web : prev?.web === true;
  return { enabled, ...(web ? { web: true } : {}), ...(Object.keys(on).length ? { on } : {}) };
}

/** Where an agent may do tasks, among the computers it is ready on: said when it is only some. */
export function tasksWhere(accounts: TaskAccounts | undefined, harness: string, slot: number | undefined, ready: readonly string[]): { on: string[]; off: string[] } {
  const on = ready.filter((d) => tasksOn(accounts, harness, slot, d));
  return { on, off: ready.filter((d) => !on.includes(d)) };
}
