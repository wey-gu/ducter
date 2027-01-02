// D1146 (design/carry.md): what a computer does when a task leaves it or comes to it. One worker op
// ("carry"), so an older worker answers "unknown op" to all of it and the task moves as it used to.
import { homedir } from "node:os";
import { join } from "node:path";
import type { Place } from "@ducter/protocol";
import { accountHome } from "@ducter/protocol/src/accounts.ts";
import { putSession, takeSession, type TakenSession } from "./carry.ts";
import { leftWork, lookFiles, openWork, putFiles, putWork, takeFiles, takeWork, type FilesLook, type FilesTaken, type WorkTaken } from "./carry-work.ts";

interface Acts {
  /** Whether it can at all (an older worker can't), and whether its agents' own session files are there. */
  can: [{}, { ok: true; sessions: boolean }];
  session_take: [{ harness: string; sessionId: string; account?: number }, TakenSession | { why: "none" | "big" }];
  session_put: [{ harness: string; sessionId: string; account?: number; cwd: string; taken?: TakenSession; lines?: string[] }, ReturnType<typeof putSession>];
  work_look: [{ place: Place }, { files: number }];
  work_take: [{ place: Place; taskId: string; base: string }, WorkTaken];
  work_put: [{ place: Place; taskId: string; sha: string; head: string; bundle: string }, Awaited<ReturnType<typeof putWork>>];
  work_left: [{ place: Place; taskId: string; sha: string }, boolean];
  /** D1315: what files_take would take and leave, without packing anything. */
  files_look: [{ taskId: string }, FilesLook];
  files_take: [{ taskId: string }, FilesTaken];
  files_put: [{ taskId: string; tar: string }, Awaited<ReturnType<typeof putFiles>>];
}
export type CarryAct = keyof Acts;
export type CarryCall = <A extends CarryAct>(act: A, args: Acts[A][0]) => Promise<Acts[A][1]>;

export interface CarryHostOptions {
  dataDir: string;
  sessions: boolean;
  homeOf?: (harness: string, account?: number) => string | undefined;
  env?: Record<string, string | undefined>;
  home?: string;
}

export function carryHost(o: CarryHostOptions): CarryCall {
  const homeOf = (h: string, n?: number) => o.homeOf?.(h, n) ?? accountHome(o.dataDir, h, n, o.env ?? process.env, o.home ?? homedir());
  const scratch = (id: string) => {
    if (!/^[\w-]+$/.test(id)) throw new Error("not a task id");
    return join(o.dataDir, "scratch", id);
  };
  const acts: { [A in CarryAct]: (a: Acts[A][0]) => Acts[A][1] | Promise<Acts[A][1]> } = {
    can: () => ({ ok: true, sessions: o.sessions }),
    session_take: (a) => {
      const home = o.sessions ? homeOf(a.harness, a.account) : undefined;
      return home ? takeSession({ harness: a.harness, home, sessionId: a.sessionId }) : { why: "none" };
    },
    session_put: (a) => {
      const home = o.sessions ? homeOf(a.harness, a.account) : undefined;
      return home ? putSession({ harness: a.harness, home, sessionId: a.sessionId, cwd: a.cwd, ...(a.taken ? { taken: a.taken } : {}), ...(a.lines ? { lines: a.lines } : {}) }) : { ok: false, why: "its sessions aren't kept there" };
    },
    work_look: (a) => openWork(a.place),
    work_take: takeWork,
    work_put: putWork,
    work_left: leftWork,
    files_look: (a) => lookFiles(scratch(a.taskId)),
    files_take: (a) => takeFiles(scratch(a.taskId)),
    files_put: (a) => putFiles(scratch(a.taskId), a.tar),
  };
  return async (act, args) => {
    const run = Object.hasOwn(acts, act) ? acts[act] : undefined;
    if (!run) throw new Error(`unknown op carry ${act}`);
    return run(args as never) as never;
  };
}
