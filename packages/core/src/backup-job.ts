// D1212: everything a backup does with a place happens in a process of its own (`ducter backup job`), so nothing there
// can hold Ducter up: not a disk that hangs, not a Mac waiting for its person's answer, not a gigabyte of search to
// make. What to do comes in on its stdin, with its secrets (never an argument, never the environment); how it goes
// comes back as lines. It ends when the Ducter that started it does.
import { setPriority } from "node:os";
import type { PlacePick } from "@ducter/protocol/src/backup.ts";
import { bringBack, type BringInput, type Brought, type FoundAt, lookBack, type Looked } from "./backup-back.ts";
import { type EngineOpts, newLock, runBackup, type RunResult, settlePlace, type SetUp, setUpBackup } from "./backup-home.ts";

export type Job =
  | { do: "run" }
  | { do: "use"; pick: PlacePick; beside?: boolean; fresh?: boolean }
  | { do: "relock" }
  /** key.json as it has to be now that a new passphrase is written down. */
  | { do: "settle" }
  | { do: "look"; pick: PlacePick; passphrase: string }
  | { do: "bring"; at: FoundAt; passphrase: string; id: string; move?: BringInput["move"] };
export interface JobEnd {
  run: RunResult;
  use: SetUp;
  relock: Awaited<ReturnType<typeof newLock>>;
  settle: { ok: boolean };
  look: Looked;
  bring: Brought;
}
export interface Step {
  done: number;
  size: number;
  checking?: boolean;
  /** Nothing new to show, only that it is at it: `done` and `size` say nothing. */
  alive?: boolean;
}

export async function doJob<J extends Job>(dataDir: string, job: J, said: (s: Step) => void, o: EngineOpts = {}): Promise<JobEnd[J["do"]]> {
  o = { ...o, alive: () => said({ done: 0, size: 0, alive: true }) };
  const end = async (): Promise<JobEnd[Job["do"]]> => {
    const j: Job = job;
    switch (j.do) {
      case "run":
        return runBackup(dataDir, { ...o, said: (done, size) => said({ done, size }) });
      case "use":
        return setUpBackup(dataDir, j.pick, { ...o, ...(j.beside ? { beside: true } : {}), ...(j.fresh ? { fresh: true } : {}) });
      case "relock":
        return newLock(dataDir, o);
      case "settle":
        return settlePlace(dataDir, o).then(
          () => ({ ok: true }),
          () => ({ ok: false }), // the next night does it
        );
      case "look":
        return lookBack(dataDir, j.pick, j.passphrase, o);
      case "bring":
        return bringBack({ store: { tries: 12 }, ...o, dataDir, at: j.at, passphrase: j.passphrase, id: j.id, ...(j.move ? { move: j.move } : {}), said: (done, size, checking) => said({ done, size, ...(checking ? { checking } : {}) }) });
    }
  };
  return (await end()) as JobEnd[J["do"]];
}

/** This process is one job, from beginning to end. */
export async function serveJob(dataDir: string, o: EngineOpts = {}): Promise<number> {
  const parent = process.ppid;
  setInterval(() => process.ppid !== parent && process.exit(3), 1000).unref();
  const job = JSON.parse(await Bun.stdin.text()) as Job;
  if (job.do === "run")
    try {
      setPriority(10); // whatever the person does on this computer goes first
    } catch {}
  let last = 0;
  let lived = 0;
  const say = (x: object) => void process.stdout.write(`${JSON.stringify(x)}\n`);
  const end = await doJob(
    dataDir,
    job,
    (step) => {
      if (step.alive) return void (Date.now() - lived > 5000 && ((lived = Date.now()), say({ step })));
      if (Date.now() - last < 250 && !step.checking) return;
      last = Date.now();
      say({ step });
    },
    o,
  );
  say({ end });
  return 0;
}

export interface Running<J extends Job> {
  /** Undefined: it ended without a word (killed, or it fell over). */
  end: Promise<JobEnd[J["do"]] | undefined>;
  kill(): void;
}
export type StartJob = <J extends Job>(dataDir: string, job: J, said: (s: Step) => void) => Running<J>;

/** `self`: how this program is started again. Without it (a test), the job is done right here. */
export function jobStarter(self: string[], o: EngineOpts & { env?: Record<string, string | undefined> } = {}): StartJob {
  return (dataDir, job, said) => {
    if (!self.length) {
      let dead = false;
      const end = doJob(dataDir, job, (s) => !dead && said(s), { share: 1, ...o }).catch(() => undefined);
      return { end: end.then((r) => (dead ? undefined : r)), kill: () => void (dead = true) };
    }
    const { DUCTER_PARENT_PID: _, ...env } = o.env ?? process.env;
    const p = Bun.spawn([...self, "backup", "job", "--data-dir", dataDir], { stdin: new Blob([JSON.stringify(job)]), stdout: "pipe", stderr: "pipe", env });
    const lines = async (from: ReadableStream<Uint8Array>, each: (line: string) => void) => {
      let rest = "";
      const text = new TextDecoder();
      for await (const b of from) {
        const all = (rest + text.decode(b, { stream: true })).split("\n");
        rest = all.pop()!;
        for (const l of all) if (l) each(l);
      }
    };
    const end = (async () => {
      let got: { end?: unknown } | undefined;
      await Promise.all([
        lines(p.stdout, (l) => {
          try {
            const x = JSON.parse(l) as { step?: Step; end?: unknown };
            if (x.step) said(x.step);
            else if (x.end) got = x;
          } catch {}
        }),
        lines(p.stderr, (l) => console.warn(l.startsWith("[") ? l : `[backup] ${l}`)),
        p.exited,
      ]);
      return got?.end as never;
    })().catch(() => undefined);
    return { end, kill: () => p.kill("SIGKILL") };
  };
}
