// D1319: a working task's steps go only to a page that shows them. What each step says is most of what
// a home sends; a page on the conversation alone shows none of it.
import type { Bodies, LogEvent } from "./index.ts";

/** The task this event is a plain step of: a tool's run or the agent's words. Everything else of a task
 *  (its state, its reports, what was said to it, which browser it is in) goes to every page. */
export function stepOf(e: LogEvent): string | undefined {
  if (e.kind !== "task_event") return undefined;
  const b = e.body as Bodies["task_event"];
  return b.role === "tool" || b.role === "assistant" ? b.taskId : undefined;
}

/** What one page shows, and the newest step of each task it wasn't sent. */
export class StepsFor {
  private only?: Set<string>;
  private held = new Map<string, LogEvent>();

  /** True: this step isn't for the page now. It is remembered as its task's newest. */
  holds(e: LogEvent): boolean {
    const id = this.only && stepOf(e);
    if (!id || this.only!.has(id)) return false;
    this.held.set(id, e);
    return true;
  }

  /** What the page shows from now on (absent: every task). Returns the newest step of each task that
   *  comes into view and whose steps weren't all sent, oldest first. */
  show(tasks?: readonly string[]): LogEvent[] {
    this.only = tasks && new Set(tasks.filter((x) => typeof x === "string"));
    const back: LogEvent[] = [];
    for (const [id, e] of this.held) if (!this.only || this.only.has(id)) back.push(e), this.held.delete(id);
    return back.sort((a, b) => a.seq - b.seq);
  }
}
