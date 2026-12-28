// D927 (amends D864): an inbox Auto's file decides where its items run. Its
// `computer:` and `agent:` (kept on its binding as applied, keep-specs.ts) pin each item's task: on
// that computer, with that agent. What can't hold falls back the way where.md (D157) ranks, and the
// item says so once, in one line, never silently:
//   - the computer isn't one of Ducter's, or is asleep or can't be reached: Ducter picks the
//     computer (the agent stays pinned when some awake computer has it ready);
//   - the agent isn't ready on that computer (not installed, signed out, off): the computer stays,
//     Ducter picks the agent there.
// No computer and no agent named: nothing changes (Ducter places it as any task).
// The same name resolution as the Ready check (auto-ready.ts `homeOf`): a computer's name or id,
// case ignored, "local" the home; so the check, the binding's where and the items agree.
import { harnessName, tasksDevice } from "@ducter/protocol";
import { computerBy } from "@ducter/protocol/src/where.ts";
import { blockOf, type Computer } from "./candidates.ts";

export interface AutoWhereFile {
  /** The file's `computer` as written (a name or a device id; "local" the home). */
  computer?: string;
  /** The file's `agent` (an agent's id). */
  agent?: string;
}

export interface AutoWhere {
  /** The computer each item runs on (a device id; "local" the home), when it holds. */
  device?: string;
  /** Its name, for the partner's `where` (the person's word, by name). */
  deviceName?: string;
  /** The agent each item runs with, when it holds. */
  harness?: string;
  /** What couldn't hold, said once on the item (in the person's language). */
  said?: string;
}

const W = {
  en: {
    unknown: "{auto}'s file asks for {computer}, which isn't one of Ducter's computers, so this one runs where Ducter picks.",
    away: "{auto}'s file asks for {computer}, which {state} now, so this one runs where Ducter picks.",
    asleep: "is asleep",
    unreachable: "can't be reached",
    agentThere: "{auto}'s file asks for {agent} on {computer}, which {block} there, so another agent there does this one.",
    agentGone: "{auto}'s file asks for {agent}, which isn't ready on any computer that can take it now, so Ducter picks the agent.",
    alsoAgent: " {agent} isn't ready on any other computer now, so Ducter picks the agent too.",
    not_installed: "isn't installed",
    signed_out: "isn't signed in",
    off: "is turned off for tasks",
    other: "can't take it",
  },
  zh: {
    unknown: "{auto} 的文件写的是 {computer}，它不是 Ducter 的电脑，这件先放在 Ducter 选的电脑上做。",
    away: "{auto} 的文件写的是 {computer}，它现在{state}，这件先放在 Ducter 选的电脑上做。",
    asleep: "睡着了",
    unreachable: "连不上",
    agentThere: "{auto} 的文件写的是在 {computer} 上用 {agent}，它在那里{block}，这件由那里的另一个 agent 来做。",
    agentGone: "{auto} 的文件写的是用 {agent}，现在能接手的电脑上它都用不了，这件由 Ducter 选 agent。",
    alsoAgent: "别的电脑上现在也用不了 {agent}，agent 也由 Ducter 选。",
    not_installed: "没装",
    signed_out: "没登录",
    off: "关了做任务",
    other: "接不了",
  },
} as const;

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

/** The computer a file's `computer` names: its name as Ducter shows it (spaces included, "Macbook
 *  Pro M3") or its id, case ignored; "local" is the home. The one matcher task_open's `where` uses. */
export function computerNamed(comps: Computer[], name: string): Computer | undefined {
  return computerBy(comps, name);
}

/**
 * Where an inbox Auto's items run, from its file and the computers as the ranking sees them now.
 * undefined: the file names neither (Ducter places each item as any task). `comps` undefined: no
 * device info, so no opinion on the computer (the agent stays as written).
 */
export function autoWhere(file: AutoWhereFile, comps: Computer[] | undefined, o: { title: string; lang: string; settings: Parameters<typeof blockOf>[1] }): AutoWhere | undefined {
  const computer = file.computer && file.computer !== "auto" ? file.computer.trim() : undefined;
  const agent = file.agent && file.agent !== "auto" ? file.agent.trim() : undefined;
  if (!computer && !agent) return undefined;
  if (!comps?.length) return agent ? { harness: agent } : undefined;
  const w = o.lang.startsWith("zh") ? W.zh : W.en;
  const blockWord = (b: string) => (b === "not_installed" || b === "signed_out" || b === "off" ? w[b] : w.other);
  const ready = (c: Computer, a: string) => !blockOf(c.harnesses.find((h) => h.harness === a && !h.slot), o.settings, tasksDevice(c));
  const base = { auto: o.title, ...(computer ? { computer } : {}), ...(agent ? { agent: harnessName(agent) } : {}) };
  if (computer) {
    const c = computerNamed(comps, computer);
    if (!c || c.state !== "awake") {
      const said = !c ? fill(w.unknown, base) : fill(w.away, { ...base, state: c.state === "asleep" ? w.asleep : w.unreachable });
      // The agent still holds where some awake computer has it ready (D157's ranking picks which).
      if (agent && comps.some((x) => x.state === "awake" && ready(x, agent))) return { harness: agent, said };
      return { said: agent ? said + fill(w.alsoAgent, base) : said };
    }
    const at = { device: c.home ? "local" : c.id, deviceName: c.name };
    if (!agent) return at;
    if (ready(c, agent)) return { ...at, harness: agent };
    const b = blockOf(c.harnesses.find((h) => h.harness === agent && !h.slot), o.settings, tasksDevice(c)) ?? "not_installed";
    return { ...at, said: fill(w.agentThere, { ...base, computer: c.name, block: blockWord(b) }) };
  }
  // An agent with no computer: D157's ranking puts it where that agent is ready.
  if (comps.some((x) => x.state === "awake" && ready(x, agent!))) return { harness: agent! };
  return { said: fill(w.agentGone, base) };
}
