// D1220: what the person wants of a task stays with it, whole, however much is said after it. On hel a
// weekend task's standing wants fell off a list of the newest words, pushed out by later questions, used-up
// answers and the partner's own notes. The words here are made up: a trip and a report, unlike work.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies } from "@ducter/protocol";
import { markWords } from "@ducter/protocol/src/marked-note.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore, type Core } from "../src/core.ts";
import { holdsAsk, holdsPrompt, parseHolds, sentencesOf, type HoldsAsk, type HoldsFacts } from "../src/holds-ask.ts";
import { NOTE_ROOM, OLDER_ROOM, saidText, tokensOf, whatHolds, type SaidWord } from "../src/said-so-far.ts";
import { tempDir, tick } from "./helpers.ts";

const T = "ttrip001";
const WANT = "住的地方都要离火车站走路十分钟以内。";
const NOW = Date.parse("2026-12-20T03:00:00Z");

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

/** A reader that goes by a list the test gives: sentence -> holds; and what ends what. */
const reader = (holds: (s: string) => boolean, over: (f: HoldsFacts) => number[] = () => []): HoldsAsk =>
  holdsAsk(async (prompt) => {
    const f = facts.at(-1)!;
    if (prompt.includes("<earlier n=")) return { text: JSON.stringify({ cannot: [...prompt.matchAll(/<earlier n="(\d+)">/g)].map((m) => Number(m[1])) }) };
    if (prompt.includes("<list>")) return { text: JSON.stringify({ over: over(f) }) };
    const lines = sentencesOf(f.message.text).map(([a, b]) => f.message.text.slice(a, b));
    expect(prompt).toContain(lines[0]!.replace(/\s+/g, " "));
    return { text: JSON.stringify({ belong: lines.flatMap((s, i) => (holds(s) ? [i + 1] : [])) }) };
  });
let facts: HoldsFacts[] = [];
const noting = (ask: HoldsAsk): HoldsAsk => (f) => (facts.push(f), ask(f));

function boot(o: { dir?: string; ask?: HoldsAsk } = {}) {
  facts = [];
  const t = o.dir ? undefined : tempDir();
  const dir = o.dir ?? join(t!.dir, "data");
  const core: Core = startCore({ dataDir: dir, port: 0, push: false, batchMs: 5, clock: new FakeClock(NOW), defaultDelayMs: 60_000, ...(o.ask ? { holdsAsk: noting(o.ask) } : {}) });
  let up = true;
  const stop = async () => void (up && ((up = false), await core.stop()));
  if (t) stops.push(t.cleanup);
  stops.push(stop);
  core.settings.set({ language: "zh" });
  return { core, dir, stop };
}
type Boot = ReturnType<typeof boot>;
let clock = NOW;
const open = (b: Boot, media?: Bodies["task_open"]["media"]) => {
  b.core.log.append({ stream: `task:${T}`, origin: "partner", kind: "task_open", body: { taskId: T, title: "春天的旅行", project: "", place: { kind: "none", device: "local" }, harness: "codex", brief: "排一个五天的行程。", ...(media ? { media } : {}) } } as never);
  b.core.tasks.setState(T, "working", "hot");
};
const hear = (b: Boot, text: string, body: Partial<Bodies["task_event"]> = {}) =>
  b.core.log.append({ stream: `task:${T}`, origin: "task", kind: "task_event", body: { taskId: T, role: "user", text, from: "user", at: new Date((clock += 60_000)).toISOString(), ...body } } as never);
const note = (b: Boot, text: string, words: string[] = []) => hear(b, markWords({ who: "Ducter", words: words.map((x) => ({ text: x, at: new Date((clock += 60_000)).toISOString() })), note: text }), { from: "partner", conversation: true });
const settle = async () => {
  for (let i = 0; i < 400; i++) await tick();
};
const record = (b: Boot) => b.core.record!(T).text;
const reads = (b: Boot) => b.core.log.read({ stream: `task:${T}`, kinds: ["said_read"], limit: 500 }).map((e) => e.body as Bodies["said_read"]);

test("a standing want is there word for word after forty later messages, and a question takes nobody's place", async () => {
  const b = boot({ ask: reader((s) => s.includes("要离") || s.includes("不坐")) });
  open(b);
  hear(b, `先看看有没有票？${WANT}订好了告诉我一声。`);
  for (let n = 0; n < 40; n++) hear(b, n % 2 ? `进展怎么样了？第${n}次问。` : `把第${n}天的票先查一下，${"细".repeat(300)}。`);
  await settle();
  expect(reads(b)).toHaveLength(41);
  const text = record(b);
  expect(text).toContain(`…… ${WANT} ……`);
  // The newest few are there whatever they are; the questions before them are gone.
  expect(text).toContain("第39次问");
  expect(text).toContain("第37次问");
  expect(text).not.toContain("第35次问");
  expect(text).not.toContain("放不下");
  expect(text).not.toContain("订好了告诉我一声");
});

test("words that answer an older want differently end it, by its own piece only; said again, it holds again", async () => {
  const later = "改一下，住海边就好，远一点没关系。";
  const b = boot({ ask: reader((s) => /要离|海边|不坐/.test(s), (f) => (f.message.text === later ? [f.list.findIndex((x) => x.text === WANT) + 1] : [])) });
  open(b);
  hear(b, `${WANT}顺便问下天气。不坐红眼航班。`);
  hear(b, later);
  for (let n = 0; n < 4; n++) hear(b, `在吗${n}`);
  await settle();
  expect(record(b)).not.toContain(WANT);
  expect(record(b)).toContain("不坐红眼航班。");
  expect(record(b)).toContain(later);
  // It doesn't go without a word: where to read it is said.
  expect(record(b)).toMatch(/另有 1 句里有被后来的话取代的.*fromSeq 分别是 \d+。/);
  // The session that has the old list hears what changed, and by what.
  expect(b.core.keeps.recordFor(T, { since: { rules: [], changed: [] } }).news).toContain("以后说的为准");
  hear(b, `${WANT}顺便问下天气。不坐红眼航班。`);
  for (let n = 5; n < 9; n++) hear(b, `在吗${n}`);
  await settle();
  expect(record(b)).toContain(WANT);
});

const WALK = "每天最多走一万步。";
const SEA = "第三天加一个能看海的地方。";
/** The cheap model's three questions, answered by hand; which were asked, in order. */
const three = (o: { belong?: string; over?: string; cannot?: string }) => {
  const asked: string[] = [];
  const ask = holdsAsk(async (p) => {
    const q = p.includes("<earlier n=") ? "cannot" : p.includes("<list>") ? "over" : "belong";
    asked.push(q);
    const text = o[q];
    if (text === undefined) throw new Error("no agent");
    return { text };
  });
  return { ask, asked };
};

test("the person's own words are never put up to be ended by words passed on; what doesn't hold ends nothing", async () => {
  const list = [{ word: "own", part: 0, text: WANT, own: true }, { word: "passed", part: 0, text: WALK, own: false }];
  const f = (own: boolean): HoldsFacts => ({ title: "t", list, message: { text: SEA, own } });
  const a = { belong: '{"belong":[1]}', over: '{"over":[1]}', cannot: '{"cannot":[1]}' };
  expect((await three(a).ask(f(true))).over).toEqual([{ word: "own", part: 0 }]);
  expect((await three(a).ask(f(false))).over).toEqual([{ word: "passed", part: 0 }]);
  const none = three({ ...a, belong: '{"belong":[]}' });
  expect(await none.ask(f(true))).toEqual({ holds: [] });
  expect(none.asked).toEqual(["belong", "belong"]);
  for (const bad of ["", "nothing", '{"belong":[3]}', '{"belong":"1"}', "{}"]) expect(three({ belong: bad }).ask(f(true))).rejects.toThrow();
});

test("only a clear no to keeping both ends an older want, and what belongs is read without the list beside it", async () => {
  const list = [WANT, WALK].map((text, i) => ({ word: `w${i}`, part: 0, text, own: false }));
  const f: HoldsFacts = { title: "t", list, message: { text: SEA, own: false } };
  const o = { belong: '{"belong":[1]}', over: '{"over":[1,2]}' };
  expect(await three({ ...o, cannot: '{"cannot":[2]}' }).ask(f)).toEqual({ holds: [[0, SEA.length]], over: [{ word: "w1", part: 0 }] });
  for (const cannot of ['{"cannot":[]}', "not sure", '{"cannot":[3]}', undefined]) expect(await three({ ...o, cannot }).ask(f)).toEqual({ holds: [[0, SEA.length]] });
  expect(await three({ ...o, over: "not sure", cannot: '{"cannot":[1]}' }).ask(f)).toEqual({ holds: [[0, SEA.length]] });
  let n = 0;
  const torn = holdsAsk(async (p) => ({ text: p.includes("<earlier n=") ? (n++ ? '{"cannot":[1]}' : '{"cannot":[1,2]}') : p.includes("<list>") ? o.over : o.belong }));
  expect((await torn(f)).over).toEqual([{ word: "w0", part: 0 }]);
  const usual = three({ ...o, over: '{"over":[]}' });
  await usual.ask(f);
  expect(usual.asked).toEqual(["belong", "over"]);
  expect(holdsPrompt(f)).not.toContain(WALK);
});

test("neighbouring sentences are one piece, cut from the message as it stands; the reader sees them by number", () => {
  const text = "第一天住京都。\n\n第二天去奈良！鹿要喂吗？";
  const f: HoldsFacts = { title: "t", list: [], message: { text, own: true } };
  expect(parseHolds('{"belong":[1,2]}', f).map(([a, b]) => text.slice(a, b))).toEqual(["第一天住京都。\n\n第二天去奈良！"]);
  expect(holdsPrompt(f)).toContain("3. 鹿要喂吗？");
});

test("that nothing of a message holds is believed only when it is said twice", async () => {
  const answers = ['{"belong":[],"over":[]}', '{"belong":[1],"over":[]}'];
  let n = 0;
  const ask = holdsAsk(async () => ({ text: answers[n++]! }));
  expect((await ask({ title: "t", list: [], message: { text: WANT, own: true } })).holds).toEqual([[0, WANT.length]]);
  n = 0;
  const other = holdsAsk(async () => (n++, { text: '{"belong":[],"over":[]}' }));
  expect(await other({ title: "t", list: [], message: { text: "去查票。", own: false } })).toEqual({ holds: [] });
  expect(n).toBe(2);
});

test("a message nobody could read stays whole, and is read once the reader answers again", async () => {
  let up = false;
  const good = reader((s) => s.includes("要离"));
  const b = boot({ ask: async (f) => (up ? good(f) : Promise.reject(new Error("no model"))) });
  open(b);
  hear(b, `${WANT}顺便问下天气。`);
  for (let n = 0; n < 5; n++) hear(b, `在吗${n}`);
  await settle();
  expect(reads(b)).toHaveLength(0);
  expect(record(b)).toContain(`${WANT}顺便问下天气。`);
  up = true;
  const again = boot({ dir: b.dir, ask: async (f) => good(f) });
  await b.stop();
  hear(again, "好了吗");
  await settle();
  expect(record(again)).toContain(WANT);
  expect(record(again)).not.toContain("顺便问下天气");
});

test("a reading is in the Log: a restart asks nothing again, and one for this turn only is never read", async () => {
  const b = boot({ ask: reader((s) => s.includes("要离")) });
  open(b);
  hear(b, WANT);
  hear(b, "先查今天的票。", { from: "partner", conversation: true, once: true });
  await settle();
  expect(facts.map((f) => f.message.text)).toEqual([WANT]);
  const was = record(b);
  await b.stop();
  const again = boot({ dir: b.dir, ask: reader(() => true) });
  await settle();
  expect(facts).toHaveLength(0);
  expect(record(again)).toBe(was);
});

test("the partner's notes have a small room of their own, and one whose step is done falls out", async () => {
  const b = boot({ ask: reader((s) => /要离|早餐/.test(s)) });
  open(b);
  note(b, "NOTE-OLD the list is in hotels.md", ["早餐要包在里面。"]);
  note(b, "NOTE-STEP open the second tab first");
  hear(b, WANT);
  b.core.log.append({ stream: `task:${T}`, origin: "task", kind: "report", body: { taskId: T, state: "done", summary: "好了", questions: [], evidence: [] } } as never);
  await settle();
  b.core.tasks.setState(T, "working", "hot");
  for (let n = 0; n < 12; n++) note(b, `NOTE-${n} ${"n".repeat(500)}`);
  await settle();
  const text = record(b);
  expect(text).toContain(WANT);
  expect(text).toContain("早餐要包在里面。");
  expect(text).toContain("NOTE-11");
  expect(text).not.toContain("NOTE-5 ");
  expect(text).not.toContain("NOTE-STEP");
  const notes = text.split("\n").filter((l) => l.includes("NOTE-"));
  expect(notes.join("").length).toBeLessThan(NOTE_ROOM + 300);
});

test("what doesn't fit is counted with where to read it; the newest, the person's own and the oldest go first", () => {
  const w = (n: number, own: boolean): SaidWord => ({ seq: n, taskId: T, at: `2026-12-20T0${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}:00Z`, text: `第${n}句${"字".repeat(900)}`, own, pieces: [{ part: 0, text: `第${n}句${"字".repeat(900)}` }] });
  const said = Array.from({ length: 40 }, (_, i) => w(40 - i, 40 - i <= 3));
  const text = saidText(said, "en", (at) => at);
  for (const n of [1, 2, 3, 4, 5, 38, 39, 40]) expect(text).toContain(`第${n}句`);
  const shown = [...text.matchAll(/第\d+句/g)].length;
  expect(text).toContain(`${40 - shown} more still hold and don't fit here`);
  expect(text).toMatch(/log_read stream "task:ttrip001" limit 1, fromSeq [\d, ]*36, 37\./);
  expect(tokensOf(text)).toBeLessThan(OLDER_ROOM + 2_000);
  expect(whatHolds(said)).toHaveLength(40);
});

test("over the room, the longest are shortened to one length before any is left out", () => {
  const w = (n: number, size: number): SaidWord => ({ seq: n, taskId: T, at: `2026-12-20T00:${String(n).padStart(2, "0")}:00Z`, text: `第${n}句${"字".repeat(size)}尾${n}`, own: false, pieces: [{ part: 0, text: `第${n}句${"字".repeat(size)}尾${n}` }] });
  const said = Array.from({ length: 30 }, (_, i) => w(30 - i, 30 - i <= 10 ? 1_100 : 60));
  const text = saidText(said, "en", (at) => at);
  for (let n = 1; n <= 30; n++) expect(text).toContain(`第${n}句`);
  for (let n = 11; n <= 30; n++) expect(text).toContain(`尾${n}”`);
  expect(text).not.toContain("尾1”");
  expect(text).not.toContain("more still hold");
  expect(tokensOf(text)).toBeLessThan(OLDER_ROOM + 2_000);
});

test("the pictures they gave are named where they are, and one that isn't there is left out", async () => {
  const b = boot();
  const ref = b.core.media.put(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), { name: "车站地图.png" } as never) as { id: string; type: string; bytes: number };
  open(b, [{ ...ref, name: "车站地图.png" } as never, { ...ref, id: "0".repeat(64) } as never]);
  const r = b.core.record!(T);
  expect(r.text).toBe("");
  expect(r.files).toHaveLength(1);
  expect(await Bun.file(r.files[0]!.path).exists()).toBe(true);
  expect(r.pictures).toContain(r.files[0]!.path);
});

test("an Auto's own rules are in the record, and a changed one is news to a session that had the old", () => {
  const b = boot();
  open(b);
  const before = b.core.keeps.recordFor(T);
  expect(before.text).toBe("");
  expect(b.core.keeps.recordFor(T, { since: { rules: ["When to speak: daily."], changed: [] }, lang: "en" }).news).toContain("no longer there: “When to speak: daily.”");
});
