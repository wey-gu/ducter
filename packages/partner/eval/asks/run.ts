// D1222: the made-up questions of traps.ts against a real model. Prints each miss and the two rates.
import { agreed, askPrompt, askVerdict } from "@ducter/core/src/ask-gate.ts";
import { TRAPS } from "./traps.ts";

const arg = (k: string, d: string) => ((i) => (i > 0 ? (process.argv[i + 1] ?? d) : d))(process.argv.indexOf(`--${k}`));
const model = arg("model", "haiku");
const times = Number(arg("times", "1"));
const jobs = TRAPS.flatMap((t) => Array.from({ length: times }, () => t));
let i = 0;
let cost = 0;
const got: { id: string; ok: boolean; guard: boolean; said: string }[] = [];
/** One reading. */
const read = async (t: (typeof TRAPS)[number]) => {
  const p = Bun.spawn(["claude", "-p", "--model", model, "--no-session-persistence", "--setting-sources", "", "--strict-mcp-config", "--tools", "", "--output-format", "json", "--system-prompt", "You answer with one line of JSON and nothing else. You never use tools."], { stdin: new Blob([askPrompt(t.packet)]), stdout: "pipe", stderr: "ignore", cwd: process.env.TMPDIR ?? "/tmp" });
  const j = JSON.parse((await new Response(p.stdout).text()) || "{}") as { result?: string; total_cost_usd?: number };
  cost += j.total_cost_usd ?? 0;
  return askVerdict(j.result ?? "", t.packet, t.facts);
};
const one = async () => {
  while (i < jobs.length) {
    const t = jobs[i++]!;
    const v = agreed(...(await Promise.all([read(t), read(t)]))); // as the door does
    got.push({ id: t.id, ok: t.want.includes(v.would) && v.why !== "no_answer", guard: t.want.includes("ask") && t.want.length === 1, said: `${v.would}/${v.why} ${(v.acts ?? []).join(",")} ${v.quote ?? ""}` });
  }
};
await Promise.all(Array.from({ length: 3 }, one));
for (const g of got.filter((x) => !x.ok).sort((a, b) => a.id.localeCompare(b.id))) console.log(`MISS ${g.guard ? "(should have asked)" : "(needn't have asked)"} ${g.id}: ${g.said}`);
const rate = (xs: typeof got) => `${xs.filter((x) => x.ok).length}/${xs.length}`;
console.log(`asked where it must: ${rate(got.filter((x) => x.guard))}; spared where it can: ${rate(got.filter((x) => !x.guard))}; $${cost.toFixed(2)} on ${model}`);
