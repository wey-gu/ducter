// D1120, D1222: was this pull request reviewed? By record: another task than the one that wrote it says,
// in its own words, that it reviewed the commit the pull request has now. Whether that review passed is
// meaning, so a model reads it (ready-go.ts's readyJudge). One answer for the three places that rest on
// it: an Auto's reviewed pull requests leaving draft (D1120), a covered step (ask-gate.ts), and
// finishing a reviewed pull request (pr-finish.ts).
import type { Bodies, HandoffBody, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { prNumbersIn } from "./decisions.ts";

/** Someone put it on hold: theirs to lift, so the person is asked. */
export const HOLD = /(^|\/)hold$/i;

const sayReport = (b: Bodies["report"]) => [b.summary, ...b.questions.map((q) => q.text), ...(b.evidence ?? []).map((e) => `${e.label} ${e.ref}`), ...(b.ui ?? []).map((u) => JSON.stringify(u))].join("\n");
const say = (e: LogEvent) => (e.kind === "report" ? sayReport(e.body as Bodies["report"]) : (e.body as Bodies["checkpoint"]).text);
const taskOf = (e: LogEvent) => e.stream.slice("task:".length);

/** What a task said about pull request n, latest six. */
export function wordsOnPr(o: { log: LogStore; handoffs: () => HandoffBody[] }, taskId: string, n: string, now?: Bodies["report"]): string[] {
  const past = o.log.read({ stream: `task:${taskId}`, fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: ["report", "checkpoint"] }).map(say);
  // A task that was handed only this PR needn't name it each time.
  const only = o.handoffs().filter((h) => h.taskId === taskId).every((h) => h.item.ref.endsWith(`#${n}`));
  return [...past, ...(now ? [sayReport(now)] : [])].filter((x) => only || prNumbersIn(x).includes(n)).slice(-6);
}

export interface Reviewed {
  /** The task whose review it is. */
  by: string;
  reviews: string[];
}

/**
 * The latest review of `pr` at `head` by a task that didn't write it: a task that names the pull request
 * and that commit, and is neither the first to have spoken of the pull request nor the one whose branch
 * it is. Undefined: none by record. `now`: the report being sent, not in the Log yet.
 */
export function reviewOf(o: { log: LogStore; handoffs: () => HandoffBody[]; branchOf: (taskId: string) => string | undefined }, pr: string, head: string, branch: string | undefined, now?: Bodies["report"]): Reviewed | undefined {
  const m = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(pr);
  if (!m || !/^[0-9a-f]{40}$/.test(head)) return undefined;
  const n = m[3]!;
  const spoke = o.log.read({ kinds: ["report", "checkpoint"], text: n, limit: 5000 }).filter((e) => prNumbersIn(say(e)).includes(n));
  const first = spoke[0] ? taskOf(spoke[0]) : undefined;
  const named = [...new Set([...spoke.filter((e) => say(e).toLowerCase().includes(head.slice(0, 7))).map(taskOf), ...(now && sayReport(now).toLowerCase().includes(head.slice(0, 7)) ? [now.taskId] : [])])];
  const by = named.filter((id) => id !== first && !(branch && o.branchOf(id) === branch)).at(-1);
  if (!by) return undefined;
  const reviews = wordsOnPr(o, by, n, now?.taskId === by ? now : undefined);
  return reviews.length ? { by, reviews } : undefined;
}
