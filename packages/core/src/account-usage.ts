// D288: each AI agent's account usage limits, on the home and (D1165) on each of the person's other computers, for a task's context card: read from
// the agent itself (OAR accountUsage, no model call: Claude Code starts once in --safe-mode for
// get_usage, Codex asks its app-server account/rateLimits/read), at most every few minutes, and
// kept current by what running sessions say (a limit hit, Codex's rate-limit updates).
import type { AccountUsage, Allowance } from "@ducter/protocol";
import type { HarnessEvent } from "@ducter/protocol/src/internal.ts";

export type UsageAnswer = { usage?: AccountUsage; why?: "unsupported" | "signed_out" | "unavailable" };

/** `device`: another computer than the home, whose agents are signed in there, often to another account. */
export interface AccountUsageBook {
  /** The last read when fresh enough (or fresh: false), else a new read; one read at a time per agent. */
  get(harness: string, fresh?: boolean, device?: string): Promise<UsageAnswer>;
  /** What a running session said: merged into the last read by window id (a new one is added). */
  seen(harness: string, limits: NonNullable<HarnessEvent["limits"]>, device?: string): void;
  /** D478: what was last read or heard on the home, with no read (the partner's world line). */
  peek(harness: string): UsageAnswer | undefined;
}

/** How long a read stands before the card reads again. */
export const USAGE_FRESH_MS = 5 * 60_000;

export function createAccountUsage(o: { read: (harness: string, device?: string) => Promise<UsageAnswer>; now?: () => number; /** One computer, one key, however it was named ("local": the home). */ deviceKey?: (device: string) => string }): AccountUsageBook {
  const away = (device: string | undefined) => {
    const d = device && (o.deviceKey?.(device) ?? device);
    return d && d !== "local" ? d : undefined;
  };
  const keyOf = (harness: string, device?: string) => (away(device) ? `${away(device)}\u0000${harness}` : harness);
  const now = o.now ?? Date.now;
  const book = new Map<string, { answer: UsageAnswer; at: number }>();
  const reading = new Map<string, Promise<UsageAnswer>>();
  return {
    peek: (harness) => book.get(harness)?.answer,
    async get(harness, fresh, device) {
      const key = keyOf(harness, device);
      const had = book.get(key);
      if (had && !fresh && now() - had.at < USAGE_FRESH_MS) return had.answer;
      const inFlight = reading.get(key);
      if (inFlight) return inFlight;
      const p = o
        .read(harness, away(device))
        .catch((): UsageAnswer => ({ why: "unavailable" }))
        .then((answer) => {
          // A failed read keeps what the sessions said since.
          if (answer.usage || !had?.answer.usage) book.set(key, { answer, at: now() });
          return book.get(key)?.answer ?? answer;
        })
        .finally(() => reading.delete(key));
      reading.set(key, p);
      return p;
    },
    seen(harness, limits, device) {
      const key = keyOf(harness, device);
      const had = book.get(key)?.answer.usage;
      const at = new Date(now()).toISOString();
      const windows = [...(had?.windows ?? [])];
      for (const w of limits.windows) {
        const i = w.id ? windows.findIndex((x) => x.id === w.id) : -1;
        if (i >= 0) windows[i] = { ...windows[i]!, ...w };
        else windows.push(w);
      }
      const usage: AccountUsage = {
        harness,
        ...(had?.plan || limits.plan ? { plan: had?.plan ?? limits.plan } : {}),
        ...(had?.account ? { account: had.account } : {}),
        ...(limits.limited !== undefined ? (limits.limited ? { limited: true } : {}) : had?.limited ? { limited: true } : {}),
        windows,
        at,
      };
      // Seen live is no fresher a read: the time of the last real read stands.
      book.set(key, { answer: { usage }, at: book.get(key)?.at ?? 0 });
    },
  };
}

/**
 * D820 (where.md §21): an account's limit as a device row carries it (`allowance`), from the
 * last read or what a session said: room left against its fullest window, and when that window
 * resets. Never estimated: nothing read, nothing said.
 */
export function allowanceOf(u: AccountUsage | undefined): Allowance | undefined {
  if (!u) return undefined;
  if (!u.windows.length) return u.limited ? { left: 0 } : undefined;
  const full = u.windows.reduce((a, b) => (b.used > a.used ? b : a));
  const left = u.limited ? 0 : Math.max(0, Math.min(1, 1 - full.used));
  return { left, ...(full.resetsAt ? { resetsAt: full.resetsAt } : {}) };
}
