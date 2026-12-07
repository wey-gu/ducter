// D-PENDING-BRIDGEDOOR (design/channels.md §18.2): a team group reaches an Auto through Nowledge Mem's
// chat-app connector. Mem forwards a bound group's post as ordinary Bridge mail to the Auto's contact
// with `origin` in its metadata, and posts a Bridge reply into the thread. Here: the fake helper
// mailbox stands in for Mem, the real door (channel-door.ts) and the real hand-off store run, and the
// partner's own Bridge check carries the mail. Nothing reaches Mem, Feishu or Slack.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies, LogEvent } from "../../protocol/src/index.ts";
import { chatOriginOf } from "../../protocol/src/chat-origin.ts";
import { createChannelDoor, type ChannelDoor, type DoorVerdict } from "../../core/src/channel-door.ts";
import { createHelpers } from "../../core/src/helpers.ts";
import { triggersPartner } from "../../core/src/core.ts";
import { createPartner, type BridgeClient, type BridgeMessage } from "../src/index.ts";
import { FakeClock, fakeCore, fakeMemory, fakeRunner } from "./fakes.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "ducter-group-bridge-"));
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));

let door: ChannelDoor | undefined;
afterEach(() => {
  door?.stop();
  door = undefined;
});

/** The helper's mailbox as Mem would show it: reply results scripted per call. */
function memBox() {
  const replies: { messageId: string; text: string }[] = [];
  const mail: BridgeMessage[] = [];
  const next: ("ok" | "unknown" | "refused")[] = [];
  const bridge: BridgeClient = {
    async check(known) {
      return { ok: true, messages: mail.filter((m) => !known.has(m.messageId)) };
    },
    async reply(messageId, text) {
      const how = next.shift() ?? "ok";
      replies.push({ messageId, text });
      if (how === "unknown") return { ok: false, reason: "unavailable", message: "no answer", operation: `op-${replies.length}` };
      if (how === "refused") return { ok: false, reason: "refused", message: "no" };
      return { ok: true, messageId: `r-${replies.length}` };
    },
  };
  return { bridge, replies, mail, next };
}

let pmid = 0;
const FEISHU = (thread: string, sender = { id: "ou_mia", name: "Mia Chen" } as { id: string; name: string; member?: string }, key = `feishu:om_post${++pmid}`) => ({ app: "feishu", chat: "oc_claims", chatName: "报销群", thread, key, sender, attachments: [] as { uri: string; name?: string }[] });

async function setup(o: { judge?: (text: string) => DoorVerdict | undefined; daily?: number; noBridgeSay?: boolean } = {}) {
  const clock = new FakeClock();
  clock.t = Date.parse("2026-12-07T03:00:00Z");
  const fc = fakeCore(clock, tmp());
  const fr = fakeRunner(async (_i, s) => s.end());
  fr.bindCards(fc.cards);
  const helpers = createHelpers({
    dataDir: fc.core.dataDir,
    partnerName: () => "Ducter",
    home: () => "hel",
    link: () => ({ connectAs: async (id) => ({ ok: true, context: `${id}-on-hel`, connectionId: `c-${id}`, spaceId: "personal-1" }), revokeConnection: async () => true }),
  });
  (fc.core as { helpers?: unknown }).helpers = helpers;
  const made = helpers.make({ name: "expenses", about: "报销单：打车、餐费、住宿", brief: "Check each claim against the expense policy." });
  if (!made.ok) throw new Error("helper not made");
  await helpers.tick();
  const opened: { title: string; brief: string; unattended?: true; untrusted?: { from: string[] } }[] = [];
  const told: { taskId: string; text: string }[] = [];
  const asked: string[] = [];
  let n = 0;
  door = createChannelDoor({
    log: fc.core.log,
    now: clock.now,
    lang: () => "zh",
    helper: (id) => ((h) => (h && o.daily ? { ...h, daily: o.daily } : h))(helpers.get(id)),
    runner: () => ({ openTask: async (input) => (opened.push(input), { taskId: `t_exp${++n}` }) }),
    handoffs: () => fc.core.handoffs!,
    post: async () => {
      throw new Error("Ducter's own adapter must never carry a Mem group's words");
    },
    owner: () => "wey-gu",
    judge: async (q) => (asked.push(q.text), o.judge ? o.judge(q.text) : "work"),
    atWork: () => true,
    tellTask: async (taskId, text) => (told.push({ taskId, text }), true),
    title: () => "报销核对",
  });
  (fc.core as { channelDoor?: unknown }).channelDoor = door;
  const main = memBox();
  const hb = memBox();
  const partner = createPartner(fc.core, fr.runner, { now: clock.now, persistState: false, settleMs: 0, onError: (e: unknown) => console.error(e), memory: fakeMemory([]).memory, bridge: main.bridge, helperBridge: () => hb.bridge, bridgeIntervalMs: 0, bridgeRecoverMs: 0, bridgeStartMark: false, stallEveryMs: 10 });
  if (o.noBridgeSay) door.setBridgeSay(undefined);
  const helperId = made.helper.id;
  const post = (messageId: string, text: string, origin: ReturnType<typeof FEISHU>, extra: Partial<BridgeMessage> = {}) =>
    hb.mail.push({ messageId, from: "Mem chat connector", mine: true, text, origin, space: "personal-1", ...extra });
  const ins = () => fc.events.filter((e) => e.kind === "bridge_msg" && (e.body as Bodies["bridge_msg"]).direction === "in").map((e) => e as LogEvent<"bridge_msg">);
  const outs = () => fc.events.filter((e) => e.kind === "bridge_msg" && (e.body as Bodies["bridge_msg"]).direction === "out").map((e) => e.body as Bodies["bridge_msg"]);
  const report = (taskId: string, state: Bodies["report"]["state"], summary: string) => fc.core.log.append({ stream: `task:${taskId}`, origin: "task", kind: "report", body: { taskId, state, summary, questions: [], evidence: [] } } as never) as LogEvent<"report">;
  return { clock, fc, fr, partner, helpers, helperId, hb, opened, told, asked, post, ins, outs, report, door: door! };
}

describe("the envelope: one parser", () => {
  const SOURCE = { kind: "im", provider: "Feishu", tenant_id: "t1", conversation_id: "oc_1", conversation_name: "报销群", thread_id: "om_9", provider_message_id: "om_10", provider_event_id: "ev_1", permalink: "https://applink.feishu.cn/x", subject_id: "ou_mia", principal_kind: "member", display_name_snapshot: "Mia Chen", on_behalf_of_member_id: "m_123", member_name: "mia", identity_binding_id: "ib1", room_binding_id: "rb1", room_binding_generation: 2, verification_method: "provider_signature", observed_at: "2026-12-07T03:00:00Z" };
  test("reads Mem's structured source and its chat-attachment references, top level or under message", () => {
    const refs = [{ kind: "source", uri: "nowledgemem://sources/a1", title: "didi.jpg", media_type: "image/jpeg", size_bytes: 31337, origin: "chat_attachment" }, { kind: "memory", uri: "nowledgemem://memory/m1", title: "policy" }];
    const want = { app: "feishu", chat: "oc_1", chatName: "报销群", thread: "om_9", key: "feishu:om_10", permalink: "https://applink.feishu.cn/x", sender: { id: "ou_mia", name: "Mia Chen", member: "mia" }, attachments: [{ uri: "nowledgemem://sources/a1", name: "didi.jpg", mediaType: "image/jpeg", bytes: 31337 }] };
    expect(chatOriginOf({ source: SOURCE, references: refs, body: "上周的打车费" })).toEqual(want);
    expect(chatOriginOf({ message: { source: SOURCE, references: refs } })).toEqual(want);
  });
  test("someone Mem doesn't hold as a member is unknown; no thread is the group itself; no provider id leaves the Bridge id as the key", () => {
    const { thread_id: _t, provider_message_id: _p, ...rest } = SOURCE;
    expect(chatOriginOf({ source: { ...rest, principal_kind: "external_user" } })).toEqual({ app: "feishu", chat: "oc_1", chatName: "报销群", thread: "oc_1", permalink: "https://applink.feishu.cn/x", sender: { id: "ou_mia", name: "Mia Chen" }, attachments: [] });
  });
  test("only the structured field counts: none, another kind, a source missing who or where, or words in the body are ordinary mail", () => {
    expect(chatOriginOf({ body: "hi" })).toBeUndefined();
    expect(chatOriginOf({ body: JSON.stringify({ source: SOURCE }) })).toBeUndefined();
    expect(chatOriginOf({ metadata: { source: SOURCE } })).toBeUndefined();
    expect(chatOriginOf({ source: { ...SOURCE, kind: "email" } })).toBeUndefined();
    expect(chatOriginOf({ source: { ...SOURCE, subject_id: "" } })).toBeUndefined();
    expect(chatOriginOf({ source: { ...SOURCE, conversation_id: undefined } })).toBeUndefined();
  });
});

describe("a Mem group's post goes through the same door", () => {
  test("taken at once: the Auto's task opens, 收到 / the question / done go back by Bridge reply, never the own adapter, and the owner's partner never wakes", async () => {
    const t = await setup();
    t.post("bm-1", "上周出差的打车费，86 元", FEISHU("om_1"));
    await t.partner.checkBridge();
    await settle();
    expect(t.opened).toHaveLength(1);
    expect(t.opened[0]).toMatchObject({ unattended: true, untrusted: { from: ["chat"] } });
    expect(t.opened[0]!.brief).toContain("a feishu group the user connected to it through Nowledge Mem");
    expect(t.opened[0]!.brief).toContain("no Mem member the connector knows");
    expect(t.opened[0]!.brief).toContain("ou_mia");
    expect(t.opened[0]!.brief).toContain("上周出差的打车费");
    const e = t.ins()[0]!;
    expect(e.body).toMatchObject({ messageId: "bm-1", helper: t.helperId, state: "auto", binding: { kind: "act", via: { kind: "mem", app: "feishu", channel: "报销群", thread: "om_1" }, unknown: true } });
    expect(triggersPartner(e)).toBe(false);
    expect(t.fc.core.handoffs!.byMessage("bm-1")).toMatchObject({ state: "taken", taskId: "t_exp1", from: { binding: "mem:feishu:oc_claims/om_1" } });
    // Named by the poster's own words, never by the line that says who and where.
    expect(t.fc.core.handoffs!.byMessage("bm-1")?.item.title).toBe("上周出差的打车费，86 元");
    expect(t.opened[0]!.title).toBe("上周出差的打车费，86 元");
    // 收到 by Bridge reply to the forwarded message (Mem posts it into the thread).
    expect(t.hb.replies).toEqual([{ messageId: "bm-1", text: "报销核对：收到，在处理了。" }]);
    expect(t.outs().filter((b) => b.state === "sent")[0]).toMatchObject({ inReplyTo: "bm-1", helper: t.helperId, taskId: "t_exp1" });
    // The task's one question, the same way.
    expect(await t.door.reply("t_exp1", "麻烦补一下出差审批单号")).toBe(true);
    expect(t.hb.replies.at(-1)).toEqual({ messageId: "bm-1", text: "报销核对：麻烦补一下出差审批单号" });
    // Mia answers in the thread: Mem forwards it as new mail on the same thread; it goes into the task, unread.
    t.post("bm-2", "TRIP-2291", FEISHU("om_1"));
    await t.partner.checkBridge();
    await settle();
    expect(t.told).toEqual([{ taskId: "t_exp1", text: expect.stringContaining("TRIP-2291") }]);
    expect(t.asked).toHaveLength(1); // a reply into a task at work is not read again
    expect(t.ins().at(-1)!.body).toMatchObject({ messageId: "bm-2", taskId: "t_exp1", state: "task", binding: { kind: "follow-up" } });
    // Done: the summary goes into the thread (the task said nothing since the answer), nobody wakes.
    const done = t.report("t_exp1", "done", "已登记：打车 86 元，出差 TRIP-2291。");
    expect(t.door.wakes(done)).toBe(false);
    await settle(60);
    expect(t.hb.replies.at(-1)).toEqual({ messageId: "bm-1", text: "报销核对：已登记：打车 86 元，出差 TRIP-2291。" });
    expect(t.fc.core.handoffs!.byMessage("bm-1")?.state).toBe("done");
    expect(t.hb.replies).toHaveLength(3);
    expect(t.fc.events.filter((x) => x.kind === "ai_msg")).toEqual([]);
  }, 20_000);

  test("a failed task says so in the thread and wakes the owner's partner", async () => {
    const t = await setup();
    t.post("bm-1", "报销：12 月 3 日打车 86 元", FEISHU("om_1", { id: "ou_kai", name: "Kai", member: "kai" }));
    await t.partner.checkBridge();
    await settle();
    expect(t.opened[0]!.brief).toContain("Kai (kai in Mem)");
    const failed = t.report("t_exp1", "failed", "the policy file didn't load");
    expect(t.door.wakes(failed)).toBe(true);
    await settle(60);
    expect(t.hb.replies.at(-1)).toEqual({ messageId: "bm-1", text: "报销核对：这件没能办完，交回给 wey-gu 了。" });
    expect(t.fc.core.handoffs!.byMessage("bm-1")?.state).toBe("returned");
  }, 20_000);

  test("not work: logged, no item, no reply, nobody woken", async () => {
    const t = await setup({ judge: (s) => (/谢谢/.test(s) ? "not" : "work") });
    t.post("bm-1", "谢谢大家", FEISHU("om_7"));
    await t.partner.checkBridge();
    await settle();
    expect(t.ins()[0]!.body.state).toBe("not_work");
    expect(t.opened).toEqual([]);
    expect(t.hb.replies).toEqual([]);
    expect(t.fc.core.handoffs!.byMessage("bm-1")).toBeUndefined();
  }, 20_000);

  test("past the daily cap the item waits for the owner as before, and their partner is woken", async () => {
    const t = await setup({ daily: 1 });
    t.post("bm-1", "打车 86 元", FEISHU("om_1"));
    await t.partner.checkBridge();
    await settle();
    t.post("bm-2", "餐费 120 元", FEISHU("om_2"));
    const woke = await t.partner.checkBridge();
    await settle();
    expect(t.opened).toHaveLength(1);
    expect(woke).toBe(1);
    const second = t.ins().find((e) => e.body.messageId === "bm-2")!;
    expect(second.body.state).toBeUndefined();
    expect(t.fc.core.handoffs!.byMessage("bm-2")?.state).toBe("given");
  }, 20_000);

  test("one key per Bridge message: the same message read again opens nothing more and says nothing more", async () => {
    const t = await setup();
    t.post("bm-1", "打车 86 元", FEISHU("om_1"));
    await t.partner.checkBridge();
    await settle();
    // Mem lists it again (a re-read of the inbox, a second check).
    await t.partner.checkBridge();
    await t.partner.checkBridge();
    await settle();
    expect(t.opened).toHaveLength(1);
    expect(t.hb.replies).toHaveLength(1);
    expect(t.ins().filter((e) => e.body.messageId === "bm-1")).toHaveLength(1);
  }, 20_000);

  test("an unknown outcome of a reply is recorded and never sent again", async () => {
    const t = await setup();
    t.hb.next.push("unknown");
    t.post("bm-1", "打车 86 元", FEISHU("om_1"));
    await t.partner.checkBridge();
    await settle();
    expect(t.hb.replies).toHaveLength(1);
    expect(t.outs().some((b) => b.inReplyTo === "bm-1" && b.state === "unknown")).toBe(true);
    await t.partner.checkBridge();
    await settle(60);
    expect(t.hb.replies).toHaveLength(1);
    // Nobody was told: a thread's line is not the owner's to hear.
    expect(t.fc.events.filter((x) => x.kind === "ai_msg")).toEqual([]);
  }, 20_000);

  test("the same post forwarded again under a new Bridge id (one provider message) is one item", async () => {
    const t = await setup();
    t.post("bm-1", "打车 86 元", FEISHU("om_1", undefined, "feishu:om_1"));
    await t.partner.checkBridge();
    await settle();
    t.post("bm-1b", "打车 86 元", FEISHU("om_1", undefined, "feishu:om_1"));
    const woke = await t.partner.checkBridge();
    await settle();
    expect(woke).toBe(0);
    expect(t.opened).toHaveLength(1);
    expect(t.told).toEqual([]);
    expect(t.hb.replies).toHaveLength(1);
    expect(t.ins().find((e) => e.body.messageId === "bm-1b")!.body.state).toBe("duplicate");
  }, 20_000);

  test("mail with no source is ordinary helper mail, never the door", async () => {
    const t = await setup();
    t.hb.mail.push({ messageId: "bm-x", from: "Mem chat connector", mine: true, text: "报销群 Mia：打车 86 元", space: "personal-1" });
    await t.partner.checkBridge();
    await settle();
    expect(t.opened).toEqual([]);
    expect(t.hb.replies).toEqual([]);
    expect(t.ins()[0]!.body.binding).toBeUndefined();
  }, 20_000);
});
