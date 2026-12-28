// D1220: what the person has said and a task is held to goes into its session once for as long as the
// session remembers it. This is the one place that says whether it still does. A session forgets in two
// ways: it isn't the same one any more (a restart, a drop, a park, a move, another model or agent), or it
// compacted and its agent let the message go. Whenever that isn't certain, it is told again: a second
// copy costs a few thousand tokens, a lost want costs the work.
import type { HarnessId } from "@ducter/protocol";
import { HARNESS_FACTS } from "@ducter/protocol/src/harness-facts.ts";

export interface Told {
  /** The very session it was told in: a resumed one is another object, so it hears it again. */
  session: object;
  /** What went in since, that message included, as the agent counts it. */
  since: number;
  /** What it was told, as the record's keeper marks it: what changed after is said against this. */
  mark: unknown;
}

/** Codex counts a message's UTF-8 bytes over four (research/338); more for one read any other way. */
export const inputTokens = (text: string) => Math.ceil(Buffer.byteLength(text) / 4);

/** Only this much of what an agent says it keeps is relied on: messages of its own making count there too. */
const RELIED = 0.75;

/** Its agent has just compacted: is the message it was told in still there word for word? */
export function stillTold(harness: string, told: Told | undefined): boolean {
  const keeps = HARNESS_FACTS[harness as HarnessId]?.afterCompaction?.value.userTokens ?? 0;
  return !!told && told.since <= keeps * RELIED;
}

/** Its agent has just compacted: are the instructions it was started with, and the brief in them, still there? */
export function stillInstructed(harness: string, startedWith: string | undefined, brief: string | null): boolean {
  if (!HARNESS_FACTS[harness as HarnessId]?.afterCompaction?.value.instructions) return false;
  // A session opened before its brief came (D120) never had it there.
  return !brief?.trim() || !!startedWith?.includes(brief.trim());
}
