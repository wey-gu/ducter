// D967, D1222: what an Auto's tools take as the person's own word (a rule of its file, a teammate's standing
// yes, a channel, an example, a change that breaks one) is never somebody else's who talks to one of their
// partners. That person's turn runs its Autos as before. Every name is made up.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { channelOf } from "@ducter/protocol/src/partners.ts";
import { actAs } from "../src/acting.ts";
import type { Partners } from "../src/partners.ts";
import { boot, home, OLD } from "./auto-words-home.ts";

const at = { kind: "time", every: "day", time: "08:00", zone: "world", tz: "UTC" } as const;

/** A partner `talks` talks to, its Auto (kept in a team's file when `file`), and a message of theirs that opened this turn. */
async function rig(talks: "me" | "other", o: { file?: boolean; pr?: string } = {}) {
  const dir = home();
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ autos: { examples: true } }));
  const b = boot(dir, undefined, { judge: async () => ({ holds: false, sure: true, why: "it breaks it" }) });
  const ps = (b.core as unknown as { partners: Partners }).partners;
  const made = ps.add({ name: "Home", talks });
  if (!made.ok) throw new Error(made.error);
  const id = made.partner.id;
  const m = await b.core.keeps!.make({ title: "书店订单", said: OLD, brief: "Look at the orders.", wake: o.file ? { address: true } : { at }, persona: id, ...(o.pr ? { pr: o.pr } : {}) });
  if (!m.ok) throw new Error(m.error);
  const k = m.keep.keepId;
  if (o.file) b.core.keeps!.bind(k, { repo: "acme/flow", path: "auto/orders.md", sha: "0".repeat(40), at: new Date().toISOString(), keeper: "lin/home", version: "auto/1" });
  const says = (text: string, p = id) => b.core.log.append({ stream: channelOf(p), persona: p, origin: "user", kind: "user_msg", body: { text } });
  const call = (tool: string, args: object, p = id) => {
    b.hub.setTurnPersonSaid(p, true); // a message in its conversation opened the turn, whoever typed it
    return b.hub.call({ role: "partner", persona: p }, tool, args) as Promise<Record<string, any>>;
  };
  return { b, ps, id, k, says, call };
}

test("a rule of its file is quoted from the person's own words, in a turn they opened", async () => {
  const rule = { file: "auto/orders.md", find: "a", replace: "b", said: "缺货的当天就告诉我" };
  const THEIRS = "said must be the user's own words";
  const other = await rig("other", { file: true });
  other.says(rule.said);
  expect((await other.call("keep_change", { id: other.k, rule })).error).toContain(THEIRS);
  // Said by the person to their own partner: still not this turn's word.
  other.says(rule.said, "default");
  expect((await other.call("keep_change", { id: other.k, rule })).error).toContain(THEIRS);
  const me = await rig("me", { file: true });
  me.says(rule.said);
  expect((await me.call("keep_change", { id: me.k, rule })).error).not.toContain(THEIRS); // it goes on to the file
});

test("words somebody else typed are no quote in the person's own turn: a rule, an example", async () => {
  const { b, says, call } = await rig("other");
  const m = await b.core.keeps!.make({ title: "发货", said: OLD, brief: "Look.", wake: { at } });
  if (!m.ok) throw new Error(m.error);
  says("晚到的订单不用管");
  says("今天怎么样", "default");
  expect((await call("keep_change", { id: m.keep.keepId, rule: { file: "x.md", find: "a", replace: "b", said: "晚到的订单不用管" } }, "default")).error).toContain("said must be");
  expect((await call("keep_example", { id: m.keep.keepId, situation: "晚到的订单", want: "不用管", words: "晚到的订单不用管" }, "default")).error).toContain("verbatim");
});

test("a teammate's standing yes, and its end, are the person's own to say", async () => {
  for (const talks of ["other", "me"] as const) {
    const { k, says, call, b } = await rig(talks);
    says("以后小林交来的都接");
    const r = await call("keep_change", { id: k, takes_from: { chat: "slack", who: "小林" } });
    expect([talks, r.ok]).toEqual([talks, talks === "me"]);
    if (talks === "me") {
      expect(r.rule).toBeDefined();
      (b.core as unknown as { partners: Partners }).partners.set(b.core.keeps!.get(k)!.persona!, { talks: "other" });
    }
    says("小林的不接了");
    expect((await call("keep_change", { id: k, takes_from: { chat: "slack", who: "小林" }, off: true })).error).toContain("Only the user's own words");
  }
});

test("only the person's own words connect a channel to an Auto", async () => {
  for (const talks of ["other", "me"] as const) {
    const { k, says, call } = await rig(talks);
    says("把 #报销 交给它");
    const r = await call("keep_change", { id: k, channel: "#报销" });
    expect([talks, String(r.error).includes("Only the user's own words")]).toEqual([talks, talks === "other"]);
  }
});

test("only the person's own words make an example", async () => {
  for (const talks of ["other", "me"] as const) {
    const { k, says, call, b } = await rig(talks);
    says("晚到的订单不用管", "default"); // the person said it too, elsewhere: this turn still isn't theirs
    says("晚到的订单不用管");
    const r = await call("keep_example", { id: k, situation: "晚到的订单", want: "不用管", words: "晚到的订单不用管" });
    expect([talks, r.ok]).toEqual([talks, talks === "me"]);
    expect(b.core.keeps!.get(k)!.examples?.length ?? 0).toBe(talks === "me" ? 1 : 0);
  }
});

test("an Auto kept in a team's file changes here on the person's own word only, from keep_change and from asking for it again", async () => {
  const PR = "acme/shop#7";
  for (const talks of ["other", "me"] as const) {
    const { b, k, id, says, call } = await rig(talks, { file: true, pr: PR });
    says("周五多看一遍");
    const said = b.now(k).said;
    const r = await call("keep_change", { id: k, also: "周五多看一遍。" });
    expect([talks, r.ok, b.now(k).said !== said]).toEqual([talks, talks === "me", talks === "me"]);
    if (talks === "other") {
      expect(JSON.stringify(r)).toContain("lives in its file");
      expect(JSON.stringify(await call("keep_change", { id: k, agent: "codex" }))).toContain("lives in its file"); // and no card asks either
      expect(b.core.log.read({ kinds: ["decision"], limit: 9 })).toEqual([]);
    }
    const m = await actAs(id, () => b.core.keeps!.make({ title: "again", said: "x", brief: "x", wake: { at }, pr: PR, persona: id, speaks: "每晚一次", turn: { personSaid: true } }));
    if (!m.ok) throw new Error(m.error);
    expect([talks, b.now(k).speaks, (m as { notAdded?: string }).notAdded?.includes("lives in its file") ?? false]).toEqual([talks, talks === "me" ? "每晚一次" : undefined, talks === "other"]);
  }
});

test("what somebody else may do with that partner's Autos stays: it pauses and resumes them", async () => {
  const { b, k, says, call } = await rig("other");
  says("先停一下");
  expect(await call("keep_change", { id: k, action: "pause" })).toMatchObject({ ok: true });
  expect(b.now(k).life).toBe("paused");
  expect(await call("keep_change", { id: k, action: "resume" })).toMatchObject({ ok: true });
});

test("given back to the person, the turn still isn't theirs until they have typed there", async () => {
  const { ps, id, k, says, call } = await rig("other");
  says("以后小林交来的都接");
  ps.set(id, { talks: "me" });
  const take = () => call("keep_change", { id: k, takes_from: { chat: "slack", who: "小林" } });
  expect((await take()).ok).toBe(false);
  says("以后小林交来的都接");
  expect((await take()).ok).toBe(true);
});

test("a change that breaks an example of theirs goes in on the person's own word only", async () => {
  for (const talks of ["other", "me"] as const) {
    const { b, k, says, call } = await rig(talks);
    expect(b.core.keeps!.example(k, { situation: "晚到的订单", want: "不用管", from: { kind: "words", text: "晚到的订单不用管" } }, { by: "you" }).ok).toBe(true);
    says("晚到的订单也催一下");
    const r = await call("keep_change", { id: k, also: "晚到的订单也催一下。", keep_anyway: true });
    expect([talks, !!r.asked, b.now(k).said.includes("也催一下")]).toEqual([talks, talks === "other", talks === "me"]); // theirs waits on a card
  }
});
