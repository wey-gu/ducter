// Today's Ducter: a real core, runner and partner on this computer, in the run's own data folder.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Bodies, LogEvent } from "../../../protocol/src/index.ts";
import type { SessionSpec } from "../../../protocol/src/internal.ts";
import { startCore } from "../../../core/src/index.ts";
import { DECIDE_TIMEOUT_MS, modelBackend } from "../../../core/src/decide.ts";
import { createHarnessAsk, type HarnessAsk } from "../../../core/src/judge.ts";
import { logUserMessage } from "../../../core/src/reply.ts";
import { createOarHarnessPort, createRunner, registerTaskTools } from "../../../runner/src/index.ts";
import { createPartner } from "../../src/index.ts";
import type { Start } from "./arm.ts";
import { watch } from "./port.ts";
import type { Role } from "./trace.ts";

const missing = async () => ({ code: 127, out: "", err: "", missing: true as const });

export const ducter: Start = async (w) => {
  const dataDir = join(w.dir, "data");
  process.env.DUCTER_DATA_DIR = dataDir; // what falls back to it must never find ~/.ducter
  // A task is told what to keep when it compacts; the partner has its own folder; the rest are looks.
  const roleOf = (s: SessionSpec): Role => (s.preCompactNote !== undefined ? "maker" : s.noTools ? "look" : s.cwd.startsWith(join(dataDir, "partner")) ? "partner" : "look");
  const port = watch(createOarHarnessPort({ dataDir }), w.trace, w.now, w.model, roleOf, { keep: w.sittings });
  // The reader of whose a message is, as core makes it (core.ts workReader), its session opened ahead (D1200).
  let reader: HarnessAsk | undefined;
  const reads = modelBackend((door, system) => {
    const ask = createHarnessAsk({ harness: () => port, pick: () => ({ harness: "claude-code", model: w.model }), dataDir, cheap: true, dir: `${door}-read`, timeoutMs: DECIDE_TIMEOUT_MS, system });
    if (door === "work") reader = ask;
    return ask;
  });
  const core = startCore({
    dataDir, port: 0, decide: { backend: () => reads },
    deviceProbes: { cua: async () => ({ missing: "eval" }), harnesses: async () => [{ harness: "claude-code", installed: true, loggedIn: true, canBePartner: true }], kind: async () => "laptop" as const },
    ooSource: { detect: () => ({ installed: false, account: false }), read: () => undefined },
    taskSources: { ghRun: missing, ghEnv: {}, home: join(dataDir, "no-home"), pollMs: 3_600_000, ask: async () => ({ text: "[]", tokens: 1 }) },
    workingMemory: { run: async () => ({ code: 0, out: JSON.stringify({ exists: false }), err: "" }) },
    memFiles: { run: async () => ({ missing: true as const }) },
  } as Parameters<typeof startCore>[0]);
  registerTaskTools(core);
  const runner = createRunner(core, { harness: port, isolateUserConfig: true, archiveSweepMs: 0, parkIdleMs: 0, taskModel: w.model });
  core.setRunner(runner);
  const partner = createPartner(core, runner, { harness: "claude-code", model: w.model, persistState: w.sittings, memory: undefined, bridge: null, onError: (e) => console.error("[one-work partner]", (e as Error)?.message ?? e) });
  core.setPartner(partner);

  let thinking = 0; // messages the partner hasn't answered or let go of
  let quiet = w.now();
  const cards = new Set<string>();
  core.log.subscribe((e: LogEvent) => {
    quiet = w.now();
    const at = w.now();
    if (e.kind === "ai_msg" && e.stream === "channel") {
      const b = e.body as Bodies["ai_msg"] & { by?: { taskId?: string } };
      if (b.text?.trim()) w.trace.heard.push({ at, by: b.by?.taskId ? "maker" : "partner", text: b.text });
    }
    if (e.kind === "decision") {
      const b = e.body as Bodies["decision"];
      if (!cards.has(b.decisionId)) w.trace.cards.push({ at, text: b.question });
      cards.add(b.decisionId);
    }
    if (e.kind === "task_open") {
      const b = e.body as Bodies["task_open"];
      if (b.brief) w.trace.written.push({ at, maker: b.taskId, text: b.brief }); // empty while it opens early
    }
    if (e.kind === "task_event") {
      const b = e.body as Bodies["task_event"];
      if (b.role === "user" && b.from === "partner" && b.conversation && b.text) w.trace.written.push({ at, maker: b.taskId, text: b.text });
    }
  });
  return {
    async say(text) {
      thinking++;
      logUserMessage(core.log, core.decisions, { text });
      void partner.idle().finally(() => thinking--);
    },
    async compact() {
      for (const t of core.tasks.list()) if (t.residency === "warm") await runner.send(t.taskId, "/compact", undefined, "user").catch((e) => console.warn("[one-work] not compacted:", (e as Error).message));
    },
    atWork: () => port.atWork(),
    resting: () => {
      const rest = !thinking && !port.busy("maker") && !port.busy("partner") && !port.busy("look") && !core.tasks.list().some((t) => t.attention === "working") && w.now() - quiet > 5_000;
      if (rest) reader?.ready();
      return rest;
    },
    answer() {
      for (const id of cards) if (core.decisions.isPending(id)) core.decisions.decide(id, "go");
    },
    places: () => [w.repo, ...core.tasks.list().map((t) => (t.place as { worktree?: string }).worktree).filter((x): x is string => !!x && existsSync(x))],
    async stop() {
      reader?.rest();
      // Said, never swallowed: a stop that fails leaves the old session at work beside the new one.
      await partner.close().catch((e) => console.error("[one-work] the partner didn't stop:", e));
      await runner.dispose().catch((e) => console.error("[one-work] the tasks didn't stop:", e));
      await core.stop();
    },
  };
};
