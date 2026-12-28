// The real agent, watched: every session's words in and out with their times, whoever started it.
import type { HarnessEvent, HarnessPort, HarnessSession, SessionSpec } from "../../../protocol/src/internal.ts";
import type { Role, Trace } from "./trace.ts";

export interface Watched extends HarnessPort {
  /** A maker has read all it was sent and used a tool since. */
  atWork(): boolean;
  busy(role: Role): boolean;
}

/**
 * `model`: every session runs on it, whatever was asked for, so the arms differ in nothing else.
 * `keep`: transcripts are written, for a job that stops and goes on (run.ts takes them away after). Without it
 * none is, and no session can be resumed.
 */
export function watch(real: HarnessPort, t: Trace, now: () => number, model: string, roleOf: (s: SessionSpec) => Role, o: { keep?: boolean; onText?: (text: string) => void } = {}): Watched {
  const live = new Map<string, { role: Role; busy: () => boolean; /** What it left running behind its turn: a check by another agent, a command. */ behind: () => number; used: boolean }>();
  let n = 0;
  return {
    available: () => real.available(),
    atWork: () => [...live.values()].some((s) => s.role === "maker" && s.used && s.busy()),
    busy: (role) => [...live.values()].some((s) => s.role === role && (s.busy() || s.behind() > 0)),
    async start(spec) {
      const role = roleOf(spec);
      const keep = o.keep && role !== "look";
      if (spec.resumeSessionId && !keep) console.warn(`[one-work] a ${role} session was to be resumed; it starts anew`);
      const { resumeSessionId, ...rest } = spec;
      const s = await real.start({ ...rest, model, ...(keep ? (resumeSessionId ? { resumeSessionId } : {}) : { launchArgs: [...(spec.launchArgs ?? []), "--no-session-persistence"] }) });
      const id = `${role}-${t.stops.length + 1}.${++n}`;
      // ONE_WORK_STOP_EARLY: the stops come while a check may still run (D1203).
      const me = { role, busy: () => s.busy(), behind: () => (process.env.ONE_WORK_STOP_EARLY ? 0 : (s as { backgroundLive?(): number }).backgroundLive?.() ?? 0), used: false };
      live.set(id, me);
      if (role === "maker" && !resumeSessionId) t.makers++;
      const mine: { inputId: string; row: Trace["sent"][number] }[] = [];
      let since = now();
      let last = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      const see = (e: HarnessEvent) => {
        const raw = e.raw as { kind?: string; inputId?: string } | undefined;
        if (e.usage) {
          // The totals are the session's running bill, and its input counts what the cache gave and took.
          const cached = (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
          const u = { input: e.usage.inputTokens === undefined ? last.input : Math.max(0, e.usage.inputTokens - cached), output: e.usage.outputTokens ?? last.output, cacheRead: e.usage.cacheRead ?? last.cacheRead, cacheWrite: e.usage.cacheWrite ?? last.cacheWrite };
          for (const k of ["input", "output", "cacheRead", "cacheWrite"] as const) t.used[role][k] += Math.max(0, u[k] - last[k]);
          last = u;
        }
        if (role === "maker") t.peak = Math.max(t.peak, e.usage?.contextTokens ?? 0);
        if (raw?.kind === "compaction_ended" && role === "maker") t.compactions++;
        if (role !== "maker") return;
        if (raw?.kind === "user_echo") for (const m of mine) if (m.inputId === raw.inputId) m.row.read ??= now();
        // One event for each finished call: its time is all since the last thing it did, the writing of it too.
        if (e.tool && e.tool.ok !== undefined) t.tools.push({ at: since, ms: now() - since, maker: id, name: e.tool.name, what: JSON.stringify(e.tool.input ?? "").slice(0, 1_500), ...(!e.tool.ok || /"ok":\s*false/.test(e.tool.output ?? "") ? { refused: (e.tool.output ?? "").slice(0, 400) } : {}) });
        if ((e.tool && e.tool.ok !== undefined) || e.text || raw?.kind === "user_echo") since = now();
        if (e.tool && mine.every((m) => m.row.read !== undefined)) me.used = true;
        if (e.role === "assistant" && e.text) o.onText?.(e.text);
        if (e.turnEnd) me.used = false;
      };
      const send: HarnessSession["send"] = (text, mode, images, files, inputId = crypto.randomUUID(), once) => {
        if (role === "maker" && text !== "/compact") { // never echoed, and nobody's words
          const row = { at: now(), maker: id, text };
          t.sent.push(row);
          mine.push({ inputId, row });
          me.used = false;
        }
        return s.send(text, mode, images, files, inputId, once);
      };
      const events: HarnessSession["events"] = async function* () {
        for await (const e of s.events()) {
          see(e);
          yield e;
        }
      };
      // Its own close, taken now: the runner puts one of its own over it (hold), which lands on `s` and would call this again.
      const shut = s.close.bind(s);
      const close: HarnessSession["close"] = () => (live.delete(id), shut());
      return new Proxy(s, {
        get(target, key) {
          if (key === "send") return send;
          if (key === "events") return events;
          if (key === "close") return close;
          const v = Reflect.get(target, key, target);
          return typeof v === "function" ? v.bind(target) : v;
        },
      });
    },
  };
}
