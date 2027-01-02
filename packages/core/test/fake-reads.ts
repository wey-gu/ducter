import type { Bodies } from "@ducter/protocol";
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { registerTaskTools } from "../../runner/src/tools.ts";
import type { Core } from "../src/core.ts";

// One fake for Ducter's readings of a task's question (D1222, D1282): what a yes does, and nothing about the person's
// words, so only a permission of theirs can let it go. Words about to be kept, or kept before, say all that is offered.
export const reads = (acts: (question: string) => string[]) => async (p: string): Promise<{ text: string }> => {
  if (p.includes("<the_step>")) return { text: '{"allowed":"it","fits":true}' };
  if (p.includes("<the_questions>")) return { text: '{"answers":[1]}' };
  const q = /<question[^>]*>([\s\S]*?)<\/question>/.exec(p)?.[1];
  if (q === undefined) return { text: "{}" };
  return { text: JSON.stringify({ acts: acts(q), kind: "step", handed: null, settled: null, held: null, outside: false, can: "asker", same: null, changed: null, way: null, undo: null, finding: false, theirs: false, limit: false, unread: null, topic: "a step" }) };
};

/** A task's question at its own door (report_to_main): its card, or nothing when it never reached the person. */
export async function askAtDoor(core: Core, taskId: string, q: Partial<Bodies["report"]["questions"][number]>): Promise<Bodies["decision"] | undefined> {
  if (!core.mcp.listed({ role: "task", taskId } as never).includes("report_to_main")) registerTaskTools(core as unknown as CoreApi);
  const from = core.log.head();
  await core.mcp.call({ role: "task", taskId } as never, "report_to_main", { state: "needs_input", summary: "One step left.", evidence: [], questions: [{ id: "q", text: "Do it?", blocking: true, reversible: false, ...q }] });
  await Bun.sleep(5);
  return core.log.read({ kinds: ["decision"], fromSeq: from + 1, limit: 50 }).map((e) => e.body as Bodies["decision"]).find((d) => d.taskId === taskId);
}
