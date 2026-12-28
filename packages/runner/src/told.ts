// D1220: what the person has said and a task is held to goes into its session once for as long as the
// session remembers it. This is the one place that says whether it still does, for the record and for the
// brief. All of it hangs on the one session object: about any other (a restart, a drop, a park, a move,
// another model or agent) nothing is known, so a way into a session that tells this place nothing can only
// make it say a thing again. Within one, it is forgotten when the agent compacted and let it go, when an
// input may not have arrived, and when the conversation was emptied. Whenever that isn't certain, it is
// told again: a second copy costs a few thousand tokens, a lost want costs the work.
import { createHash } from "node:crypto";
import type { HarnessId } from "@ducter/protocol";
import { HARNESS_FACTS } from "@ducter/protocol/src/harness-facts.ts";

/** Codex counts a message's UTF-8 bytes over four (research/338); more for one read any other way. */
export const inputTokens = (text: string) => Math.ceil(Buffer.byteLength(text) / 4);

/** Only this much of what an agent says it keeps is relied on: messages of its own making count there too. */
const RELIED = 0.75;

/** Words that empty the conversation of an agent that takes slash commands (Claude Code's /clear and its other names; /rewind goes back). */
export const empties = (harness: string, text: string) => harness === "claude-code" && /^\s*\/(clear|new|reset|rewind)(\s|$)/i.test(text);

const named = (brief: string) => createHash("sha256").update(brief.trim()).digest("hex").slice(0, 16);

export class Memory {
  private session?: object;
  /** The brief its instructions hold, by its hash. */
  private brief?: string;
  /** The list, as its keeper marks it, and how much went in since (it included). */
  private list?: { mark: unknown; since: number };
  /** The brief, said in a message. */
  private said?: { brief: string; since: number };
  /** The last size of its context. */
  private size?: number;

  /** A session opened, or resumed in a new process, with these instructions. */
  opened(session: object, instructions: string | undefined, brief: string | null) {
    this.take(session, brief?.trim() && instructions?.includes(brief.trim()) ? named(brief) : undefined);
  }
  /** The same process taken up again by another home: `kept` is what the one that opened it noted down (`note`). */
  attached(session: object, kept: string | undefined) {
    this.take(session, kept);
  }
  /** For the home after this one: which brief this session's instructions hold. */
  note(): string | undefined {
    return this.brief;
  }
  private take(session: object, brief: string | undefined) {
    this.session = session;
    this.brief = brief;
    this.list = this.said = this.size = undefined;
  }

  /** What it was given, if this session surely has it still: what changed after is said against this. */
  has(session: object): { mark: unknown } | undefined {
    return this.session === session ? this.list : undefined;
  }
  /** The list, or what is new of it, goes in with the next input. */
  tell(session: object, mark: unknown) {
    if (this.session !== session) this.take(session, undefined);
    this.list = { mark, since: this.list?.since ?? 0 };
  }
  tellBrief(session: object, brief: string) {
    if (this.session === session) this.said = { brief: named(brief), since: 0 };
  }
  /** Every input counts: it is what pushes older ones out at a compaction. */
  input(session: object, text: string) {
    if (this.session !== session) return;
    for (const x of [this.list, this.said]) if (x) x.since += inputTokens(text);
  }

  /** An input may not have arrived, or the conversation is empty now: its messages can't be relied on. */
  unsure(session: object | undefined) {
    if (session && this.session === session) this.list = this.said = undefined;
  }
  /** Its context's size: one that shrank by half with no compaction said has lost something. True: it has. */
  reads(session: object, tokens: number): boolean {
    if (this.session !== session) return false;
    const was = this.size;
    this.size = tokens;
    if (was === undefined || tokens * 2 > was) return false;
    this.unsure(session);
    return true;
  }
  compacted(session: object | undefined, harness: string) {
    if (this.session !== session) return;
    this.size = undefined;
    const f = HARNESS_FACTS[harness as HarnessId]?.afterCompaction?.value;
    const relied = (f?.userTokens ?? 0) * RELIED;
    if (this.list && this.list.since > relied) this.list = undefined;
    if (this.said && this.said.since > relied) this.said = undefined;
    if (!f?.instructions) this.brief = undefined;
  }

  /** Is this brief surely in front of it: in its instructions, or in a message it still has? */
  hasBrief(session: object | undefined, brief: string | null): boolean {
    if (!brief?.trim()) return true;
    return !!session && this.session === session && (this.brief === named(brief) || this.said?.brief === named(brief));
  }
}
