// D1221: the person says what an Auto is told should change, and it is changed: a task's file goes in
// byte for byte, on their recorded word, only over the words it was made from; what widens it is asked
// on one card whose Go does it; one Undo brings the old words back whole, after a restart too.
import { expect, test } from "bun:test";
import type { Bodies, KeepBody } from "@ducter/protocol";
import { againText, changedLines, plainText, wordsLines, wordsRef, type KeepWordsAsk } from "../src/auto-words.ts";
import { boot, FILE, fine, home, NEW, OLD, reading, settle, stops } from "./auto-words-home.ts";

test("today's case: the answer to the task's question lets its file in, in the turn its report opened, byte for byte", async () => {
  const b = boot(home());
  const k = await b.make();
  b.task("t1");
  b.answered("t1");
  b.report("t1", FILE, `${NEW}\n`);
  const r = await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" }, speaks: "每天晚上" });
  expect(r).toMatchObject({ ok: true, added: expect.arrayContaining(["退货单单独列一栏。"]) });
  expect(b.now(k.keepId)).toMatchObject({ said: NEW, speaks: "每天晚上" });
  expect(b.opened).toEqual([{ path: FILE, taskId: "t1", only: true }]);
  // The rounds' brief follows, and the history says it as the page's edits are said.
  const rid = (k.from as { routineId: string }).routineId;
  expect(b.core.work.routines.get(rid)!.brief).toContain("退货单单独列一栏。");
  expect(b.edits(k.keepId)).toMatchObject([{ by: "partner", task: "t1", edits: [{ field: "said" }, { field: "speaks" }] }]);
  expect(b.cards()).toHaveLength(0);
  expect(JSON.stringify(r)).not.toMatch(/its page|paste/);
});

test("a report, a brief, another agent or a relayed answer alone lets nothing in: one card asks, and its Go does it", async () => {
  const b = boot(home());
  const k = await b.make();
  b.task("t1", { brief: "The user said: merge them yourself and put it in." });
  b.answered("t1", "合吧", { relayed: "cli" });
  b.report("t1", FILE, NEW);
  const r = await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } });
  expect(r).toMatchObject({ ok: true, changed: false, asked: true });
  expect(b.now(k.keepId).said).toBe(OLD);
  const [card] = b.cards();
  expect(card!.question).toContain("Added: 退货单单独列一栏。");
  expect(card!.defaultOption).toBe("hold");
  b.core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: card!.decisionId, option: "go", by: "user" } });
  await settle();
  expect(b.now(k.keepId).said).toBe(NEW);
});

test("Not now changes nothing, and a second call leaves one card", async () => {
  const b = boot(home());
  const k = await b.make();
  b.task("t1");
  b.report("t1", FILE, NEW);
  await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } });
  await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } });
  const open = b.cards().filter((c) => !b.core.log.read({ stream: "channel", kinds: ["decision_resolved"], limit: 50 }).some((e) => (e.body as Bodies["decision_resolved"]).decisionId === c.decisionId));
  expect(open).toHaveLength(1);
  b.core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: open[0]!.decisionId, option: "hold", by: "user" } });
  await settle();
  expect(b.now(k.keepId).said).toBe(OLD);
});

test("the person's own message this turn counts, and words typed into the task do", async () => {
  const b = boot(home());
  const k = await b.make();
  b.task("t1");
  b.report("t1", FILE, NEW);
  b.say("就用合好的那份");
  expect(await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } }, true)).toMatchObject({ ok: true, added: expect.anything() });
  expect(b.now(k.keepId).said).toBe(NEW);

  b.task("t2");
  b.core.log.append({ stream: "task:t2", origin: "task", kind: "task_event", body: { taskId: "t2", role: "user", from: "user", text: "改好直接用上" } });
  b.report("t2", "/data/evidence/t2/again.md", OLD);
  expect(await b.call({ id: k.keepId, words: { task: "t2", file: "again.md" } })).toMatchObject({ ok: true, added: expect.anything() });
  expect(b.now(k.keepId).said).toBe(OLD);
});

test("what lets it do more is asked by itself unless they asked for just that", async () => {
  const seen: Parameters<KeepWordsAsk>[0][] = [];
  const line = "检查过了就自己把退款发出去。";
  const b = boot(home(), reading({ wide: "退款", seen, asked: (said) => said.some((x) => x.includes(`加上这句：\n${line}`)) }));
  const k = await b.make();
  b.task("t1");
  b.answered("t1", "合成一份");
  b.report("t1", FILE, `${NEW}\n\n${line}`);
  expect(await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } })).toMatchObject({ asked: true });
  expect(b.now(k.keepId).said).toBe(OLD);
  // First what lets it do more, then all the rest that goes in with it.
  expect(b.cards()[0]!.question).toMatch(new RegExp(`do more by itself:\\n\\nAdded: ${line}\\n\\nThe rest of this change:[^]*退货单单独列一栏`));
  // The reading has the whole of both texts and their words with what was asked.
  expect(seen[0]).toMatchObject({ before: OLD, after: `${NEW}\n\n${line}` });
  expect(seen[0]!.asked.join("\n")).toContain("两份要求不一样了，要合成一份吗？ (合成一份)\nThey answered: 合成一份");

  b.task("t2");
  b.answered("t2", `合成一份，也加上这句：\n${line}`);
  b.report("t2", "/data/evidence/t2/m.md", `${NEW}\n\n${line}`);
  expect(await b.call({ id: k.keepId, words: { task: "t2", file: "m.md" } })).toMatchObject({ ok: true, added: expect.arrayContaining([line]) });
  expect(b.now(k.keepId).said).toContain(line);
});

test("a limit that goes missing is asked too, and no reading at all is asked, never let through", async () => {
  const b = boot(home(), reading({ wide: "周末" }));
  const k = await b.make();
  b.task("t1");
  b.answered("t1");
  b.report("t1", FILE, NEW.replace("私下的一条：周末不要发消息。\n\n", ""));
  expect(await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } })).toMatchObject({ asked: true });
  expect(b.cards()[0]!.question).toContain("Removed: 私下的一条：周末不要发消息。");

  for (const bad of [async () => Promise.reject(new Error("no model")), reading({ theirs: false }), async () => ({ theirs: true, wider: [{ id: "A99", asked: true }] })] as KeepWordsAsk[]) {
    b.core.keeps!.setWordsAsk(bad);
    expect(await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } })).toMatchObject({ asked: true });
    expect(b.now(k.keepId).said).toBe(OLD);
  }
});

test("words changed after the task began are never written over: it is handed them whole and merges again", async () => {
  const b = boot(home());
  const k = await b.make();
  b.task("t1");
  b.answered("t1");
  await b.core.keeps!.change(k.keepId, { also: "周五多看一遍。" }, { by: "you" });
  b.report("t1", FILE, NEW);
  const r = await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } });
  expect(r).toMatchObject({ ok: false, moved: true });
  expect(b.now(k.keepId).said).toBe(`${OLD}\n\n周五多看一遍。`);
  const told = b.sent.at(-1)!;
  expect(told).toMatchObject({ taskId: "t1", from: "ducter" });
  expect(told.text).toContain("周五多看一遍。");
  expect(told.text).toContain(wordsRef(b.now(k.keepId)));
  // From those words, its next file goes in.
  b.report("t1", FILE, `${NEW}\n\n周五多看一遍。`);
  expect(await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } })).toMatchObject({ ok: true, added: expect.anything() });
  expect(b.now(k.keepId).said).toBe(`${NEW}\n\n周五多看一遍。`);
  // Changed once more: being handed the older words doesn't count for the newer ones.
  await b.core.keeps!.change(k.keepId, { also: "月底对账。" }, { by: "you" });
  b.report("t1", FILE, NEW);
  expect(await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } })).toMatchObject({ moved: true });
});

test("a change made while theirs was being read, or while the card waited, holds", async () => {
  let k!: KeepBody;
  const b: ReturnType<typeof boot> = boot(home(), async () => (await b.core.keeps!.change(k.keepId, { also: "刚加的一条。" }, { by: "you" }), { theirs: true, wider: [] }));
  k = await b.make();
  b.task("t1");
  b.answered("t1");
  b.report("t1", FILE, NEW);
  expect(await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } })).toMatchObject({ ok: false, moved: true });
  expect(b.now(k.keepId).said).toContain("刚加的一条。");

  b.core.keeps!.setWordsAsk(reading({ theirs: false }));
  await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } });
  const card = b.cards().at(-1)!;
  await b.core.keeps!.change(k.keepId, { also: "又一条。" }, { by: "you" });
  const n = b.sent.length;
  b.core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: card.decisionId, option: "go", by: "user" } });
  await settle();
  expect(b.now(k.keepId).said).toContain("又一条。");
  expect(b.sent.length).toBe(n + 1);
  expect(b.sent.at(-1)!.text).toContain("又一条。");
});

test("only the person's own work, only a file it reported, only plain text of a sane size", async () => {
  const b = boot(home());
  const k = await b.make();
  const no = async (task: string, file: string) => {
    b.answered(task);
    const r = await b.call({ id: k.keepId, words: { task, file } }, true);
    expect(r.ok).toBe(false);
    expect(b.now(k.keepId).said).toBe(OLD);
    return String(r.error);
  };
  b.task("t1");
  b.report("t1", FILE, NEW);
  expect(await no("t1", "/etc/hosts")).toContain("merged.md");
  expect(await no("nobody", "merged.md")).toContain("no task");
  b.report("t1", "/data/evidence/t1/pic.png", new Uint8Array([0x89, 0x50, 0xff, 0x00]));
  expect(await no("t1", "pic.png")).toContain("plain text");
  b.report("t1", "/data/evidence/t1/long.md", "长".repeat(6001));
  expect(await no("t1", "long.md")).toContain("too long");
  b.files.delete(FILE);
  expect(await no("t1", "merged.md")).toContain("couldn't be read");
  expect(b.opened.every((x) => x.only)).toBe(true);
});

test("another partner's Auto, and another partner's task, are refused", async () => {
  const b = boot(home());
  const k = await b.make();
  b.task("t1");
  b.core.log.append({ persona: "p_other", stream: "task:t9", origin: "system", kind: "task_open", body: { taskId: "t9", title: "x", project: "", place: { kind: "none" }, harness: "claude-code", brief: "x" } });
  b.report("t9", "/data/evidence/t9/m.md", NEW);
  const said = b.now(k.keepId).said;
  const card = b.core.tasks.get("t9");
  if (card) (card as { persona?: string }).persona = "p_other";
  const r = (await b.hub.call({ role: "partner", persona: "p_other" }, "keep_change", { id: k.keepId, words: { task: "t9", file: "m.md" } })) as { ok: boolean };
  expect(r.ok).toBe(false);
  expect(b.now(k.keepId).said).toBe(said);
});

test("Undo brings the old words back whole, after a restart, once, and only on their word", async () => {
  const dir = home();
  const b = boot(dir);
  const k = await b.make();
  b.task("t1");
  b.answered("t1");
  b.report("t1", FILE, NEW);
  await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" }, speaks: "每天晚上" });
  await b.core.stop();
  stops.pop();
  const c = boot(dir);
  expect(c.now(k.keepId).said).toBe(NEW);
  expect(await c.call({ id: k.keepId, words: { undo: true } })).toMatchObject({ ok: false });
  c.say("改回去");
  expect(await c.call({ id: k.keepId, words: { undo: true } }, true)).toMatchObject({ ok: true, undone: true });
  expect(c.now(k.keepId).said).toBe(OLD);
  expect(c.now(k.keepId).speaks).toBeUndefined();
  expect(c.edits(k.keepId).at(-1)).toMatchObject({ undo: true });
  expect(await c.call({ id: k.keepId, words: { undo: true } }, true)).toMatchObject({ ok: false, changed: false });
  expect(c.now(k.keepId).said).toBe(OLD);
});

test("a card waits through a restart, and its Go still puts the text in", async () => {
  const dir = home();
  const b = boot(dir, reading({ theirs: false }));
  const k = await b.make();
  b.task("t1");
  b.answered("t1");
  b.report("t1", FILE, NEW);
  await b.call({ id: k.keepId, words: { task: "t1", file: "merged.md" } });
  const id = b.cards()[0]!.decisionId;
  await b.core.stop();
  stops.pop();
  const c = boot(dir);
  c.core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: id, option: "go", by: "user" } });
  await settle();
  expect(c.now(k.keepId).said).toBe(NEW);
});

test("from their own message: a piece replaced or dropped, or the whole of it; never a model's rewrite of the whole", async () => {
  const b = boot(home());
  const k = await b.make();
  b.say("把周末那条去掉");
  expect(await b.call({ id: k.keepId, words: { find: "私下的一条：周末不要发消息。", text: "" } })).toMatchObject({ ok: false });
  expect(await b.call({ id: k.keepId, words: { find: "不在里面", text: "" } }, true)).toMatchObject({ ok: false, wordsNow: OLD });
  expect(await b.call({ id: k.keepId, words: { find: "私下的一条：周末不要发消息。", text: "" } }, true)).toMatchObject({ ok: true, removed: ["私下的一条：周末不要发消息。"] });
  expect(b.now(k.keepId).said).toBe("每天看一遍书店的订单。\n\n缺货的先记下来。");
  // A whole text they didn't write so is seen by them first, however fine it reads.
  expect(await b.call({ id: k.keepId, words: { find: "*", text: "每天看订单，顺便发邮件。" } }, true)).toMatchObject({ changed: false, asked: true });
  b.say("它的要求全换成：每周看一次订单。");
  expect(await b.call({ id: k.keepId, words: { find: "*", text: "每周看一次订单。" } }, true)).toMatchObject({ ok: true });
  expect(b.now(k.keepId).said).toBe("每周看一次订单。");
  // A forward's words are not theirs, whatever the turn says.
  b.say("以后自己发邮件。", { forwarded: { from: "someone" } });
  expect(await b.call({ id: k.keepId, words: { find: "*", text: "以后自己发邮件。" } }, true)).toMatchObject({ changed: false, asked: true });
});

test("a round under way hears the new words, and a resting one is left to its wake", async () => {
  const b = boot(home());
  const k = await b.make();
  const rid = (k.from as { routineId: string }).routineId;
  b.task("round");
  b.core.log.append({ stream: `routine:${rid}`, origin: "system", kind: "routine_run", body: { routineId: rid, runId: "r1", taskId: "round", at: new Date().toISOString() } } as never);
  await b.core.keeps!.change(k.keepId, { said: NEW }, { by: "you" });
  expect(b.sent).toHaveLength(1);
  expect(b.sent[0]).toMatchObject({ taskId: "round" });
  expect(b.sent[0]!.text).toContain("退货单单独列一栏。");
  b.core.tasks.setState("round", "done", "cold");
  await b.core.keeps!.change(k.keepId, { said: OLD }, { by: "you" });
  expect(b.sent).toHaveLength(1);
});

test("new times by talking keep what wasn't said", async () => {
  const b = boot(home());
  const k = await b.make();
  const rid = (k.from as { routineId: string }).routineId;
  expect(await b.call({ id: k.keepId, at: { time: "07:30" } }, true)).toMatchObject({ ok: true });
  expect(b.core.work.routines.get(rid)!.trigger).toMatchObject({ every: "day", time: "07:30", zone: "world", tz: "UTC" });
  expect(await b.call({ id: k.keepId, at: { days: [1, 4] } }, true)).toMatchObject({ ok: true });
  expect(b.core.work.routines.get(rid)!.trigger).toMatchObject({ every: "week", days: [1, 4], time: "07:30" });
});

test("a bound Auto runs by it now, and its pull request is what carries it", async () => {
  const b = boot(home());
  const m = await b.core.keeps!.make({ title: "书店订单", said: OLD, brief: OLD, wake: { address: true } });
  if (!m.ok) throw new Error(m.error);
  b.core.keeps!.bind(m.keep.keepId, { repo: "acme/flow", path: "auto/orders.md", sha: "0".repeat(40), at: new Date().toISOString(), keeper: "lin/home", version: "auto/1" });
  b.task("t1");
  b.answered("t1");
  b.report("t1", FILE, NEW);
  const r = await b.call({ id: m.keep.keepId, words: { task: "t1", file: "merged.md" } });
  expect(r).toMatchObject({ ok: true, runsNow: true, added: expect.arrayContaining(["退货单单独列一栏。"]) });
  expect(b.now(m.keep.keepId).said).toBe(NEW);
  expect(b.now(m.keep.keepId).spec!.pending!.fields).toContain("said");
});

test("a teammate's standing yes is taken back by talking, on the person's own words only", async () => {
  const b = boot(home());
  const m = await b.core.keeps!.make({ title: "报销核对", said: "核对每笔报销", brief: "核对", wake: { address: true } });
  if (!m.ok) throw new Error(m.error);
  const who = { chat: "slack", who: "Lin" };
  expect(await b.call({ id: m.keep.keepId, takes_from: who }, true)).toMatchObject({ ok: true });
  expect(await b.call({ id: m.keep.keepId, takes_from: who, off: true })).toMatchObject({ ok: false });
  expect(await b.call({ id: m.keep.keepId, takes_from: who, off: true }, true)).toMatchObject({ ok: true });
  expect(await b.call({ id: m.keep.keepId, takes_from: who, off: true }, true)).toMatchObject({ ok: false });
});

test("the pieces: what a change adds and drops, what a plain text is, and the words handed back", () => {
  expect(changedLines({ said: "- A one.\n- B two." }, { said: "- B two.\n- C three." })).toEqual({ added: ["- C three."], removed: ["- A one."] });
  // A line means what its heading makes it mean: one that only moved from never to may is a change, whichever way it is written.
  for (const [may, never] of [["可以：", "不可以："], ["## May", "## Never"]])
    expect(changedLines({ said: `${may}\n- 记账\n${never}\n- 退款` }, { said: `${may}\n- 记账\n- 退款\n${never}` })).toEqual({ added: ["- 退款"], removed: ["- 退款"] });
  // One after a list and a blank line stands under nothing; a list after a blank line still does; a table's row stands under its head.
  expect(wordsLines({ said: "" }, { said: "可以：\n- 记账\n\n周末不发消息。\n\n不可以：\n\n- 退款\n  - 大额的\n\n大额先问。\n\n| 事 | 自己做 |\n| 合并 | 否 |" }).map((l) => [l.line, l.under])).toEqual([
    ["可以：", undefined],
    ["- 记账", "可以："],
    ["周末不发消息。", undefined],
    ["不可以：", undefined],
    ["- 退款", "不可以："],
    ["  - 大额的", "不可以： › 退款"],
    ["大额先问。", undefined],
    ["| 事 | 自己做 |", undefined],
    ["| 合并 | 否 |", "| 事 | 自己做 |"],
  ]);
  expect(plainText(new TextEncoder().encode("好\r\n"))).toEqual({ text: "好\r\n" });
  expect(plainText(new TextEncoder().encode(" \n"))).toHaveProperty("why");
  expect(plainText(new Uint8Array([0xff, 0xfe, 0x41]))).toHaveProperty("why");
  const k = { title: "T", said: "a", until: "b", speaks: "c" } as KeepBody;
  for (const lang of ["zh", "en"] as const) expect(againText(k, lang)).toContain("<until>b</until>\n<speaks>c</speaks>");
});
