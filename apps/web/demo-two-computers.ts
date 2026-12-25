// D1165: a home and two other computers, each with accounts of its own, as a demo core both clients
// read: Claude Code is used up at home and has room on mini; tasks wait for their own computer's reset;
// Compact now works on mini and is refused by studio's older Ducter; the / list of a task on mini has
// its agent's own commands; a draft PR whose computer never answered; a task whose last session won't end. Real core, real socket; the
// runner is a stub and the other computers are two sockets that say hello.
//   DUCTER_PORT=7571 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh bun apps/web/demo-two-computers.ts
import { RefusedError, refuse, refusalSaid } from "@ducter/protocol/src/refusals.ts";
import type { AccountUsage, Bodies, Place } from "@ducter/protocol";
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const w = (z: string, e: string) => (zh ? z : e);
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const usage = (account: string, plan: string, five: [number, number], week: [number, number]): AccountUsage => ({
  harness: "claude-code", plan, account, at: at(0), limited: five[0] >= 1,
  windows: [{ id: "five_hour", label: "Current session", used: five[0], resetsAt: at(five[1]) }, { id: "seven_day", label: "Current week", used: week[0], durationMs: 604_800_000, resetsAt: at(week[1]) }],
});
const atHome = usage("ada@example.com", "max", [1, 92], [0.71, 3 * 1440]);
const onMini = usage("ada@studio.example", "pro", [0.38, 210], [0.22, 5 * 1440]);

const agents = [{ harness: "claude-code", installed: true, loggedIn: true, version: "2.3.1", how: "native" }];
const core = startCore({
  ooSource: noOo, push: false, persona: { id: "default", name: "Ducter", identity: "" }, hostname: "127.0.0.1", platform: "linux", port: Number(process.env.DUCTER_PORT ?? 7571),
  update: { homeName: "home-server", autoEveryMs: 0, run: () => new Promise(() => {}) } as never,
  deviceProbes: { cua: async () => ({ missing: "demo" }), native: async () => undefined, harnesses: async () => agents as never, kind: async () => "server" },
});
const log = core.log;
const ev = (id: string, b: Omit<Bodies["task_event"], "taskId">) => log.append({ stream: `task:${id}`, origin: "task", kind: "task_event", body: { taskId: id, ...b } } as never);

const own = [
  { name: "release-notes", description: w("按上个版本以来合并的 PR 写发布说明", "Write release notes from the PRs merged since the last version"), source: "project" },
  { name: "bench-wal", description: w("跑一遍 WAL 基准，和 main 比 p99", "Run the WAL bench and compare its p99 with main"), source: "project" },
  { name: "review", description: w("看一遍这个分支的改动", "Review this branch's changes"), source: "builtin" },
];
core.setRunner({
  ...stubRunner(core),
  harness: { start: async () => ({}) as never, available: async () => [], accountUsage: async () => ({ usage: atHome }) },
  native: async () => ({ harness: "claude-code", commands: own }),
  openPr: async () => refuse("device_silent", { device: "mini" }),
  async send(taskId: string, text: string, _mode: unknown, _from: unknown, clientId?: string) {
    if (taskId === "t_old" && text === "/compact") throw new RefusedError(refuse("device_old", { device: "studio" }, [{ do: "update", device: "studio" }]).refusal);
    ev(taskId, { role: "user", from: "user", text, ...(clientId ? { clientId } : {}) } as never);
    if (text === "/compact") setTimeout(() => (ev(taskId, { role: "system", text: "compaction completed", raw: { kind: "compaction_ended", outcome: "completed", before: 152_000, after: 31_000 } } as never), ev(taskId, { role: "system", raw: { kind: "context", contextTokens: 31_000, contextWindow: 200_000, compactAt: 167_000 } } as never)), Number(process.env.DEMO_COMPACT_MS ?? 4000));
    return { delivered: "prompted" };
  },
} as never);
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" });

const ids: Record<string, string> = {};
for (const [name, version] of [["mini", undefined], ["studio", "0.1.240"]] as const) {
  const r = core.devices.redeem(core.devices.createCode({ kind: "worker" }).code, { name, platform: "darwin-arm64", computer: name } as never) as unknown as { token: string; device: { id: string } };
  ids[name] = r.device.id;
  const ws = new WebSocket(`ws://127.0.0.1:${core.port}/worker`, { headers: { authorization: `Bearer ${r.token}` } } as never);
  ws.onmessage = (m) => {
    const f = JSON.parse(String(m.data)) as { t: string; id?: number; op?: string };
    if (f.t !== "req") return;
    if (f.op === "accountUsage" && name === "mini") return ws.send(JSON.stringify({ t: "res", id: f.id, ok: true, result: { usage: onMini } }));
    ws.send(JSON.stringify({ t: "res", id: f.id, ok: false, error: `unknown op ${f.op}` }));
  };
  await new Promise<void>((ok) => (ws.onopen = () => ok()));
  ws.send(JSON.stringify({ t: "hello", os: "darwin", arch: "arm64", kind: "desktop", version: version ?? (await import("@ducter/protocol/src/version.ts")).DUCTER_VERSION, alwaysOn: true, abilities: [], harnesses: agents.map(({ harness, ...h }) => ({ id: harness, ...h })) }));
}
await Bun.sleep(150);

const repo = (device: string, branch: string): Place => ({ kind: "repo", device: ids[device] ?? device, repoPath: "/Users/ada/dev/hawdb", worktree: `/Users/ada/dev/hawdb/.worktrees/${branch}`, branch: `ducter/${branch}`, baseBranch: "main", hasRemote: true });
const open = async (id: string, title: string, place: Place) => {
  log.append({ stream: `task:${id}`, origin: "you", kind: "task_open", body: { taskId: id, title, project: "HawDB", place, harness: "claude-code", model: "opus", brief: title, origin: "you" } });
  core.tasks.setState(id, "working", "hot");
  await Bun.sleep(20);
};
const context = (id: string, tokens: number) => {
  ev(id, { role: "system", raw: { kind: "context", contextTokens: tokens, contextWindow: 200_000, compactAt: 167_000 } });
};
const waits = async (id: string, minutes: number) => {
  log.append({ stream: "channel", origin: "waiter", kind: "waiter", body: { waiterId: `w_${id}`, taskId: id, wakes: "task", reason: w("Claude Code 的额度恢复", "Claude Code's limit resets"), state: "armed", at: at(minutes), limit: { harness: "claude-code", resetKnown: true } } as Bodies["waiter"] } as never);
  core.tasks.setState(id, "blocked", "parked");
};
const found = w("fsync 开着时 p99 是 4.1 ms，比 main 慢 0.3 ms。瓶颈在每次提交都刷盘，接着试批量提交。", "With fsync on, p99 is 4.1 ms, 0.3 ms slower than main. Each commit flushes on its own, so next I try group commit.");
await open("t_home", w("跑完 WAL 基准测试，给出 p99", "Run the WAL bench and report the p99"), repo("local", "wal-bench"));
ev("t_home", { role: "assistant", text: found });
context("t_home", 88_000);
await waits("t_home", 92);
await open("t_home2", w("更新 0.9 的 changelog", "Update the 0.9 changelog"), repo("local", "changelog-09"));
await waits("t_home2", 92);
await open("t_st1", w("整理 PR #1592 的评审意见", "Sort out the review comments on PR #1592"), repo("studio", "review-1592"));
await waits("t_st1", 25);
await open("t_st2", w("给 checkpoint 加一个恢复测试", "Add a recovery test for checkpoints"), repo("studio", "checkpoint-recovery"));
await waits("t_st2", 25);
await open("t_mini", w("把提交改成批量刷盘", "Make commits flush in groups"), repo("mini", "group-commit"));
ev("t_mini", { role: "assistant", text: found });
context("t_mini", 152_000);
core.tasks.setState("t_mini", "needs_you", "warm");
await open("t_old", w("看看 compaction 为什么会丢 tombstone", "Find out why compaction drops tombstones"), repo("studio", "tombstones"));
ev("t_old", { role: "assistant", text: w("复现了：两个 SST 的范围正好相接时，靠后的 tombstone 被当成重复的丢掉。", "Reproduced: when two SST ranges touch exactly, the later tombstone is dropped as a duplicate.") });
context("t_old", 149_000);
core.tasks.setState("t_old", "needs_you", "warm");
await open("t_pr", w("安装页写清楚需要哪个 Rust 版本", "The install page says which Rust it needs"), repo("mini", "install-rust"));
log.append({ stream: "task:t_pr", origin: "task", kind: "report", body: { taskId: "t_pr", state: "done", summary: w("安装页写了需要的 Rust 版本。", "The install page names the Rust version."), questions: [], evidence: [], branch: { commits: 1, uncommitted: false, files: 1, adds: 6, dels: 1 } } } as never);
core.tasks.setState("t_pr", "done", "parked");
// A job kept Compact now from running; then its last session wouldn't end.
await open("t_end", w("把 manifest 的读写拆开", "Split manifest reads from writes"), repo("mini", "manifest-split"));
ev("t_end", { role: "assistant", text: w("读的一半拆好了，写的一半还在跑测试。", "The read half is split; the write half's tests are still running.") });
const job = refuse("job_running").refusal;
ev("t_end", { role: "system", from: "runner", text: `could not compact: ${refusalSaid(job, "en")}`, raw: { slash: "compact", failed: refusalSaid(job, "en"), refusal: job } } as never);
ev("t_end", { role: "system", from: "runner", text: "its last session on mini hasn't ended yet; it goes on once that has", raw: { closing: { name: "mini" } } } as never);
core.tasks.setState("t_end", "blocked", "parked", "device:closing:mini");

console.log(`[demo] D1165 two computers (${zh ? "zh" : "en"}) at http://127.0.0.1:${core.port}/app`);
process.on("SIGINT", async () => {
  await core.stop();
  process.exit(0);
});
