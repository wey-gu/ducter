// D1220: when each message of theirs to a task is read for what of it holds (holds-ask.ts), and where the
// answer is kept: one `said_read` line in the task's own Log, so a restart, a move and every reader of the
// record (said-so-far.ts) have it, and a run can be replayed. One at a time for a task, oldest first: what
// a message changes is read against the list as it stood. One that can't be read stays as it was, whole and
// holding, and is tried again with the next.
import type { Bodies, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import type { HoldsAsk } from "./holds-ask.ts";
import { OLDER_ROOM, tokensOf, wordId, type SaidWord } from "./said-so-far.ts";

const TRIES = 3;

export interface Holds {
  setAsk(a: HoldsAsk | undefined): void;
  /** Resolves once every message there is of this task was read, or given up on. */
  settled(taskId: string): Promise<void>;
  stop(): void;
}

export function createHolds(o: {
  log: LogStore;
  title: (taskId: string) => string | undefined;
  /** Tasks under way: one from before this whose words no longer fit is read from its start. */
  live: () => string[];
  /** What was said to it, newest first (said-so-far.ts). */
  said: (taskId: string) => SaidWord[];
}): Holds {
  const { log } = o;
  let ask: HoldsAsk | undefined;
  let stopped = false;
  const at = new Map<string, Promise<void>>();
  const again = new Set<string>();
  const tries = new Map<string, number>();

  /** Read before is read again only when it was said again since. */
  const unread = (said: SaidWord[]) => said.filter((w) => !w.note && !w.keep && !w.once && !w.pieces);

  async function readAll(taskId: string) {
    const stream = `task:${taskId}`;
    const given = new Set<string>();
    for (;;) {
      const said = [...o.said(taskId)].reverse();
      const w = unread(said).find((x) => !given.has(wordId(x.text)) && (tries.get(`${taskId} ${wordId(x.text)}`) ?? 0) < TRIES);
      if (!w || !ask || stopped) return;
      const word = wordId(w.text);
      given.add(word);
      const list = said.filter((x) => x !== w && Date.parse(x.at) <= Date.parse(w.at)).flatMap((x) => (x.pieces ?? []).map((p) => ({ word: wordId(x.text), part: p.part, text: p.text, own: x.own })));
      const last = log.read({ stream, kinds: ["report"], beforeSeq: w.seq, limit: 1 }).at(-1)?.body as Bodies["report"] | undefined;
      try {
        const r = await ask({ title: o.title(taskId) ?? "", ...(last ? { last: last.summary } : {}), list, message: { text: w.text, own: w.own } });
        if (stopped) return;
        log.append({ stream, origin: "system", kind: "said_read", body: { taskId, word, at: w.at, ...r } } as never);
      } catch (err) {
        tries.set(`${taskId} ${word}`, (tries.get(`${taskId} ${word}`) ?? 0) + 1);
        console.warn(`[holds] ${taskId}: a message could not be read and stays whole: ${(err as Error).message}`);
      }
    }
  }
  function read(taskId: string): Promise<void> {
    const now = at.get(taskId);
    if (now) return again.add(taskId), now;
    const run = (async () => {
      await null; // never inside the append that brought the message
      do {
        again.delete(taskId);
        await readAll(taskId);
      } while (again.has(taskId) && !stopped);
    })()
      .catch((err) => console.warn(`[holds] ${taskId}: ${(err as Error).message}`))
      .finally(() => at.delete(taskId));
    at.set(taskId, run);
    return run;
  }

  /** Words that weren't read as they came: under way since before this, and more of them than fit. */
  async function catchUp() {
    for (const taskId of o.live()) {
      if (stopped) return;
      if (unread(o.said(taskId)).reduce((n, w) => n + tokensOf(w.text), 0) > OLDER_ROOM / 2) await read(taskId);
    }
  }

  const off = log.subscribe((e: LogEvent) => {
    if (!ask || e.kind !== "task_event") return;
    const b = e.body as Bodies["task_event"];
    if (b.role !== "user" || !b.text?.trim() || b.once) return;
    if (b.from === "user" || (b.from === "partner" && (b.conversation || (b.raw as { answer?: unknown } | undefined)?.answer === true))) void read(b.taskId);
  });

  return {
    setAsk(a) {
      ask = a;
      if (a) void catchUp();
    },
    settled: (taskId) => at.get(taskId) ?? Promise.resolve(),
    stop: () => ((stopped = true), off()),
  };
}
