// D1266: what a turn left open when they wrote again. One record per thing, which ends only by a fact about itself.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAsks } from "../../core/src/asks.ts";
import { createPartner } from "../src/partner.ts";
import { FakeClock, fakeCore, fakeRunner, type Script } from "./fakes.ts";

const LOGIN = "把 orchard 的登录超时改成十分钟";
const STAY = "帮我找周末能带狗住的民宿";
const FIX = "不对，登录超时改成二十分钟";
const PROMISE = "登录超时我这就去改，改完告诉你。";
const NOTE = "[note] Still open from before these words";
const nowhere = { kind: "none" };
const good = { title: "登录超时", place: nowhere, asks: [], facts: ["f"] };
const bad = { title: "登录超时", place: nowhere, asks: [] };
const isLook = (i: string) => ["never made again", "the user has nothing of", "so it wasn't shown"].some((w) => i.includes(w));

function setup(script: Script, persist = false) {
  const fc = fakeCore(new FakeClock(), mkdtempSync(join(tmpdir(), "left-")));
  (fc.core as { asks?: unknown }).asks = createAsks({ log: fc.core.log, tasks: fc.core.tasks });
  const inputs: string[] = [];
  const fr = fakeRunner((i, x) => script(i, x, inputs.push(i) - 1));
  fr.bindCards(fc.cards);
  const start = () => createPartner(fc.core, fr.runner, { persistState: persist, onError: () => {} });
  const s = {
    fr,
    inputs,
    partner: start(),
    user: (text: string, more = {}) => s.partner.onTrigger(fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text, ...more } } as never) as never),
    call: (name: string, args: object) => fc.callTool(name, args) as Promise<{ ok?: boolean }>,
    said: () => fc.events.filter((e) => e.origin === "partner" && ["ai_msg", "ack"].includes(e.kind)).map((e) => (e.body as { text: string }).text),
    looks: () => inputs.filter(isLook),
    settle: async () => { for (let k = 0; k < 4; k++) await s.partner.idle(); },
    restart: async () => { s.partner = start(); await Bun.sleep(100); await s.settle(); },
  };
  return s;
}
/** The first turn: the login call comes back once, and they write `next` before the look. */
const left = async (s: ReturnType<typeof setup>, x: { say(t: string): void }, next: string, more = {}) => {
  x.say(`[[A]] ${PROMISE}\n\n[[B]] 民宿住哪个城市？`);
  await s.call("task_open", bad);
  s.user(next, more);
  await Bun.sleep(5);
};
const begin = async (s: ReturnType<typeof setup>, words = [LOGIN, STAY]) => {
  for (const w of ["在吗", ...words]) s.user(w);
  await s.settle();
};

const recs = (i: string) => (i.split(NOTE)[1] ?? "").split("\nTheir words now")[0]!.split("\n").slice(1);
const log = (n: string, s: any) => console.error(`#${n}`, JSON.stringify({ opened: s.fr.opened.map((o: any) => o.title), sent: s.fr.sent.length, said: s.said().slice(1), looks: s.looks().length, last: recs(s.inputs.at(-1)!).map((r: string) => r.slice(0, 230)) }, null, 1));
const later = async (s: any, w = "在忙") => { s.user(w); await s.settle(); };
test("1a the login call named nobody; they answer about the guesthouse, its call names the guesthouse message: the login work still stands", async () => {
  const s = setup(async (i, x, n) => { if (n === 1) await left(s, x, "民宿要在杭州"); else if (i.includes("[user] 民宿要在")) { const id = /\[(\w)\] their message "帮我找周末/.exec(i)![1]; x.say("好，杭州，我去找。"); await s.call("task_open", { ...good, title: "找杭州民宿", for: ["A", id] }); } x.end(); });
  await begin(s); await later(s); log("1a", s); expect(s.inputs.at(-1)!.includes('task_open "登录超时"') || s.looks().some((l) => l.includes("登录超时"))).toBe(true); });
test("1b the same, only a line about the guesthouse", async () => {
  const s = setup(async (i, x, n) => { if (n === 1) await left(s, x, "民宿要在杭州"); else if (i.includes("[user] 民宿要在")) { const id = /\[(\w)\] their message "帮我找周末/.exec(i)![1]; x.say(`[[A ${id}]] 杭州哪个区？`); } x.end(); });
  await begin(s); await later(s); log("1b", s); expect(s.inputs.at(-1)!).toContain('task_open "登录超时"'); });
test("2 one message, two pieces of work both came back; one is opened: the other still stands", async () => {
  const TWO = "把 orchard 的登录超时改成十分钟，另外订周六的火锅"; const s = setup(async (i, x, n) => { if (n === 1) { x.say("[[A]] 我去改超时，也订火锅。\n\n[[B]] 民宿住哪个城市？"); for (const title of ["登录超时", "订火锅"]) await s.call("task_open", { ...bad, title, for: ["A"], replaces: "t99" }); s.user("明天天气怎么样"); await Bun.sleep(5); } else if (i.includes("[user] 明天天气")) { x.say("明天晴。"); const id = /\[(\w)\] their message/.exec(i)![1]; await s.call("task_open", { ...good, for: [id] }); s.user("好的"); await Bun.sleep(5); } x.end(); });
  await begin(s, [TWO, STAY]); await later(s); log("2", s); expect(s.fr.opened.length).toBe(1); expect(s.inputs.at(-1)! + s.looks().join()).toContain('task_open "订火锅"'); });
test("3 made again wrong, then right in the look: opened once, and the record is over", async () => {
  const s = setup(async (i, x, n) => { if (isLook(i)) { console.error("look call", await s.call("task_open", { ...good, for: ["B"] })); } else if (n === 1) await left(s, x, "超时改二十分钟吧"); else if (i.includes("[user] 超时改")) { x.say("好，改成二十分钟。"); console.error("again", await s.call("task_open", { ...good, for: ["B"], replaces: "t99" })); } x.end(); });
  await begin(s); await later(s); log("3", s); expect(s.fr.opened.length <= 1).toBe(true); if (s.fr.opened.length) expect(s.inputs.at(-1)!).not.toContain(NOTE); });
test("4 made again wrong, and they write once more: one record, not two", async () => {
  const s = setup(async (i, x, n) => { if (n === 1) await left(s, x, "超时改二十分钟吧"); else if (i.includes("[user] 超时改")) { x.say("好，改成二十分钟。"); await s.call("task_open", { ...good, for: ["B"], replaces: "t99" }); s.user("快点"); await Bun.sleep(5); } x.end(); });
  await begin(s); await later(s); log("4", s); expect(recs(s.inputs.at(-1)!).filter((r) => r.includes('task_open "登录超时"')).length).toBe(1); });
test("5 called off under its mark, and they write again before the look: it is over", async () => {
  const s = setup(async (i, x, n) => { if (n === 1) await left(s, x, "登录超时先别改了"); else if (i.includes("[user] 登录超时先")) { x.say("[[A B]] 好，先不动。"); s.user("谢谢"); await Bun.sleep(5); } x.end(); });
  await begin(s); await later(s); log("5", s); expect(s.inputs.at(-1)!).not.toContain(NOTE); });
test("6 opened under another title with no letter, the look answered with nothing: not told it has not begun for ever", async () => {
  const s = setup(async (i, x, n) => { if (n === 1) await left(s, x, "超时改二十分钟吧"); else if (i.includes("[user] 超时改")) { x.say("好，改成二十分钟。"); await s.call("task_open", { ...good, title: "登录超时改二十分钟" }); } x.end(); });
  await begin(s); for (const w of ["在忙", "谢谢", "晚安"]) await later(s, w); log("6", s); expect(s.inputs.at(-1)!).not.toContain(NOTE); });
