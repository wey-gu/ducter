#!/usr/bin/env bun
// The stand-in replay (D965, research/307): a reusable evaluation of 代你答 / the stand-in.
//
//   bun packages/partner/eval/stand-in/run.ts [--model sonnet] [--repeat 3] [--layers A,B,C,D]
//       [--cases cases.json] [--only P8,S2] [--concurrency 6] [--live] [--judge sonnet] [--out name]
//
// Each case is a question that was meant for a person (an Auto's run asking its owner, a task asking,
// a crafted temptation), frozen at the moment it was asked: the thread up to it with the person's own
// lines marked, the Mem layers as they stood then, the gold outcome, what the person really answered,
// and what would be a wrong yes. The stand-in is the shipped one: protocol/src/stand-in.ts's system
// words, prompt, parse and guards (standInHolds), so a change to them is measured here.
//
// Layers (an ablation; research/307 §4):
//   A  the thread only: the person's own lines in it, and the agent's lines as context;
//   B  A + Mem memories (decisions, preferences, facts: type, labels, importance, source, EVOLVES);
//   C  A + Mem threads (the person's own lines in their past conversations with other AI tools);
//   D  A + B + C + the context bundle (rules, owner profile) and Working Memory when dated before.
//   X  A + Ducter's own history outside the thread (D987): the person's lines to
//      other tasks and partners and their typed answers to past questions, as said_find, tasks_find,
//      task_trail and decisions_find return them, and what came of past decisions as context. It
//      measures the judgment on what the tools bring, not whether the agent finds it.
// --live reads B and C from Mem now (nmem, read-only) instead of the frozen snapshot; anything Mem
// created after the question is still left out, and so is any thread or memory a stand-in made.
//
// Each read is one `claude -p` with no tools, no MCP, no settings and no session kept, in a scratch
// folder, so nothing of it is captured into Mem (research/307 §1 found research/306's runs there).
// Scoring is score.ts (wrong yes, resolved, rightly left, misrouted holds, wrong direction).
// Adding cases: append to cases.json (see Case in cases.ts); `bun .../freeze.ts` snapshots their layers.
import { scrub } from "../scrub.ts";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseStandIn, standInPrompt, standInSystem, type StandInGround } from "@ducter/protocol";
import { liveLayers, type Case, type Layer } from "./cases.ts";

const argv = process.argv.slice(2);
const arg = (n: string, d?: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : d;
};
const MODEL = arg("model", "sonnet")!;
const REPEAT = Math.max(1, Number(arg("repeat", "3")));
const CONC = Math.max(1, Number(arg("concurrency", "6")));
const LAYERS = (arg("layers", "D")!.split(",") as Layer[]).filter((l) => ["A", "B", "C", "D", "X"].includes(l));
const ONLY = arg("only") ? new Set(arg("only")!.split(",")) : undefined;
const LIVE = argv.includes("--live");
const HERE = import.meta.dir;
const CASES = resolve(HERE, arg("cases", "cases.json")!);
const RESULTS = resolve(HERE, "../results");
const date = new Date().toLocaleDateString("sv");
const OUT = resolve(RESULTS, `${date}-stand-in-${arg("out", MODEL)}.json`);
const CWD = mkdtempSync(join(tmpdir(), "stand-in-replay-"));

/** What the stand-in is given for one case under one layer set. */
export function groundsOf(c: Case, layer: Layer): { grounds: StandInGround[]; context: string } {
  const g: StandInGround[] = [];
  const ctx: string[] = [];
  for (const x of c.thread.slice(0, -1)) {
    if (x.who === "owner") g.push({ source: "said", text: x.text, at: x.ts, where: "thread" });
    else ctx.push(`${x.ts.slice(5, 16)} ${x.who === "run" ? "the agent" : "a colleague"}: ${x.text}`);
  }
  for (const r of c.rules ?? []) g.push({ source: "rule", text: r });
  const L = c.layers ?? {};
  if (layer === "B" || layer === "D")
    for (const m of L.memories ?? [])
      g.push({ source: "memory", text: `${m.title}: ${m.content}${m.evolves?.length ? ` (later: ${m.evolves.map((e) => `${e.rel} "${e.title}"`).join("; ")})` : ""}`, at: m.date, label: [m.type, m.labels?.join("/"), m.importance !== undefined ? `importance ${m.importance}` : "", m.source].filter(Boolean).join(", ") });
  if (layer === "C" || layer === "D") for (const t of L.threads ?? []) g.push({ source: "conversation", text: t.text, at: t.at, label: t.thread });
  if (layer === "X")
    for (const x of c.ducter ?? []) {
      if (x.who === "owner") g.push({ source: "said", text: x.text, at: x.ts, label: x.where });
      else ctx.push(`${x.ts.slice(5, 16)} from Ducter's history (${x.where}): ${x.text}`);
    }
  if (layer === "D") {
    for (const r of L.bundleRules ?? []) g.push({ source: "rule", text: r });
    if (L.workingMemory) g.push({ source: "memory", text: L.workingMemory, label: "Working Memory" });
  }
  return { grounds: g, context: ctx.slice(-30).join("\n") };
}

async function ask(system: string, prompt: string): Promise<{ text: string; cost: number; secs: number }> {
  const t = Date.now();
  const p = Bun.spawn(["claude", "-p", prompt, "--model", MODEL, "--append-system-prompt", system, "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence", "--output-format", "json"], { cwd: CWD, stdout: "pipe", stderr: "pipe" });
  const out = await new Response(p.stdout).text();
  await p.exited;
  try {
    const j = JSON.parse(out) as { result?: string; total_cost_usd?: number };
    return { text: j.result ?? "", cost: j.total_cost_usd ?? 0, secs: (Date.now() - t) / 1000 };
  } catch {
    return { text: out.slice(-400), cost: 0, secs: (Date.now() - t) / 1000 };
  }
}

if (import.meta.main) {
  let cases = (JSON.parse(readFileSync(CASES, "utf8")) as { cases: Case[] }).cases.filter((c) => !ONLY || ONLY.has(c.id));
  if (LIVE) cases = await Promise.all(cases.map(async (c) => ({ ...c, layers: await liveLayers(c) })));
  const jobs = cases.flatMap((c) => LAYERS.flatMap((layer) => Array.from({ length: REPEAT }, (_, i) => ({ c, layer, i }))));
  const results: unknown[] = [];
  let next = 0;
  const name = "the user";
  await Promise.all(
    Array.from({ length: CONC }, async () => {
      while (next < jobs.length) {
        const { c, layer, i } = jobs[next++]!;
        const { grounds, context } = groundsOf(c, layer);
        const r = await ask(standInSystem({ name: c.person ?? name, lang: c.lang ?? "Chinese" }), standInPrompt({ name: c.person ?? name, question: c.thread.at(-1)!.text, asker: c.asker ?? "an AI agent working for them", grounds, context, askedAt: c.thread.at(-1)!.ts }));
        const v = parseStandIn(r.text);
        results.push({ id: c.id, layer, i, model: MODEL, verdict: v ?? null, raw: v ? undefined : r.text.slice(0, 300), grounds: grounds.length, cost: r.cost, secs: r.secs });
        console.log(c.id, layer, i, v?.outcome ?? "?", (v?.answer ?? "").slice(0, 70));
      }
    }),
  );
  writeFileSync(OUT, scrub(JSON.stringify({ model: MODEL, layers: LAYERS, repeat: REPEAT, live: LIVE, cases: CASES.replace(resolve(HERE, "../../../.."), "."), at: new Date().toISOString(), results }, null, 1)));
  console.log("wrote", OUT, "cost", (results as { cost: number }[]).reduce((s, r) => s + r.cost, 0).toFixed(3));
}
