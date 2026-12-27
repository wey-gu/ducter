// What a run leaves behind, the same from every arm. The score is read from this alone.
import type { Made } from "./job.ts";

/** Who a model call was for: the one doing the work, Ducter's partner, or one of Ducter's own quick looks. */
export type Role = "maker" | "partner" | "look";

export interface Trace {
  arm: string;
  job: string;
  model: string;
  /** All times are ms since the opening was said. */
  said: { step: string; at: number; text: string; /** Its moment never came: said at rest instead. */ late?: true }[];
  /** Everything put before a maker, as sent. `read`: its agent echoed it, or first acted on it. */
  sent: { at: number; maker: string; text: string; read?: number }[];
  /** What another agent wrote to a maker (a brief, a message), as the Log keeps it. None in a plain session. */
  written: { at: number; maker: string; text: string }[];
  /** What the person could read. */
  heard: { at: number; by: "maker" | "partner"; text: string }[];
  /** Cards that asked the person. */
  cards: { at: number; text: string }[];
  /** How often the person had to say "your call". */
  nudges: number;
  makers: number;
  compactions: number;
  /** The most a maker's context held. */
  peak: number;
  /** Tokens of every session, by whom it was for. `input` leaves out what was read from or written to a cache. */
  used: Record<Role, { input: number; output: number; cacheRead: number; cacheWrite: number }>;
  /** Each finished use of a tool by a maker: `ms` is all the time since the thing it did before. */
  tools: { at: number; ms: number; maker: string; name: string; what: string; /** What it was told when it didn't go through. */ refused?: string }[];
  /** The work at each rest, built afresh from a copy: how many steps had been said by then. */
  looks: { at: number; steps: number; made: Made }[];
  /** Between rests, each time a file changed: what was still missing, in the person's folder and where the work was furthest. */
  glimpses: { at: number; steps: number; folder: string[]; best: string[] }[];
  /** When everything was stopped, and when it was there again. */
  stops: { at: number; back: number }[];
  ms: number;
  /** Why it ended early. */
  stopped?: string;
}

export const emptyTrace = (arm: string, model: string, job = "trips"): Trace => ({
  arm, job, model, said: [], sent: [], written: [], heard: [], cards: [], nudges: 0, makers: 0, compactions: 0, peak: 0, tools: [], looks: [], glimpses: [], stops: [], ms: 0,
  used: { maker: zero(), partner: zero(), look: zero() },
});
const zero = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
