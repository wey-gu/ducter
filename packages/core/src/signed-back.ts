// D1206: an agent's sign-in that ran out and came back. What stopped on it carries on by itself: the person
// signs in once and never goes round tapping Try again. Only on a reading that changed from signed out
// to signed in: an agent that says it is signed in while its provider refuses it would start again for
// nothing, so there the card's Try again stands.
import type { CantStart, TaskCard } from "@ducter/protocol";

/** Stopped longer ago than this, it is left to its card: old work never starts up as a surprise. */
export const BACK_WITHIN_MS = 3 * 24 * 3_600_000;

type Row = { device: string; harness: string; loggedIn: boolean };
type Stopped = TaskCard & { cant: CantStart };

export function createSignedBack(o: {
  /** The tasks as they stand, each with when it stopped (ms). */
  tasks: () => { card: TaskCard; at: number }[];
  /** One computer, one key, however it is named. */
  deviceKey: (device: string) => string;
  /** Carry it on: its session resumed, or its start again when it never ran. */
  goOn: (card: Stopped) => Promise<unknown>;
  /** The Autos and routines spaced out by a sign-in look again now. */
  rounds: () => void;
  now: () => number;
}) {
  const key = (device: string, harness: string) => `${o.deviceKey(device || "local")}|${harness}`;
  const stopped = () =>
    o.tasks().filter((t): t is { card: Stopped; at: number } => t.card.attention === "failed" && t.card.cant?.why === "signed_out" && !!t.card.cant.harness && o.now() - t.at < BACK_WITHIN_MS);
  // Signed in while Ducter was off: what had stopped is tried once at the first reading.
  const out = new Set(stopped().map(({ card }) => key(card.cant.device ?? "local", card.cant.harness!)));
  return {
    /** A fresh reading of who is signed in where. */
    async read(rows: Row[]): Promise<void> {
      const back = new Set<string>();
      for (const r of rows) {
        const k = key(r.device, r.harness);
        if (!r.loggedIn) out.add(k);
        else if (out.delete(k)) back.add(k);
      }
      if (!back.size) return;
      for (const { card } of stopped()) {
        if (!back.has(key(card.cant.device ?? "local", card.cant.harness!))) continue;
        await o.goOn(card).catch((err) => console.warn(`[sign-in] ${card.taskId} couldn't carry on: ${(err as Error).message}`));
      }
      o.rounds(); // after them: a round at work again is its slot's run (D947)
    },
  };
}
