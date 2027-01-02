// D1146 (design/carry.md): a task that moves takes its whole conversation and its unfinished work:
// the same agent resumes its own session on the other computer; another agent opens the record of
// the task as its own session; an agent Ducter can't write a session for gets it as text. Real git,
// a real worker host behind a fake link, session files in scratch folders.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { LogEvent, Place } from "@ducter/protocol";
import type { HarnessEvent, HarnessPort, HarnessSession, SessionSpec, WorkerLink } from "@ducter/protocol/src/internal.ts";
import { createRunner, createWorkerHost, registerTaskTools } from "../src/index.ts";
import { claudeSession, codexSession, fit, putSession, recordText, rehome, stepsOf, takeSession, tokensOf, type Step } from "../src/carry.ts";
import { putWork, takeFiles, takeWork } from "../src/carry-work.ts";
import { createFakeCore, type FakeCore } from "./fake-core.ts";

let dir: string;
let core: FakeCore;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "ducter-carry-test-")));
  core = createFakeCore(join(dir, "main"));
  registerTaskTools(core);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const sh = (cwd: string, ...args: string[]) => {
  const p = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main", "-C", cwd, ...args], { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`);
  return p.stdout.toString().trim();
};
const files = (d: string): string[] => (existsSync(d) ? readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)) : []);

const at = "2026-12-25T00:00:00.000Z";
const said = (seq: number, by: "person" | "ducter" | "agent", text: string): Step => ({ kind: "said", by, text, seq, at });
const ran = (seq: number, name: string, input: unknown, output: string): Step => ({ kind: "tool", name, input, output, seq, at });

describe("the record", () => {
  const ev = (seq: number, body: object) => ({ seq, ts: at, persona: "p1", stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", ...body } }) as LogEvent;

  test("every word and finished step, once; usage lines and a call's own start stay out; no record inside a record", () => {
    const steps = stepsOf([
      ev(1, { role: "user", from: "runner", text: `Carry on.${recordText(fit([said(0, "agent", "older")]), "t1")}` }),
      ev(2, { role: "tool", tool: { name: "Bash" }, raw: { kind: "tool_call_started", callId: "c" } }),
      ev(3, { role: "tool", tool: { name: "Bash", input: { command: "ls" }, output: "a.txt", ok: true } }),
      ev(4, { role: "system", raw: { contextTokens: 5 } }),
      ev(5, { role: "user", from: "user", text: "Never touch prod." }),
      ev(6, { role: "assistant", text: "Understood." }),
    ]);
    expect(steps).toEqual([said(1, "ducter", "Carry on."), { ...ran(3, "Bash", { command: "ls" }, "a.txt"), ok: true } as Step, said(5, "person", "Never touch prod."), said(6, "agent", "Understood.")]);
  });

  test("bounded: the newest whole, the older cut then left out and said; the person's own words kept from the whole task", () => {
    const steps: Step[] = [said(1, "person", "Never touch the live database.")];
    for (let i = 2; i < 400; i++) steps.push(ran(i, "Bash", { command: `step ${i}` }, "x".repeat(2000)));
    const f = fit(steps, 20_000);
    expect(f.steps[0]).toEqual(steps[0]!);
    expect(f.steps.at(-1)).toEqual(steps.at(-1)!);
    expect(f.left!.count + f.steps.length).toBe(steps.length);
    expect(f.shortened).toBeGreaterThan(0);
    expect(f.steps.reduce((n, s) => n + (s.kind === "said" ? tokensOf(s.text) : tokensOf(s.output)), 0)).toBeLessThan(20_000);
    expect(recordText(f, "t1")).toContain(`log_read with stream "task:t1" (the steps left out are between seq ${f.left!.from} and ${f.left!.to})`);
  });

  const steps = [said(1, "person", "Rename billing."), said(2, "ducter", "Your background work ended."), ran(3, "commandExecution", "ls -a", "a.txt"), ran(4, "mcp__ducter__checkpoint", { text: "looked" }, "saved"), ran(5, "read_file", "a.txt", ""), said(6, "agent", "Done looking.")];

  test("as a Claude Code session: one unbroken chain, each call with its result, a command as Bash, Ducter's words marked", () => {
    const w = claudeSession({ head: "H", steps, cwd: "/w" });
    const r = w.lines.map((l) => JSON.parse(l));
    r.forEach((x, i) => expect(x.parentUuid).toBe(i ? r[i - 1].uuid : null));
    const calls = r.flatMap((x) => (Array.isArray(x.message.content) ? x.message.content : [])).filter((c: any) => c.type === "tool_use" || c.type === "tool_result");
    for (let i = 0; i < calls.length; i += 2) expect(calls[i + 1].tool_use_id).toBe(calls[i].id);
    expect(calls[0]).toMatchObject({ name: "Bash", input: { command: "ls -a" } });
    expect(calls[4]).toMatchObject({ name: "read_file", input: { input: "a.txt" } });
    expect(calls[5].content).toBe("(no output)");
    expect(r[1].message.content).toBe("Rename billing.");
    expect(r[2].message.content).toStartWith("[From Ducter, not typed by the user]\n");
  });

  test("as a Codex rollout: arguments are a string (an object is dropped by Codex without a word), each call with its output", () => {
    const w = codexSession({ head: "H", steps, cwd: "/w" });
    const [meta, ...items] = w.lines.map((l) => JSON.parse(l));
    expect(meta).toMatchObject({ type: "session_meta", payload: { id: w.sessionId, cwd: "/w" } });
    const calls = items.map((x) => x.payload).filter((p) => p.type === "function_call");
    expect(calls.map((c) => typeof c.arguments)).toEqual(["string", "string", "string"]);
    expect(calls[0]).toMatchObject({ name: "exec_command", arguments: '{"cmd":"ls -a"}' });
    for (const c of calls) expect(items.some((x) => x.payload.type === "function_call_output" && x.payload.call_id === c.call_id)).toBe(true);
  });
});

describe("a session of its own, taken to another computer", () => {
  test("Claude Code: the folder field changes, not a word of the conversation; private reasoning goes and the chain holds", () => {
    const rec = (uuid: string, parentUuid: string | null, type: string, content: unknown) => JSON.stringify({ uuid, parentUuid, type, cwd: "/old/app", message: { role: type, content } });
    const out = rehome("claude-code", [rec("a", null, "user", "look in /old/app"), rec("b", "a", "assistant", [{ type: "thinking", thinking: "…", signature: "s" }]), rec("c", "b", "assistant", [{ type: "text", text: "ok" }]), '{"cut sho'], { cwd: "/new/app", sameAccount: true }).map((l) => JSON.parse(l));
    expect(out.map((x) => [x.uuid, x.parentUuid, x.cwd])).toEqual([["a", null, "/new/app"], ["c", "a", "/new/app"]]);
    expect(out[0].message.content).toBe("look in /old/app");
  });

  test("Codex: sealed reasoning stays for the same account and goes for another", () => {
    const lines = [{ type: "session_meta", payload: { id: "s", cwd: "/old" } }, { type: "response_item", payload: { type: "reasoning", encrypted_content: "x" } }, { type: "response_item", payload: { type: "message", role: "user", content: [] } }].map((x) => JSON.stringify(x));
    expect(rehome("codex", lines, { cwd: "/n", sameAccount: true })).toHaveLength(3);
    expect(rehome("codex", lines, { cwd: "/n", sameAccount: false })).toHaveLength(2);
  });

  test("put where the agent looks; an older copy in another folder steps aside, so one id is one session", () => {
    const [a, b] = ["ha", "hb"].map((n) => (mkdirSync(join(dir, n), { recursive: true }), join(dir, n)));
    const w = claudeSession({ head: "H", steps: [said(1, "agent", "hi")], cwd: "/x/one" });
    expect(putSession({ harness: "claude-code", home: a!, sessionId: w.sessionId, cwd: "/x/one", lines: w.lines })).toEqual({ ok: true });
    putSession({ harness: "claude-code", home: b!, sessionId: w.sessionId, cwd: "/y/old", lines: w.lines });
    const taken = takeSession({ harness: "claude-code", home: a!, sessionId: w.sessionId });
    if ("why" in taken) throw new Error(taken.why);
    expect(putSession({ harness: "claude-code", home: b!, sessionId: w.sessionId, cwd: "/y/new", taken })).toMatchObject({ ok: true });
    expect(files(b!).filter((f) => f.endsWith(".jsonl"))).toEqual([join(b!, "projects", "-y-new", `${w.sessionId}.jsonl`)]);
    expect(takeSession({ harness: "codex", home: a!, sessionId: w.sessionId })).toEqual({ why: "none" });
  });
});

/** origin (bare) and a copy on each computer. */
function repos() {
  const origin = join(dir, "origin.git");
  mkdirSync(origin, { recursive: true });
  sh(origin, "init", "--bare", "-q");
  const seed = join(dir, "seed");
  mkdirSync(seed);
  sh(seed, "init", "-q");
  writeFileSync(join(seed, "README.md"), "# app\n");
  writeFileSync(join(seed, "gone.md"), "old\n");
  writeFileSync(join(seed, ".gitignore"), "secret.env\n");
  sh(seed, "add", ".");
  sh(seed, "commit", "-qm", "init");
  sh(seed, "remote", "add", "origin", origin);
  sh(seed, "push", "-q", "origin", "main");
  const [home, worker] = ["home-disk", "worker-disk"].map((n) => {
    const p = join(dir, n, "app");
    mkdirSync(dirname(p), { recursive: true });
    sh(dir, "clone", "-q", origin, p);
    return p;
  }) as [string, string];
  return { home, worker };
}

test("unfinished work: changed, new and deleted files, and a commit not pushed, arrive as they were; the task's own index is left alone", async () => {
  const r = repos();
  const place = (p: string) => ({ kind: "repo", repoPath: join(dir, "elsewhere"), worktree: p, branch: "main" }) as Place;
  const base = sh(r.home, "rev-parse", "HEAD");
  writeFileSync(join(r.home, "late.ts"), "late\n");
  sh(r.home, "add", ".");
  sh(r.home, "commit", "-qm", "late");
  writeFileSync(join(r.home, "README.md"), "# app 2\n");
  writeFileSync(join(r.home, "new.ts"), "new\n");
  writeFileSync(join(r.home, "secret.env"), "K=1\n");
  rmSync(join(r.home, "gone.md"));
  const before = sh(r.home, "status", "--porcelain");
  // Something else was left in the copy there: kept under a ref, never lost.
  writeFileSync(join(r.worker, "mine.txt"), "mine\n");
  const got = await takeWork({ place: place(r.home), taskId: "t1", base });
  if (!("bundle" in got)) throw new Error(JSON.stringify(got));
  expect(sh(r.home, "status", "--porcelain")).toBe(before);
  expect(await putWork({ place: place(r.worker), taskId: "t1", ...got })).toEqual({ ok: true, kept: "refs/ducter/carried/t1-before" });
  expect(sh(r.worker, "status", "--porcelain")).toBe(before);
  expect(sh(r.worker, "rev-parse", "HEAD")).toBe(sh(r.home, "rev-parse", "HEAD"));
  expect(sh(r.worker, "show", "refs/ducter/carried/t1-before:mine.txt")).toBe("mine");
  expect(existsSync(join(r.worker, "secret.env"))).toBe(false);
});

test("a branch with commits of its own there is never reset", async () => {
  const r = repos();
  const place = (p: string) => ({ kind: "repo", repoPath: "/none", worktree: p, branch: "main" }) as Place;
  const base = sh(r.home, "rev-parse", "HEAD");
  writeFileSync(join(r.home, "new.ts"), "new\n");
  writeFileSync(join(r.worker, "theirs.ts"), "t\n");
  sh(r.worker, "add", ".");
  sh(r.worker, "commit", "-qm", "theirs");
  const got = await takeWork({ place: place(r.home), taskId: "t1", base });
  if (!("bundle" in got)) throw new Error("no bundle");
  expect(await putWork({ place: place(r.worker), taskId: "t1", ...got })).toEqual({ ok: false, why: "the branch here has commits of its own" });
  expect(existsSync(join(r.worker, "theirs.ts"))).toBe(true);
});

// ---------- a real move ----------

class Session implements HarnessSession {
  canSteer = true;
  sent: string[] = [];
  private done = false;
  private wake?: () => void;
  constructor(readonly id: string) {}
  busy() {
    return false;
  }
  async send(text: string) {
    this.sent.push(text);
  }
  async interrupt() {}
  async close() {
    this.done = true;
    this.wake?.();
  }
  events(): AsyncIterable<HarnessEvent> {
    const self = this;
    return {
      async *[Symbol.asyncIterator]() {
        while (!self.done) await new Promise<void>((r) => (self.wake = r));
      },
    };
  }
}

/** An agent whose sessions are files: a new one writes its own; a resume needs the file to be there. */
class Agent implements HarnessPort {
  nativeSessions = true as const;
  starts: SessionSpec[] = [];
  sessions: Session[] = [];
  refuse = false;
  constructor(private homeOf: (h: string) => string) {}
  async start(spec: SessionSpec) {
    this.starts.push(spec);
    const has = (id: string) => files(this.homeOf(spec.harness)).some((f) => f.includes(id) && f.endsWith(".jsonl"));
    if (spec.resumeSessionId && (this.refuse || !has(spec.resumeSessionId))) throw new Error(`No conversation found with session ID ${spec.resumeSessionId}`);
    const id = spec.resumeSessionId ?? `s${this.starts.length}-${spec.harness}`;
    if (!spec.resumeSessionId) putSession({ harness: spec.harness, home: this.homeOf(spec.harness), sessionId: id, cwd: spec.cwd, lines: [JSON.stringify({ uuid: "1", parentUuid: null, type: "user", cwd: spec.cwd, message: { role: "user", content: "codeword teal-heron" } })] });
    const s = new Session(id);
    this.sessions.push(s);
    return s;
  }
  async available() {
    return [];
  }
}

function computers(o: { old?: boolean } = {}) {
  const homes = (n: string) => (h: string) => {
    const p = join(dir, n, h === "codex" ? ".codex" : ".claude");
    mkdirSync(p, { recursive: true });
    return p;
  };
  const here = new Agent(homes("home-user")), there = new Agent(homes("worker-user"));
  homes("worker-user")("codex"), homes("worker-user")("claude-code");
  const pending = new Map<number, { resolve(v: any): void; reject(e: Error): void }>();
  const heard = new Map<string, (f: any) => void>();
  let n = 0;
  const host = createWorkerHost({
    dataDir: join(dir, "worker"),
    harness: there,
    mainBase: "https://ducter.example.com",
    deviceToken: "dvc.test",
    home: join(dir, "worker-user"),
    env: {},
    send(f: any) {
      if (f.t !== "res") return heard.get(f.key)?.(f);
      const p = pending.get(f.id);
      pending.delete(f.id);
      f.ok ? p?.resolve(f.result) : p?.reject(new Error(f.error));
    },
  });
  const link = {
    id: "w1",
    name: "Worker",
    online: () => true,
    call: (op: string, args: any) =>
      o.old && op === "carry"
        ? Promise.reject(new Error("unknown op carry"))
        : new Promise((resolve, reject) => {
            pending.set(++n, { resolve, reject });
            // Across a real socket everything is JSON.
            void host.handle(JSON.parse(JSON.stringify({ t: "req", id: n, op, args })));
          }),
    onSession: (key: string, fn: any) => (heard.set(key, fn), () => heard.delete(key)),
    onOnline: () => () => {},
  } as unknown as WorkerLink;
  core.workers = { link: (d) => (d === "w1" ? link : undefined), list: () => [] };
  const make = () => createRunner(core, { harness: here, newId: () => "tskcarry", parkIdleMs: 0, scratchBig: 1024, accountHome: (h) => homes("home-user")(h) });
  return { here, there, make, homes };
}
const step = (body: object) => core.log.append({ persona: "p1", stream: "task:tskcarry", origin: "task", kind: "task_event", body: { taskId: "tskcarry", ...body } as never });

async function atWork(o: { old?: boolean; harness?: string } = {}) {
  const r = repos();
  const c = computers(o);
  core.places = { moveTarget: async (_: string, d: string) => ({ ok: true as const, place: { kind: "repo", device: d, repoPath: d === "local" ? r.home : r.worker } as Place }) } as never;
  const runner = c.make();
  const card = await runner.openTask({ persona: "p1", title: "Rename billing", brief: "b", harness: o.harness ?? "claude-code", place: { kind: "repo", device: "local", repoPath: r.home } });
  await runner.whenStarted(card.taskId);
  const w = (core.tasks.get(card.taskId)!.place as Extract<Place, { kind: "repo" }>).worktree!;
  writeFileSync(join(w, "draft.ts"), "half done\n");
  writeFileSync(join(w, "README.md"), "# changed\n");
  step({ role: "user", from: "user", text: "Never touch the live database." });
  step({ role: "tool", tool: { name: "Bash", input: { command: "make test" }, output: "3 failed", ok: false } });
  return { ...c, r, runner, w, id: card.taskId };
}
const placeNow = () => core.tasks.get("tskcarry")!.place as Extract<Place, { kind: "repo" }>;

test("another computer, the same agent: its own conversation resumes there and its uncommitted files are there; and back again", async () => {
  const s = await atWork();
  expect(await s.runner.moveTask!(s.id, { device: "w1", name: "Worker" })).toMatchObject({ ok: true });
  const first = s.there.sessions[0]!;
  expect(s.there.starts[0]!.resumeSessionId).toBe(s.here.sessions[0]!.id);
  const now = placeNow().worktree!;
  expect(readFileSync(join(now, "draft.ts"), "utf8")).toBe("half done\n");
  expect(readFileSync(join(now, "README.md"), "utf8")).toBe("# changed\n");
  expect(sh(now, "status", "--porcelain").split("\n")).toHaveLength(2);
  expect(first.sent[0]).toContain("it is your own conversation");
  expect(first.sent[0]).toContain(`The steps above ran in ${s.w}. Here that folder is ${now}`);
  expect(first.sent[0]).toContain("The 2 files you hadn't committed came too");
  // The copy it left is clean, so coming back brings the newer work over it.
  expect(sh(s.w, "status", "--porcelain")).toBe("");
  writeFileSync(join(now, "draft.ts"), "nearly done\n");
  expect(await s.runner.moveTask!(s.id, { device: "local", name: "Home" })).toMatchObject({ ok: true });
  expect(readFileSync(join(s.w, "draft.ts"), "utf8")).toBe("nearly done\n");
  expect(s.here.starts.at(-1)!.resumeSessionId).toBe(first.id);
  await s.runner.dispose();
});

test("another agent on another computer: the record is its own session, and says whose work it is", async () => {
  const s = await atWork();
  expect(await s.runner.moveTask!(s.id, { device: "w1", name: "Worker" }, "codex")).toMatchObject({ ok: true });
  const id = s.there.starts[0]!.resumeSessionId!;
  const text = readFileSync(files(s.homes("worker-user")("codex")).find((f) => f.includes(id))!, "utf8");
  expect(text).toContain("Never touch the live database.");
  expect(text).toContain("3 failed");
  expect(s.there.sessions[0]!.sent[0]).toContain("the record of this task so far, done by Claude Code");
  await s.runner.dispose();
});

test("another agent here, and back: each has every step; one that can't open the record gets it as text", async () => {
  const s = await atWork();
  expect(await s.runner.switchBody!(s.id, "codex")).toMatchObject({ ok: true });
  expect(s.here.starts.at(-1)).toMatchObject({ harness: "codex", resumeSessionId: expect.any(String) });
  step({ role: "tool", tool: { name: "exec", input: "make fix", output: "all green", ok: true } });
  expect(await s.runner.switchBody!(s.id, "claude-code")).toMatchObject({ ok: true });
  const back = s.here.sessions.at(-1)!;
  expect(back.id).toBe("s1-claude-code");
  expect(back.sent[0]).toContain("all green");
  expect(back.sent[0]).not.toContain("3 failed"); // its own session has that
  expect(await s.runner.switchBody!(s.id, "pi")).toMatchObject({ ok: true });
  expect(s.here.sessions.at(-1)!.sent[0]).toContain("Never touch the live database.");
  await s.runner.dispose();
});

test("a session the other computer won't open: the record goes instead, the task never stops", async () => {
  const s = await atWork();
  s.there.refuse = true;
  expect(await s.runner.moveTask!(s.id, { device: "w1", name: "Worker" })).toMatchObject({ ok: true });
  const sent = s.there.sessions[0]!.sent[0]!;
  expect(sent).toContain("3 failed");
  expect(sent).toContain("The 2 files you hadn't committed came too");
  await s.runner.dispose();
});

test("an older worker: uncommitted work still stops the move, as before", async () => {
  const s = await atWork({ old: true });
  expect(await s.runner.moveTask!(s.id, { device: "w1", name: "Worker" })).toMatchObject({ ok: false });
  expect(readFileSync(join(s.w, "draft.ts"), "utf8")).toBe("half done\n");
  await s.runner.dispose();
});

test("Ducter restarted after the move, before the task's next turn: it still resumes its own conversation there", async () => {
  const s = await atWork();
  core.tasks.setState(s.id, "done", "parked");
  expect(await s.runner.moveTask!(s.id, { device: "w1", name: "Worker" })).toMatchObject({ ok: true });
  expect(s.there.starts).toHaveLength(0);
  await s.runner.dispose();
  const again = s.make();
  await again.send(s.id, "One more thing.", "turn", "user");
  for (let i = 0; i < 100 && !s.there.sessions[0]?.sent.length; i++) await Bun.sleep(20);
  expect(s.there.starts[0]!.resumeSessionId).toBe("s1-claude-code");
  expect(s.there.sessions[0]!.sent[0]).toContain("it is your own conversation");
  expect(s.there.sessions[0]!.sent[0]).toContain("One more thing.");
  await again.dispose();
});

test("a task's own folder: its files come, what a build makes again doesn't, a clone is named and its address never carries a sign-in", async () => {
  const d = join(dir, "scratch");
  mkdirSync(join(d, "node_modules"), { recursive: true });
  mkdirSync(join(d, "app"));
  writeFileSync(join(d, "node_modules", "x.js"), "x");
  writeFileSync(join(d, "notes.md"), "n");
  sh(join(d, "app"), "init", "-q");
  sh(join(d, "app"), "remote", "add", "origin", "https://user:tok@example.com/a.git");
  const got = await takeFiles(d);
  expect(got).toMatchObject({ files: 1, tar: expect.any(String), clones: [{ name: "app", origin: "https://example.com/a.git" }] });
});

test("D1196: what a task built on the computer it left goes at the next look, once nothing is written there; its files stay", async () => {
  const s = await atWork();
  const built = (n: string, hours: number) => {
    const p = join(dir, "main/scratch/tskcarry", n);
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, "CACHEDIR.TAG"), "Signature: 8a477f597d28d172789f06886806bc55");
    writeFileSync(join(p, "lib.a"), "x".repeat(20_000));
    const at = new Date(Date.now() - hours * 3600_000);
    utimesSync(p, at, at);
    return p;
  };
  const [old, fresh] = [built("rs/target", 7), built("js/target", 1)];
  writeFileSync(join(dir, "main/scratch/tskcarry/notes.md"), "mine\n");
  // D1330: it was tidied here once, and built again after: what that look left behind says nothing of these.
  writeFileSync(join(dir, "main/scratch/tskcarry/.ducter-tidied"), `${new Date(Date.now() - 9 * 3600_000).toISOString()} 4`);
  expect(await s.runner.moveTask!(s.id, { device: "w1", name: "Worker" })).toMatchObject({ ok: true });
  await s.runner.sweepArchive!();
  expect([existsSync(old), existsSync(fresh), existsSync(join(dir, "main/scratch/tskcarry/notes.md"))]).toEqual([false, true, true]);
});

test("D1330: what a task nobody knows any more built after its last look goes too, a day old; one looked at within the day isn't walked again", async () => {
  const s = await atWork();
  const at = (task: string, looked: number) => {
    const p = join(dir, "main/scratch", task, "target");
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, "CACHEDIR.TAG"), "Signature: 8a477f597d28d172789f06886806bc55");
    writeFileSync(join(p, "lib.a"), "x".repeat(20_000));
    const then = new Date(Date.now() - 30 * 3600_000);
    utimesSync(p, then, then);
    writeFileSync(join(p, "../.ducter-tidied"), `${new Date(Date.now() - looked * 3600_000).toISOString()} 4`);
    return p;
  };
  const [old, lately] = [at("gone1", 40), at("gone2", 2)];
  await s.runner.sweepArchive!();
  expect([existsSync(old), existsSync(lately)]).toEqual([false, true]);
});

test("D1330: on a nearly full disk what a moved task built goes after an hour, as everybody's does", async () => {
  const s = await atWork();
  const [idle, fresh] = [[2, "rs/target"], [0, "js/target"]].map(([hours, n]) => {
    const p = join(dir, "main/scratch/tskcarry", n as string);
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, "CACHEDIR.TAG"), "Signature: 8a477f597d28d172789f06886806bc55");
    const at = new Date(Date.now() - (hours as number) * 3600_000);
    utimesSync(p, at, at);
    return p;
  }) as [string, string];
  expect(await s.runner.moveTask!(s.id, { device: "w1", name: "Worker" })).toMatchObject({ ok: true });
  (core as { deviceLook?: (id: string) => unknown }).deviceLook = () => ({ diskFree: 7 * 1024 ** 3, diskTotal: 150 * 1024 ** 3 });
  await s.runner.sweepArchive!();
  expect([existsSync(idle), existsSync(fresh)]).toEqual([false, true]);
});
