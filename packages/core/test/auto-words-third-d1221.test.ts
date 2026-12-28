// D1221 after its third check: what lands late, what an old yes still allows, what is taken back by
// talking, and what a change costs on an Auto that has run for long. Made-up words throughout.
import { expect, test } from "bun:test";
import { againText, goneThrough, recordOf, refusedOn, wordsThatCount, type KeepWordsAsk } from "../src/auto-words.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";
import { boot, FILE, home, NEW, OLD, reading, settle, stops } from "./auto-words-home.ts";
import { tick } from "./helpers.ts";

const REFUND = "检查过了就自己把退款发出去。";
type Home = ReturnType<typeof boot>;
const wait = (n: number) => new Promise((r) => setTimeout(r, n));
/** A thing to wait on, let go by hand. */
const gate = () => {
  let open!: () => void;
  return { shut: new Promise<void>((r) => (open = r)), open: () => open() };
};
const until = async (f: () => boolean) => {
  for (let i = 0; i < 400 && !f(); i++) await wait(5);
  expect(f()).toBe(true);
};
const setCards = (b: Home) => b.core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 }).map((e) => e.body as { decisionId: string; keep?: { ask?: string } }).filter((d) => d.keep?.ask === "set");
const brief = (b: Home, id: string) => {
  const from = b.now(id).from;
  return from.kind === "routine" ? b.core.work.routines.get(from.routineId)!.brief : "";
};
const theirs: KeepWordsAsk = async () => ({ theirs: true, wider: [] });

test("a rewrite of its brief that lands after a newer change is dropped: what was taken out stays out", async () => {
  for (const by of ["talk", "hand"] as const) {
    const b = boot(home());
    const k = await b.make();
    const slow = gate();
    let begun = false;
    b.slow.brief = async (w) => {
      if (w.said.includes(REFUND)) (begun = true), await slow.shut;
      return `BRIEF OF: ${w.said}`;
    };
    b.say(`加一条：${REFUND}`);
    const first = b.call({ id: k.keepId, also: REFUND }, true);
    await until(() => begun);
    if (by === "hand") await b.core.keeps!.change(k.keepId, { said: OLD }, { by: "you" });
    else b.say("改回去"), await b.call({ id: k.keepId, words: { undo: true } }, true);
    slow.open();
    await first;
    expect(b.now(k.keepId).said).toBe(OLD);
    expect(brief(b, k.keepId)).not.toContain(REFUND);
  }
});

test("a limit added by hand ends an older Go that never went in", async () => {
  const b = boot(home(), reading({ wide: "退款发出去" }));
  const k = await b.make();
  b.task("t1"), b.answered("t1"), b.report("t1", FILE, `${OLD}\n\n${REFUND}`);
  const put = () => b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } });
  expect(await put()).toMatchObject({ asked: true });
  await b.core.keeps!.change(k.keepId, { said: `${OLD}\n\n月底对账。` }, { by: "file", commit: "abc" });
  b.press(b.cards()[0]!.decisionId);
  await settle();
  await b.core.keeps!.change(k.keepId, { also: "退款一律先问我，别自己发。" }, { by: "you" });
  b.core.log.append({ stream: "task:t1", origin: "system", kind: "task_event", body: { taskId: "t1", role: "user", from: "ducter", text: againText(b.now(k.keepId), "zh") } });
  b.report("t1", FILE, `${b.now(k.keepId).said}\n\n${REFUND}`);
  expect(await put()).toMatchObject({ asked: true });
  expect(b.now(k.keepId).said).not.toContain(REFUND);
});

test("taking out the last thing they had put in needs no card; an older limit, or words about something else, still does", async () => {
  // The ordinary reading finds a limit going and nobody asking for just that, as the real one did two times in three.
  const judge = (plain: boolean): KeepWordsAsk => async (w) => (w.undo ? { theirs: plain && w.asked.join() === "算了，把刚才那条去掉", wider: [] } : { theirs: true, wider: w.lines.filter((l) => l.removed).map((l) => ({ id: l.id, asked: false })) });
  const CHECK = "发货前先让用户看一眼。";
  const with1 = async (say: string, plain = true) => {
    const b = boot(home());
    const k = await b.make();
    b.say("加一条，发货前先让我看一眼");
    await b.call({ id: k.keepId, also: CHECK }, true);
    b.core.keeps!.setWordsAsk(judge(plain));
    b.say(say);
    return { b, k };
  };
  const { b, k } = await with1("算了，把刚才那条去掉");
  expect(await b.call({ id: k.keepId, words: { find: CHECK, text: "" } }, true)).toMatchObject({ ok: true, undone: true });
  expect(b.now(k.keepId).said).toBe(OLD);
  expect(b.cards()).toHaveLength(0);
  const o = await with1("今天有几单？");
  expect(await o.b.call({ id: o.k.keepId, words: { find: CHECK, text: "" } }, true)).toMatchObject({ asked: true });
  const p = await with1("算了，把刚才那条去掉");
  expect(await p.b.call({ id: p.k.keepId, words: { find: "私下的一条：周末不要发消息。", text: "" } }, true)).toMatchObject({ asked: true });
});

test("what they type on the settings card is their word for one change, as on the words card", async () => {
  const b = boot(home());
  const k = await b.make();
  expect(await b.call({ id: k.keepId, action: "every", minutes: 30 })).toMatchObject({ asked: true });
  // A tap says no more than yes to that card.
  b.press(setCards(b).at(-1)!.decisionId, "reply", { text: "半小时太勤了，每两小时一次" });
  expect(await b.call({ id: k.keepId, action: "every", minutes: 120 })).toMatchObject({ ok: true, changed: [expect.objectContaining({ field: "every" })] });
  expect(setCards(b)).toHaveLength(1);
  expect(wordsThatCount(b.core.log, k.keepId, () => true).join()).toContain("They answered: 半小时太勤了");
  // Once: the next one, in a turn they didn't open, is asked.
  expect(await b.call({ id: k.keepId, action: "every", minutes: 60 })).toMatchObject({ asked: true });
  // Nor does another program's answer count.
  b.press(setCards(b).at(-1)!.decisionId, "reply", { text: "每小时一次", relayed: { by: "cli" } as never });
  expect(await b.call({ id: k.keepId, action: "every", minutes: 60 })).toMatchObject({ asked: true });
});

test("a task's newer text that leaves out what was joined to its card says so", async () => {
  const b = boot(home(), reading({ theirs: false }));
  const k = await b.make();
  b.task("t1"), b.report("t1", FILE, NEW);
  const put = () => b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } });
  await put();
  b.say("周末那条改成周日不要发消息");
  await b.call({ id: k.keepId, words: { find: "周末不要发消息", text: "周日不要发消息" } }, true);
  b.report("t1", FILE, `${NEW}\n\n月底对账。`);
  const r = await put();
  expect(r).toMatchObject({ asked: true, waits: expect.arrayContaining([expect.stringContaining("周日不要发消息")]) });
  expect(b.cards().at(-1)!.question).not.toContain("周日不要发消息");
  // Made again, it is on the card with the newer text.
  await b.call({ id: k.keepId, words: { find: "周末不要发消息", text: "周日不要发消息" } }, true);
  expect(b.cards().at(-1)!.question).toContain("周日不要发消息");
  expect(b.cards().at(-1)!.question).toContain("月底对账。");
  // The same text again loses nothing, and says nothing.
  const c = boot(home(), reading({ theirs: false }));
  const j = await c.make();
  c.task("t1"), c.report("t1", FILE, NEW);
  await c.call({ id: j.keepId, words: { task: "t1", file: "merged.md" } });
  expect(await c.call({ id: j.keepId, words: { task: "t1", file: "merged.md" } })).not.toHaveProperty("waits");
});

test("a card answered while the next change is read: that one is asked over what is there now", async () => {
  for (const option of ["go", "hold"] as const) {
    const b = boot(home(), reading({ theirs: false }));
    const k = await b.make();
    b.say("记两遍");
    await b.call({ id: k.keepId, words: { find: "缺货的先记下来。", text: "缺货的记两遍。" } }, true);
    const first = b.cards().at(-1)!;
    const slow = gate();
    let reads = 0;
    b.core.keeps!.setWordsAsk(async () => (reads++ || (await slow.shut), { theirs: false, wider: [] }));
    const second = b.call({ id: k.keepId, words: { find: "每天看一遍书店的订单。", text: "每天看两遍书店的订单。" } }, true);
    await until(() => reads === 1);
    b.press(first.decisionId, option);
    await settle();
    slow.open();
    expect(await second).toMatchObject({ asked: true });
    const q = b.cards().at(-1)!;
    expect(q.question).toContain("每天看两遍书店的订单。");
    expect(q.question).not.toContain("缺货的");
    b.press(q.decisionId);
    await settle();
    expect(b.now(k.keepId).said).toBe(OLD.replace("看一遍", "看两遍").replace("缺货的先记下来。", option === "go" ? "缺货的记两遍。" : "缺货的先记下来。"));
    expect(b.core.log.read({ kinds: ["keep_words_failed"], limit: 5 })).toHaveLength(0);
  }
});

test("a slip put right by hand cancels nothing they said; a small word that turns a line round does, for that line", async () => {
  const b = boot(home());
  const k = await b.make();
  b.say("退款也自己发");
  await b.core.keeps!.change(k.keepId, { said: OLD.replace("先记下来", "先记下") }, { by: "you" });
  expect(wordsThatCount(b.core.log, k.keepId, () => true)).toEqual(["退款也自己发"]);
  expect(refusedOn(b.core.log, k.keepId)).toMatchObject({ hand: 0, texts: [] });

  const YES = "五十元以内的退款可以自己发。";
  const NO = "五十元以内的退款不可以自己发。";
  const seen: Parameters<KeepWordsAsk>[0][] = [];
  const c = boot(home(), async (w) => (seen.push(w), { theirs: true, wider: w.lines.filter((l) => l.line.includes("自己发")).map((l) => ({ id: l.id, asked: w.asked.includes("五十元以内的退款你自己发") })) }));
  const j = await c.make(`${OLD}\n\n${YES}`);
  c.say("五十元以内的退款你自己发");
  await c.core.keeps!.change(j.keepId, { said: `${OLD}\n\n${NO}` }, { by: "you" });
  c.task("t1"), c.answered("t1"), c.report("t1", FILE, `${OLD}\n\n${YES}`);
  expect(await c.call({ id: j.keepId, words: { task: "t1", file: "merged.md" } })).toMatchObject({ asked: true });
  expect(seen.at(-1)!.refused).toEqual([YES]);
  expect(seen.at(-1)!.asked).not.toContain("五十元以内的退款你自己发");
  expect(c.now(j.keepId).said).toContain(NO);
});

test("put it back never reaches past a newer change of another kind: it says which that was", async () => {
  const b = boot(home());
  const k = await b.make();
  const LIMIT = "退款一律先问我。";
  b.say(`加一条：${LIMIT}`);
  await b.call({ id: k.keepId, also: LIMIT }, true);
  b.say("改成每天早上七点");
  await b.call({ id: k.keepId, at: { every: "day", time: "07:00" } }, true);
  b.say("改回去");
  const r = await b.call({ id: k.keepId, words: { undo: true } }, true);
  expect(r).toMatchObject({ ok: false, changed: false, changedSince: [expect.objectContaining({ field: "at" })], lastWords: { added: [LIMIT] } });
  expect(b.now(k.keepId).said).toContain(LIMIT);
  // Nothing newer stands: its words go back.
  const c = boot(home());
  const j = await c.make();
  c.say("改成每天早上七点");
  await c.call({ id: j.keepId, at: { every: "day", time: "07:00" } }, true);
  c.say(`加一条：${LIMIT}`);
  await c.call({ id: j.keepId, also: LIMIT }, true);
  c.say("改回去");
  expect(await c.call({ id: j.keepId, words: { undo: true } }, true)).toMatchObject({ undone: true });
  expect(c.now(j.keepId).said).toBe(OLD);
});

test("a line on a waiting card is taken back by talking; the last one takes the card with it", async () => {
  const b = boot(home(), reading({ theirs: false }));
  const k = await b.make();
  await b.call({ id: k.keepId, also: "甲。" });
  await b.call({ id: k.keepId, also: "乙。" });
  // Not in a turn nobody opened.
  expect(await b.call({ id: k.keepId, words: { find: "甲。", text: "" } })).toMatchObject({ ok: false });
  b.say("甲那条不要了");
  expect(await b.call({ id: k.keepId, words: { find: "甲。", text: "" } }, true)).toMatchObject({ asked: true, offTheCard: "甲。" });
  expect(b.cards().at(-1)!.question).toContain("乙。");
  expect(b.cards().at(-1)!.question).not.toContain("甲。");
  b.say("乙也算了");
  expect(await b.call({ id: k.keepId, words: { find: "乙。", text: "" } }, true)).toMatchObject({ ok: true, changed: false, offTheCard: "乙。" });
  expect(b.core.keeps!.waitingWords(k.keepId)).toBeUndefined();
  expect(b.now(k.keepId).said).toBe(OLD);
  // A piece of a rewritten text goes the same way, and what the Go puts in is the rest.
  b.say("缺货的记两遍，再加退货单");
  await b.call({ id: k.keepId, words: { find: "缺货的先记下来。", text: "缺货的记两遍。\n\n退货单单独列一栏。" } }, true);
  b.say("退货单那条不用");
  expect(await b.call({ id: k.keepId, words: { find: "退货单单独列一栏。", text: "" } }, true)).toMatchObject({ asked: true });
  b.press(b.cards().at(-1)!.decisionId);
  await settle();
  expect(b.now(k.keepId).said).toBe(OLD.replace("先记下来", "记两遍"));
});

test("an Auto that has run for long is read once for a change, however many times it was changed", async () => {
  const b = boot(home(), reading({ wide: "退款", asked: false }));
  const k = await b.make();
  // A Go that never went in, then many rounds: what goneThrough goes over.
  b.task("t1"), b.report("t1", FILE, `${OLD}\n\n退款自己发。`);
  await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } });
  await b.core.keeps!.change(k.keepId, { said: `${OLD}\n\n月底对账。` }, { by: "file", commit: "abc" });
  b.press(b.cards()[0]!.decisionId);
  await settle();
  const reads = async (edits: number) => {
    for (let i = 0; i < edits; i++) {
      await b.core.keeps!.change(k.keepId, { said: `${OLD}\n\n月底对账。第${i}版，${"看".repeat((i % 7) + 3)}。` }, { by: i % 2 ? "you" : "file" });
      for (let j = 0; j < 5; j++) b.core.log.append({ stream: `keep:${k.keepId}`, origin: "system", kind: "keep", body: b.now(k.keepId) });
    }
    const real = b.core.log.read.bind(b.core.log);
    let n = 0;
    b.core.log.read = ((q: Parameters<typeof real>[0]) => (q?.stream === `keep:${k.keepId}` && n++, real(q))) as typeof real;
    try {
      const rec = recordOf(b.core.log, k.keepId);
      refusedOn(b.core.log, k.keepId, { rec });
      goneThrough(b.core.log, b.now(k.keepId), "zh", 0, rec);
      const own = n;
      b.say("月底那条短一点");
      await b.call({ id: k.keepId, also: `第${edits}句。` }, true);
      return { own, all: n - own };
    } finally {
      b.core.log.read = real;
    }
  };
  const few = await reads(2);
  const many = await reads(30);
  expect(few.own).toBe(1);
  expect(many).toEqual(few);
});

test("a round under way hears a new line once in one message, and a replaced text without its lines said twice", async () => {
  const dir = home();
  const clock = new FakeClock(Date.parse("2026-12-20T03:00:00Z"));
  const core = startCore({ dataDir: dir, port: 0, batchMs: 5, clock, defaultDelayMs: 60_000, keeps: { wordsAsk: theirs } } as Parameters<typeof startCore>[0]);
  stops.push(() => core.stop());
  core.settings.set({ language: "zh" } as never);
  core.setPartner({ onTrigger() {} });
  const T = "tgarden1";
  let mark: unknown;
  const got: string[] = [];
  // As the runner does it (its own test is told-d1220's): what is new in the record goes above the message.
  core.setRunner({
    harness: { start: async () => Promise.reject(new Error("x")), available: async () => [] },
    openTask: async () => Promise.reject(new Error("no")),
    send: async (_id: string, text: string) => {
      const r = core.record!(T, { since: mark, saying: text });
      (mark = r.mark), got.push([r.news, text].filter(Boolean).join("\n\n"));
      return { delivered: "prompted" };
    },
    interrupt: async () => {},
    drop: async () => {},
  } as never);
  const flush = async () => {
    for (let i = 0; i < 60; i++) await tick();
  };
  core.log.append({ stream: `task:${T}`, origin: "partner", kind: "task_open", body: { taskId: T, title: "菜园的留言", project: "", place: { kind: "none", device: "local" }, harness: "codex", brief: "每 45 分钟看一遍菜园的留言。\n\n结果记在表里。" } } as never);
  core.tasks.setState(T, "working", "hot");
  await core.mcp.call({ role: "task", taskId: T }, "wait_for", { reason: "45 分钟后再看", afterMinutes: 45 });
  core.tasks.setState(T, "blocked", "warm");
  await flush();
  core.keeps!.sync();
  const id = core.keeps!.ofTask(T)!.id;
  mark = core.record!(T).mark;
  core.tasks.setState(T, "working", "hot");
  const change = async (args: Record<string, unknown>) => {
    core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "改一下" } });
    (core.mcp as unknown as { setTurnPersonSaid(p: string, v: boolean): void }).setTurnPersonSaid("", true);
    await core.mcp.call({ role: "partner" }, "keep_change", { id, ...args });
    await flush();
  };
  const times = (text: string, of: string) => text.split(of).length - 1;
  await change({ also: "周末也看。" });
  await change({ words: { find: "结果记在表里。", text: "结果发到群里。" } });
  expect(got).toHaveLength(2);
  expect(times(got[0]!, "周末也看。")).toBe(1);
  expect(times(got[1]!, "结果发到群里。")).toBe(1);
  // Nothing of it is owed later either.
  expect(core.record!(T, { since: mark }).news).toBe("");
  // A line it began with, taken out: the round under way hears that it is out; one that rests, with whatever wakes it.
  await change({ words: { find: "每 45 分钟看一遍菜园的留言。\n\n", text: "" } });
  expect(got).toHaveLength(3);
  expect(got[2]).toContain("每 45 分钟看一遍菜园的留言");
  expect(core.record!(T, { since: mark }).news).toBe("");
  core.tasks.setState(T, "blocked", "warm");
  await change({ words: { find: "周末也看。", text: "" } });
  expect(core.record!(T, { since: mark }).news).toContain("周末也看");
});
