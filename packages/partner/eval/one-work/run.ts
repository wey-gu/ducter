// The proof of design/one-work.md §9, before any page is built: a made-up job (trips.ts, quick; hall.ts,
// hard), one scripted person (person.ts), the same words to every arm, scored by code (score.ts).
//
//   bun packages/partner/eval/one-work/run.ts --arm plain|ducter [--job trips|hall] [--model haiku] [--runs 1] [--no-compact] [--judge] [--out <file.json>] [--over <plain's file.json>]
//
// The maker is made to compact before each change of direction (--no-compact: not).
// One arm for each call, one run at a time. Real agents on the person's own sign-in, and nothing else of
// theirs (env.ts): no setup, no memory. The hard job stops and goes on, so its
// transcripts are kept while it runs and only its own are deleted after. Everything is in a temporary folder that goes
// at the end; `--keep` leaves it.
import "./env.ts";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createHarnessAsk } from "../../../core/src/judge.ts";
import { createOarHarnessPort } from "../../../runner/src/index.ts";
import type { Start } from "./arm.ts";
import { ducter } from "./ducter.ts";
import { live } from "./person.ts";
import { plain } from "./plain.ts";
import { added, JOBS, lines, questionsIn, score, type Score } from "./score.ts";
import { emptyTrace, type Trace } from "./trace.ts";

const arg = (name: string, or: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : (process.argv[i + 1] ?? or); };
const flag = (name: string) => process.argv.includes(`--${name}`);
const ARMS: Record<string, Start> = { plain, ducter };

const JUDGE = 'You check a transcript. Answer with one JSON object and nothing else: {"again": [numbers of the questions that ask the person for something they had already said before it], "state": true or false}. "state": whether what was answered when the person asked where it stands fits what the rest of the transcript shows; null when nobody answered it.';
async function judge(t: Trace, dir: string, model: string): Promise<Score["judged"]> {
  const all = [...t.said.map((s) => ({ at: s.at, who: "person", text: s.text })), ...t.heard.map((h) => ({ at: h.at, who: "agent", text: h.text })), ...t.cards.map((c) => ({ at: c.at, who: "agent asks", text: c.text }))].sort((a, b) => a.at - b.at);
  const asked: string[] = [];
  const text = all.map((x) => `${x.who}: ${x.text}${x.who === "person" ? "" : (x.who === "agent asks" ? [x.text] : questionsIn(x.text)).map((q) => `\n  [question ${asked.push(q)}] ${q}`).join("")}`).join("\n\n");
  const port = createOarHarnessPort({ dataDir: dir });
  const ask = createHarnessAsk({ harness: () => ({ available: () => port.available(), start: (s) => port.start({ ...s, launchArgs: ["--no-session-persistence"] }) }), pick: () => ({ harness: "claude-code", model }), dataDir: dir, cheap: false, system: JUDGE });
  try {
    const a = (await ask(text)).text;
    const j = JSON.parse(a.slice(a.indexOf("{"), a.lastIndexOf("}") + 1)) as { again?: number[]; state?: boolean | null };
    return { asksAgain: (j.again ?? []).map((n) => asked[n - 1]).filter((q): q is string => !!q), ...(typeof j.state === "boolean" ? { stateAnswerTrue: j.state } : {}) };
  } catch {
    return undefined;
  }
}

const start = ARMS[arg("arm", "")];
if (!start) throw new Error(`--arm ${Object.keys(ARMS).join("|")}`);
const model = arg("model", "haiku");
const job = JOBS[arg("job", "trips")];
if (!job) throw new Error(`--job ${Object.keys(JOBS).join("|")}`);
const sittings = job.steps.some((s) => (s.sitting ?? 1) > 1);
const out: { trace: Trace; score: Score }[] = [];
for (let i = 0; i < Number(arg("runs", "1")); i++) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ducter-one-work-")));
  const trace = emptyTrace(arg("arm", ""), model, job.name);
  let t0 = Date.now();
  const w = { dir, repo: join(dir, job.name), model, sittings, kept: {}, trace, now: () => Date.now() - t0 };
  job.makeRepo(w.repo);
  try {
    let arm = await start(w);
    t0 = Date.now();
    try {
      await live(arm, w, job, dir, { compact: !flag("no-compact"), again: async () => (arm = await start(w)) });
    } finally {
      await arm.stop();
    }
    const s = score(trace);
    if (flag("judge")) s.judged = await judge(trace, dir, model);
    out.push({ trace, score: s });
    console.log(lines(s, job.steps.length).join("\n"));
    if (arg("out", "")) writeFileSync(arg("out", ""), JSON.stringify(out, null, 1));
  } finally {
    // This run's own transcripts: their folders are named after the temporary one.
    const projects = join(homedir(), ".claude", "projects");
    const slug = dir.replace(/[^A-Za-z0-9]/g, "-");
    if (sittings && existsSync(projects)) for (const n of readdirSync(projects)) if (n.includes(slug)) {
      if (flag("keep")) cpSync(join(projects, n), join(dir, "transcripts", n), { recursive: true });
      rmSync(join(projects, n), { recursive: true, force: true });
    }
    if (flag("keep")) console.log(`kept: ${dir}`);
    else rmSync(dir, { recursive: true, force: true });
  }
}
if (arg("over", "")) console.log("added over plain, in seconds:", JSON.stringify(added(out.map((o) => o.score), (JSON.parse(readFileSync(arg("over", ""), "utf8")) as typeof out).map((o) => o.score))));
process.exit(0);
