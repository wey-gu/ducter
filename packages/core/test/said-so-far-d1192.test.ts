// D1192: the work is held to what the person has said, not to its first brief. On hel a task over a
// weekend had each correction said as "this round only" and dropped when the round ended, while every
// round and every compaction (122 of them) began again from the opening brief; an Auto made later for a
// wait then said that same brief back as something the person "already said". The words here are made up.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Runner, TaskCard } from "@ducter/protocol";
import { FakeClock } from "../src/clock.ts";
import { startCore, type Core } from "../src/core.ts";
import { markWords } from "@ducter/protocol/src/marked-note.ts";
import { judgePrompt } from "../src/judge.ts";
import { lookPrompt } from "../src/fresh-look.ts";
import { newestFirst, OLDER_CHARS, NEWEST_CHARS, OLDER_ROOM, saidSoFar, saidText, tokensOf } from "../src/said-so-far.ts";
import type { KeepMovingAsk } from "../src/keeps.ts";
import type { Judge } from "../src/waiters.ts";
import { afterCompaction } from "../../runner/src/brief.ts";
import { tempDir, tick } from "./helpers.ts";

const MIN = 60_000;
const NOW = Date.parse("2026-12-20T03:00:00Z");
const T = "tgarden1";
const BRIEF = "给社区菜园做一个浇水日历，只做网页，按周显示。每 45 分钟看一遍邻居的新反馈。";
const FIX = "日历要能按人看，别再打磨按周的那一页了。";
const ONCE = "先把今天的天气接口修好。";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});
const flush = async () => {
  for (let i = 0; i < 40; i++) await tick();
};

function boot(o: { dir?: string; clock?: FakeClock; judge?: Judge; movingAsk?: KeepMovingAsk } = {}) {
  const t = o.dir ? undefined : tempDir();
  const dir = o.dir ?? join(t!.dir, "data");
  const clock = o.clock ?? new FakeClock(NOW);
  const core: Core = startCore({ dataDir: dir, port: 0, push: false, batchMs: 5, clock, defaultDelayMs: 60_000, ...(o.judge ? { work: { judge: o.judge } } : {}), ...(o.movingAsk ? { keeps: { endAsk: async () => ({ none: true, work: "菜园日历做好" }), movingAsk: o.movingAsk } } : {}) });
  let up = true;
  const stop = async () => {
    if (up) await core.stop();
    up = false;
  };
  if (t) stops.push(t.cleanup);
  stops.push(stop);
  core.settings.set({ language: "zh" });
  core.setPartner({ onTrigger: () => {} });
  const woke: string[] = [];
  core.setRunner({
    harness: { start: async () => Promise.reject(new Error("no model in this test")), available: async () => [] },
    openTask: async (): Promise<TaskCard> => Promise.reject(new Error("no")),
    send: async (taskId: string, text: string) => {
      woke.push(text);
      core.tasks.setState(taskId, "working", "hot");
      return { delivered: "prompted" as const };
    },
    interrupt: async () => {},
    drop: async () => {},
  } as unknown as Runner);
  return { core, clock, dir, woke, stop };
}
type Boot = ReturnType<typeof boot>;

const open = (b: Boot) => {
  b.core.log.append({ stream: `task:${T}`, origin: "partner", kind: "task_open", body: { taskId: T, title: "菜园日历", project: "", place: { kind: "none", device: "local" }, harness: "codex", brief: BRIEF } } as never);
  b.core.tasks.setState(T, "working", "hot");
};
const hear = (b: Boot, text: string, body: Partial<Bodies["task_event"]>) => b.core.log.append({ stream: `task:${T}`, origin: "task", kind: "task_event", body: { taskId: T, role: "user", text, ...body } } as never);
const passed = (b: Boot, text: string, once?: true) => hear(b, text, { from: "partner", conversation: true, ...(once ? { once } : {}) });
const report = (b: Boot, state: Bodies["report"]["state"], summary = "做了一轮。") => b.core.log.append({ stream: `task:${T}`, origin: "task", kind: "report", body: { taskId: T, state, summary, questions: [], evidence: [] } } as never);
const partner = async (b: Boot, args: { also?: string; [k: string]: unknown }) => {
  // They asked for it, and the reading of their words says so (D1221).
  b.core.keeps!.setWordsAsk(async () => ({ theirs: true, wider: [] }));
  if (args.also) b.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: args.also } });
  return b.core.mcp.call({ role: "partner" } as never, "keep_change", args) as Promise<Record<string, unknown>>;
};
const rest = async (b: Boot) => {
  await b.core.mcp.call({ role: "task", taskId: T } as never, "wait_for", { reason: "45 分钟后再看", afterMinutes: 45 });
  b.core.tasks.setState(T, "blocked", "warm");
  await flush();
  b.core.keeps.sync();
};
const nextRound = async (b: Boot) => {
  await rest(b);
  b.clock.advance(46 * MIN);
  await flush();
  return b.woke.at(-1)!;
};
// D1220: the runner puts the record in by itself (runner/src/told.ts): what a session that has none of it hears.
const saidNow = (b: Boot, id = T) => b.core.record!(id).text;
const compacted = (b: Boot) => [saidNow(b), afterCompaction(BRIEF, "做到第三步")].filter(Boolean).join("\n\n");
const ofTask = (b: Boot) => b.core.keeps.get(b.core.keeps.ofTask(T)!.id)!;

test("a correction holds past the end of its round and after a compaction; one for this round only does not", async () => {
  const b = boot();
  open(b);
  await nextRound(b);
  expect(await partner(b, { id: T, also: FIX })).toMatchObject({ ok: true });
  expect(await partner(b, { id: T, also: ONCE, once: true })).toMatchObject({ ok: true, roundAsk: ONCE });
  const during = compacted(b);
  expect(during).toContain(FIX);
  expect(during).toContain(ONCE);

  const wake = await nextRound(b);
  expect(wake).toContain("Ducter 给过你的那一份");
  expect(wake).not.toContain(ONCE);
  // D1220: a round says neither the list nor the brief again.
  expect(wake).not.toContain(FIX);
  expect(wake).not.toContain(BRIEF);
  const after = compacted(b);
  expect(after).toContain(FIX);
  expect(after).not.toContain(ONCE);
  expect(after.indexOf(FIX)).toBeLessThan(after.indexOf("<brief>"));
  // The brief is said once, as how it began.
  expect(after.split(BRIEF)).toHaveLength(2);
  expect(after).toContain("How this task began");
});

test("a plain task hears it after a compaction, in a new session and on another computer; Ducter's own wakes are no words of theirs", () => {
  const b = boot();
  open(b);
  expect(saidNow(b)).toBe("");
  hear(b, "要能在手机上看。", { from: "user" });
  passed(b, FIX);
  hear(b, "第 3 次。目标：「日历」。接着做。", { from: "partner" });
  hear(b, "Report status via report_to_main.", { from: "runner" });
  hear(b, "/compact", { from: "user" });
  const now = saidNow(b);
  expect(now.indexOf(FIX)).toBeLessThan(now.indexOf("要能在手机上看。"));
  // Passed on stays passed on: it is no permission.
  expect(now).toContain(`转达：「${FIX}」`);
  expect(now).toContain("对方说：「要能在手机上看。」");
  expect(now).toContain("不算对方亲口给的许可");
  expect(now).not.toContain("第 3 次");
  expect(now).not.toContain("report_to_main");
  expect(now).not.toContain("/compact");
});

test("words passed on for one time are gone once that turn of work ends, and still count for a reader of its report", () => {
  const b = boot();
  open(b);
  passed(b, ONCE, true);
  report(b, "progress");
  expect(compacted(b)).toContain(ONCE);
  report(b, "done");
  expect(saidNow(b)).toBe("");
  expect(b.core.keeps.wordsOf(T, { atReport: true }).map((x) => x.text)).toEqual([ONCE]);
});

test("an Auto made late starts from what was said, and a restart changes none of it", async () => {
  const b = boot();
  open(b);
  hear(b, FIX, { from: "user" });
  const wake = await nextRound(b);
  expect(ofTask(b).from.kind).toBe("loop");
  expect(wake).toContain("现在的要求");
  expect(saidNow(b)).toContain(`对方说：「${FIX}」`);
  const now = saidNow(b);
  await b.stop();
  const again = boot({ dir: b.dir, clock: b.clock });
  expect(saidNow(again)).toBe(now);
});

test("what was added to an Auto still holds for its task after the Auto ended", async () => {
  const b = boot();
  open(b);
  await nextRound(b);
  await partner(b, { id: T, also: FIX });
  await partner(b, { id: T, action: "stop" });
  expect(ofTask(b).life).toBe("stopped");
  expect(saidNow(b)).toContain(FIX);
});

test("the opening brief is never said back as something the person said since", async () => {
  const asked: Parameters<KeepMovingAsk>[0][] = [];
  const b = boot({
    movingAsk: async (w) => {
      asked.push(w);
      return { moving: false, held: "等确认范围", said: [w.rules[0]!.id] };
    },
  });
  open(b);
  for (let n = 0; n < 8; n++) {
    await nextRound(b);
    report(b, "progress", `第 ${n} 轮，还在等。`);
    await flush();
  }
  b.core.keeps.sync();
  await flush();
  expect(asked.length).toBeGreaterThan(0);
  // As old as the task, not as the Auto.
  expect(asked[0]!.rules[0]).toMatchObject({ text: BRIEF, at: b.core.log.read({ stream: `task:${T}`, kinds: ["task_open"] })[0]!.ts });
  expect(ofTask(b).moving?.told).toBeUndefined();
  expect(await nextRound(b)).not.toContain("对方已经说过");
  expect(b.woke.join("\n")).not.toContain("对方已经说过");
});

test("a reading kept from before, holding the brief as told, says nothing back either", async () => {
  const b = boot();
  open(b);
  await nextRound(b);
  const k = ofTask(b);
  const at = new Date(b.clock.now()).toISOString();
  b.core.log.append({ stream: `keep:${k.keepId}`, origin: "system", kind: "keep", body: { ...k, moving: { at, round: "r", held: "等", under: `${k.keepId}@${k.editedAt ?? ""}`, told: [{ at, text: BRIEF }, { at, text: FIX }] } } } as never);
  await b.stop();
  const again = boot({ dir: b.dir, clock: b.clock });
  const text = saidNow(again);
  expect(text).toContain("对方已经说过");
  expect(text.match(/对方已经说过/g)).toHaveLength(1);
  expect(text).toContain(FIX);
});

test("a one-round ask kept from before D1192 still reads as one round's", async () => {
  const b = boot();
  open(b);
  await rest(b);
  const k = ofTask(b);
  b.core.log.append({ stream: `keep:${k.keepId}`, origin: "system", kind: "keep", body: { ...k, next: { text: ONCE, at: k.createdAt } } } as never);
  await b.stop();
  const again = boot({ dir: b.dir, clock: b.clock });
  again.clock.advance(46 * MIN);
  await flush();
  expect(again.woke.at(-1)).toContain(ONCE);
  expect(await nextRound(again)).not.toContain(ONCE);
});

test("the newest is whole, older ones are shortened with where to read them, and what doesn't fit is counted", () => {
  const b = boot();
  open(b);
  const long = (n: number) => `第${n}条：${"花".repeat(OLDER_CHARS + 200)}尾${n}`;
  for (let n = 1; n <= 60; n++) passed(b, long(n));
  const said = saidSoFar(b.core.log, T);
  const text = saidText(said, "zh", (at) => at);
  expect(text).toContain(long(60));
  expect(text).toContain(long(59));
  expect(text).toContain(long(58));
  expect(text).toContain("第1条");
  expect(text).not.toContain("尾1」");
  expect(text).toContain(`log_read stream "task:${T}" fromSeq ${said.at(-1)!.seq} limit 1`);
  const shown = [...text.matchAll(/第(\d+)条/g)].length;
  expect(shown).toBeLessThan(60);
  expect(text).toContain(`还有 ${60 - shown} 句也算数`);
  expect(text).toMatch(new RegExp(`fromSeq 分别是 [\\d, …]*${said[3]!.seq}。`));
  expect(tokensOf(text)).toBeLessThan(OLDER_ROOM + 2_000);
  expect(saidText(said, "en", (at) => at)).toContain(`${60 - shown} more still hold and don't fit here`);
});

test("the goal's judge and the fresh look read the same words", async () => {
  const seen: Parameters<Judge>[0][] = [];
  const b = boot({ judge: async (q) => (seen.push(q), { met: false, reason: "还没" }) });
  open(b);
  passed(b, FIX);
  await b.core.mcp.call({ role: "partner" } as never, "keep_going", { taskId: T, condition: "日历能用" });
  report(b, "done", "按周的那一页更好看了。");
  await flush();
  expect(seen[0]?.said?.map((x) => x.text)).toEqual([FIX]);
  expect(judgePrompt(seen[0]!)).toContain(FIX);
  expect(judgePrompt({ condition: "c", question: "q", data: "d" })).not.toContain("<said>");
  const told = Array.from({ length: 16 }, (_, n) => ({ relayed: `第${n}句${n < 14 ? "花".repeat(1_200) : ""}` }));
  const p = lookPrompt({ asked: BRIEF, told, summary: "好了" });
  expect(p).toContain("第15句");
  expect(p).toContain("3 earlier things");
});

test("the words of several tasks read as one record, each pointing at its own task", () => {
  const w = (seq: number, taskId: string, text: string, own = false) => ({ seq, taskId, at: `t${seq}`, text, own });
  const all = newestFirst([w(1, "ta", "按人看", true), w(4, "ta", "花".repeat(NEWEST_CHARS * 2)), w(3, "tb", "按人看"), w(9, "tb", "要能在手机上看")]);
  expect(all.map((x) => [x.seq, x.own])).toEqual([[9, false], [4, false], [3, true]]);
  expect(saidText(all, "zh", (at) => at)).toContain('stream "task:ta" fromSeq 4');
});

// D1198: one text of the partner's holds the person's words and its own note, and is read as the two.
test("passed-on words are the person's own, the note beside them is marked, and order is by when they were said", () => {
  const b = boot();
  open(b);
  hear(b, "周末也要显示", { from: "user", at: "2026-12-20T03:10:00.000Z" } as never);
  passed(b, markWords({ who: "Ducter", words: [{ text: "名字写全", at: "2026-12-20T02:00:00.000Z", earlier: true }, { text: "字再大一号", at: "2026-12-20T03:05:00.000Z" }], note: "The page is src/calendar.tsx." }));
  const said = newestFirst(saidSoFar(b.core.log, T, []));
  expect(said.filter((x) => !x.note).map((x) => [x.text, x.own])).toEqual([["周末也要显示", true], ["字再大一号", true], ["名字写全", true]]);
  expect(said.find((x) => x.note)).toMatchObject({ text: "The page is src/calendar.tsx.", own: false });
  const text = saidText(said, "zh", (at) => at.slice(11, 16));
  expect(text).toContain("备注：「The page is src/calendar.tsx.」");
  expect(text).toContain("对方说：「字再大一号」");
  expect(text).not.toContain("user-words");
});

// Found by a check of 0.1.331: the opening brief keeps every line for good, so a permission taken out of an Auto
// in rounds was said nowhere to its agent, neither as news nor in the list a new session gets.
for (const how of ["a paragraph", "a line inside one"] as const)
  test(`D1220: ${how} of what an Auto began with, taken out, is told as out, stays so, and is told back`, async () => {
    const may = "错别字的留言可以自己改。";
    const brief = how === "a paragraph" ? `${BRIEF}\n\n${may}\n\n别的先问我。` : `${BRIEF}\n${may}\n别的先问我。`;
    let b = boot();
    b.core.log.append({ stream: `task:${T}`, origin: "partner", kind: "task_open", body: { taskId: T, title: "浇水日历", project: "", place: { kind: "none", device: "local" }, harness: "codex", brief } } as never);
    b.core.tasks.setState(T, "working", "hot");
    await b.core.mcp.call({ role: "task", taskId: T }, "wait_for", { reason: "45 分钟后再看", afterMinutes: 45 });
    b.core.tasks.setState(T, "blocked", "warm");
    await flush();
    b.core.keeps.sync();
    const id = b.core.keeps.ofTask(T)!.id;
    const had = b.core.record(T);
    expect(had.text).not.toContain("拿掉");
    const said = b.core.keeps.get(id)!.said;
    await b.core.keeps.change(id, { said: said.replace(how === "a paragraph" ? `${may}\n\n` : `${may}\n`, "") }, { by: "you" });
    const out = b.core.record(T, { since: had.mark });
    expect(out.news).toContain(`最初交代里的这一句已经拿掉，不再算数：「${may}」`);
    expect(out.text).toContain(`已经拿掉，不再算数：「${may}」`);
    // Only what is gone: the lines that stay are never said to be out.
    expect(out.text).not.toContain("不再算数：「别的先问我。");
    expect(b.core.record(T, { since: out.mark }).news).toBe("");
    // A new start of Ducter, and an agent whose mark is from before this was told.
    await b.stop();
    b = boot({ dir: b.dir, clock: b.clock });
    expect(b.core.record(T).text).toContain(`已经拿掉，不再算数：「${may}」`);
    expect(b.core.record(T, { since: had.mark }).news).toContain(may);
    await b.core.keeps.change(id, { said }, { by: "you" });
    const back = b.core.record(T, { since: out.mark });
    expect(back.news).toContain(`最初交代里的这一句又算数了：「${may}」`);
    expect(back.news).not.toContain("不再算数");
    expect(back.text).not.toContain("拿掉");
  });
