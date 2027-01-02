// What drawing Tasks costs a home on a big Log, and how long the home is held (D1316, design/system.md).
//
//   bun scripts/draw-lab.ts make <folder> [scale]   a made-up Log (1 = about 850,000 events), 20 Autos, 6 works with a list
//   bun scripts/draw-lab.ts run <folder> [seconds] [--reads] [--profile]
//
// `run` starts the home inside this process (made-up HOME, no memory, no agents, nothing of yours in reach), changes one
// thing at a time and draws after each, then lets a busy home's events come in for some seconds and says how long its one
// thread was ever held. It works on a copy, so one Log serves before and after.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const [what, dir, ...rest] = process.argv.slice(2);
if (!dir || !["make", "run", "child"].includes(what ?? "")) {
  console.log(readFileSync(import.meta.path, "utf8").split("\n").slice(0, 8).join("\n"));
  process.exit(1);
}
const home = resolve(dir);
const file = join(home, "ducter.db");

if (what === "make") {
  const { makeBigLog } = await import("../packages/core/test/fixtures/big-log.ts");
  mkdirSync(home, { recursive: true });
  const made = makeBigLog({ path: file, scale: Number(rest[0] ?? 1), live: 1, lists: 6, say: (l) => console.log(l) });
  // The tasks' own lines (D1242) are written by a home a little at a time, once: here before anything is timed.
  const { Database } = await import("bun:sqlite");
  const { openTaskLines } = await import("../packages/core/src/log-lines.ts");
  const db = new Database(file);
  const lines = openTaskLines(db, true);
  while (lines.fill());
  db.close();
  console.log(`${made.events} events, ${made.tasks} tasks: ${file}`);
} else if (what === "run") {
  if (!existsSync(file)) throw new Error(`no Log in ${home}`);
  const data = join(home, `run-${process.pid}`);
  mkdirSync(join(data, "home"), { recursive: true });
  cpSync(file, join(data, "ducter.db"));
  const env = { HOME: join(data, "home"), PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`, DUCTER_DATA_DIR: data, DUCTER_MEMORY: "off", DUCTER_BRIDGE: "off", DUCTER_OUTSIDE: "off", DUCTER_UPDATE_CHECK: "off", DUCTER_SAVED_KEY: "file", DUCTER_PUSH: "off" };
  const p = Bun.spawn([process.execPath, import.meta.path, "child", data, ...rest], { env, cwd: home, stdout: "inherit", stderr: "inherit" });
  const code = await p.exited;
  rmSync(data, { recursive: true, force: true });
  process.exit(code);
} else {
  const { startCore } = await import("../packages/core/src/core.ts");
  const { inPieces } = await import("../packages/core/src/log-pieces.ts");
  const ms = (x: number) => Math.round(x * 10) / 10;
  const mb = () => (Bun.gc(true), Math.round(process.memoryUsage().rss / 1e6));
  const t0 = performance.now();
  const core = startCore({ dataDir: home, port: 0, deviceProbes: { cua: async () => ({ missing: "lab" }), harnesses: async () => [], kind: async () => "server" } } as never);
  core.setPartner({ onTrigger: () => {} });
  core.setRunner({ harness: { start: async () => ({}) as never, available: async () => [] }, openTask: async () => Promise.reject(new Error("not here")), send: async () => ({ delivered: "prompted" as const }), interrupt: async () => {}, drop: async () => {} } as never);
  await Bun.sleep(5000);
  core.started();
  console.log(`up in ${Math.round(performance.now() - t0 - 5000)} ms, ${core.log.head()} events, ${mb()} MB`);
  let n = { calls: 0, rows: 0 };
  let by = new Map<string, { calls: number; rows: number; ms: number }>();
  const real = core.log.read.bind(core.log);
  core.log.read = (q) => {
    const t = performance.now();
    const got = real(q);
    n.calls++, (n.rows += got.length);
    if (rest.includes("--reads")) {
      const who = (new Error().stack ?? "").split("\n").slice(2).filter((l) => !/core\/src\/(log|kept|partner-view)\.ts/.test(l)).slice(0, 3).map((l) => l.trim().replace(/^at /, "").replace(/\(?\S*\/packages\//, "(").replace(/:\d+\)?$/, ")")).join(" < ");
      const k = `${who} [${q?.kinds?.join(",") ?? ""}${q?.text ? ` ${q.text}` : ""}]`;
      const s = by.get(k) ?? { calls: 0, rows: 0, ms: 0 };
      by.set(k, { calls: s.calls + 1, rows: s.rows + got.length, ms: s.ms + performance.now() - t });
    }
    return got;
  };
  const say = (stream: string, kind: string, body: object, origin = "system") => void core.log.append({ stream, origin, kind, body } as never);
  const draw = (name: string, change: (i: number) => void, times = 15) => {
    const all: number[] = [];
    (n = { calls: 0, rows: 0 }), (by = new Map());
    for (let i = 0; i < times; i++) {
      change(i);
      const t = performance.now();
      core.tasks.onHand();
      all.push(performance.now() - t);
    }
    all.sort((a, b) => a - b);
    console.log(`${name.padEnd(44)} ${String(ms(all[times >> 1]!)).padStart(8)} ms  most ${String(ms(all.at(-1)!)).padStart(8)} ms  ${String(Math.round(n.calls / times)).padStart(6)} reads ${String(Math.round(n.rows / times)).padStart(8)} rows`);
    for (const [k, x] of [...by].sort((a, b) => b[1].ms - a[1].ms).slice(0, 25)) console.log(`   ${ms(x.ms / times).toFixed(1).padStart(7)} ms ${String(Math.round(x.rows / times)).padStart(6)} rows ${ms(x.calls / times).toFixed(1).padStart(6)}x ${k}`);
  };
  const t1 = performance.now();
  const first = core.tasks.onHand();
  console.log(`first drawing ${Math.round(performance.now() - t1)} ms, ${first.tasks.length} on the board, ${first.tasks.filter((c) => c.list).length} with a list, ${first.keeps?.length ?? 0} Autos`);
  const step = (taskId: string) => say(`task:${taskId}`, "task_event", { taskId, role: "tool", tool: { name: "Bash", input: { command: "ls" }, output: "a", ok: true } }, "task");
  const word = (i: number) => say("task:tlive0", "task_event", { taskId: "tlive0", role: "user", from: "user", text: `and keep the older rows too ${i}` }, "user");
  draw("nothing new", () => {});
  draw("a line about something else", () => say("looks", "look_used", { harness: "codex", model: "x", turn: { input: 1, output: 1, cached: 0 }, what: "x" }));
  draw("a step of a work with a list", () => step("tlive0"));
  draw("its state", (i) => say("task:tlive0", "task_state", { taskId: "tlive0", attention: i % 2 ? "working" : "blocked", residency: "hot" }));
  draw("its report", () => say("task:tlive0", "report", { taskId: "tlive0", state: "progress", summary: "went on", questions: [], evidence: [] }, "task"));
  draw("a word of the person to it", word);
  draw("an Auto's card", (i) => say("channel", "decision", { decisionId: `dlab${i}`, question: "Add it?", goLabel: "Add it", defaultOption: "hold", reversible: true, keep: { id: "klive_l0", title: "x", ask: "stall" } }));
  let held = 0;
  let when = [0, 0];
  let sum = 0;
  let last = performance.now();
  const every = setInterval(() => {
    const over = performance.now() - last - 5;
    if (over > 3) sum += over;
    if (over > held) (held = over), (when = [Date.now() - over, Date.now()]);
    last = performance.now();
  }, 5);
  const reset = () => ((held = 0), (sum = 0), (last = performance.now()));
  await Bun.sleep(3000);
  for (const [name, q] of [["all commits, jobs and news", { kinds: ["commits_made", "job_status", "owned_news"], from: 0 }], ["one task's turn ends", { stream: "task:tlive0", kinds: ["task_event"], text: '"turnEnd":true', from: 1 }]] as const) {
    reset();
    (n = { calls: 0, rows: 0 });
    const t = performance.now();
    let found = 0;
    for await (const _ of inPieces(core.log, q as never)) found++;
    console.log(`in pieces, ${name}: ${Math.round(performance.now() - t)} ms, ${found} found, ${n.calls} reads, longest hold ${Math.round(held)} ms`);
  }
  // A busy home: ten things a second for a while, each drawn as the apps' frames are.
  const secs = Number(rest.find((x) => /^\d+$/.test(x)) ?? 20);
  await Bun.sleep(500);
  let sampled = () => {};
  const { sampleWhile, folded } = await import("../packages/core/src/sampler.ts");
  const began = Date.now();
  const samples = rest.includes("--profile") ? sampleWhile(new Promise<void>((r) => (sampled = r))) : undefined;
  reset();
  for (let i = 0; i < secs * 10; i++) {
    const taskId = `tlive${i % 9}`;
    if (i % 50 === 7) word(1000 + i);
    else if (i % 20 === 3) say(`task:${taskId}`, "report", { taskId, state: "progress", summary: `went on ${i}`, questions: [], evidence: [] }, "task");
    else if (i % 10 === 5) say(`task:${taskId}`, "task_state", { taskId, attention: i % 20 === 5 ? "working" : "blocked", residency: "hot" });
    else step(taskId);
    if (i % 3 === 0) core.tasks.onHand();
    await Bun.sleep(100);
  }
  console.log(`busy for ${secs} s: held ${Math.round(sum / secs / 10)}% of the time, longest ${Math.round(held)} ms, ${mb()} MB`);
  clearInterval(every);
  sampled();
  const got = await samples;
  if (got) {
    writeFileSync(join(home, "..", "busy.folded"), folded(got.traces));
    const at = (t: { timestamp: number }) => began + (t.timestamp - got.traces[0]!.timestamp) * 1000; // it counts from a start of its own
    writeFileSync(join(home, "..", "longest.folded"), folded(got.traces.filter((t) => at(t) >= when[0]! && at(t) <= when[1]!)));
    console.log(`sampled: busy.folded and longest.folded in ${dirname(home)}`);
  }
  const kept = (core as { kept?: { stats(): object } }).kept?.stats();
  if (kept) console.log(`kept: ${JSON.stringify(kept)}`);
  await core.stop();
  process.exit(0);
}
