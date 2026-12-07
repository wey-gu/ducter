// D883: a post in a channel bound to an Auto's inbox goes straight to the Auto. Against
// the fake Slack and the fake clock (channels-rig): the expense scenario of design/channels.md §18.1. A
// colleague who has no Ducter and isn't in the owner's Mem Space posts a receipt in #claim; the Auto's
// task opens by itself, the thread hears it, and the owner's partner is never woken unless the Auto
// asks the owner for a yes.
import { afterEach, expect, test } from "bun:test";
import type { Bodies, Helper, LogEvent } from "@ducter/protocol";
import { createChannelBind, type ChannelBind } from "../src/channel-bind.ts";
import { createChannelDoor, doorPrompt, doorReader, type ChannelDoor, type DoorVerdict } from "../src/channel-door.ts";
import { triggersPartner } from "../src/core.ts";
import { createHandoffs, type Handoffs } from "../src/handoffs.ts";
import { channelRig, waitFor } from "./channels-rig.ts";

const CLAIM = "C0CLAIM01";
const CHANNELS_MD = `| Channel | Channel id | Feeds inbox | Auto |
|---|---|---|---|
| #claim | \`${CLAIM}\` | \`expenses\` | \`auto/expense-check/AUTO.md\` |
`;
const PEOPLE_MD = "```csv\nslack_user_id,name,mem_member\nUKAI00001,kai,kai-member\nUWEY00001,wey-gu,wey-gu\n```\n";

let rig: ReturnType<typeof channelRig> | undefined;
let door: ChannelDoor | undefined;
afterEach(() => {
  door?.stop();
  door = undefined;
  rig?.stop();
  rig = undefined;
});

type Opened = { persona: string; title: string; brief: string; unattended?: true; untrusted?: { from: string[] } };

function setup(o: { judge?: (text: string) => DoorVerdict | undefined | Promise<DoorVerdict | undefined>; daily?: number; noRunner?: boolean } = {}) {
  rig = channelRig({ slackChannels: { [CLAIM]: "claim" }, slackNames: { USTRANGE1: "Mia Chen" } });
  const helper: Helper = { id: "h_exp", name: "expenses", about: "报销单：打车、餐费、住宿", brief: "Check each claim against the expense policy.", persona: "default", agentId: "a1", state: "on", createdAt: "2026-12-05T00:00:00Z", mem: "ready", ...(o.daily ? { daily: o.daily } : {}) };
  const told: { taskId: string; text: string }[] = [];
  const opened: Opened[] = [];
  const asked: string[] = [];
  const handoffs: Handoffs = createHandoffs({ log: rig.log, helper: (id) => (id === helper.id ? helper : undefined), now: () => rig!.clock.now() });
  let bind: ChannelBind | undefined;
  let n = 0;
  door = createChannelDoor({
    log: rig.log,
    now: () => rig!.clock.now(),
    lang: () => "zh",
    helper: (id) => (id === helper.id ? helper : undefined),
    runner: () => (o.noRunner ? undefined : { openTask: async (input) => (opened.push(input), { taskId: `t_exp${++n}` }) }),
    handoffs: () => handoffs,
    post: (id, text, o) => bind!.reply(id, text, o),
    owner: () => "wey-gu",
  });
  bind = createChannelBind({
    dataDir: rig.dir,
    log: rig.log,
    now: () => 1_700_000_000_000,
    lang: () => "zh",
    handoffs,
    local: (inbox) => (inbox === "expenses" ? { helper: helper.id, title: "报销核对", owner: "wey-gu", about: helper.about } : undefined),
    tellTask: async (taskId, text) => (told.push({ taskId, text }), true),
    atWork: () => true,
    post: (chat, text, thread, as) => rig!.hub.postAs("slack", chat, text, thread, as),
    chatName: (chat) => rig!.hub.chatName("slack", chat),
    judge: async (q) => (asked.push(q.reaction ? `:${q.reaction}:` : q.text), o.judge ? o.judge(q.text) : "work"),
    door: door!,
  });
  bind.load({ repo: "acme/flow", commit: "abc123", channels: CHANNELS_MD, people: PEOPLE_MD, autos: [] });
  rig.hub.setBinding(bind);
  return { rig, bind, handoffs, told, opened, asked, helper, door: door! };
}

const bound = () => rig!.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 200 }).filter((e) => (e.body as Bodies["bridge_msg"]).binding) as LogEvent<"bridge_msg">[];
const posts = () => rig!.sl.sent("chat.postMessage").filter((p) => p.channel === CLAIM);
const report = (taskId: string, state: Bodies["report"]["state"], summary: string) =>
  rig!.log.append({ stream: `task:${taskId}`, origin: "task", kind: "report", body: { taskId, state, summary, questions: [], evidence: [] } } as never) as LogEvent<"report">;

test("a colleague outside the Space posts a receipt: the Auto's task opens at once, the thread hears it, the owner's partner never wakes", async () => {
  const { rig, handoffs, told, opened, door } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("USTRANGE1", "上周出差的打车费", { subtype: "file_share", files: [{ id: "F9", name: "didi.jpg", size: 3, url_private_download: `${rig.sl.api.replace(/\/api$/, "")}/files/none` }] }, CLAIM);
  await waitFor(() => opened.length === 1);
  // The item is the one hand-off record, taken by the Auto's own task, never woken through the partner.
  const e = bound()[0]!;
  expect(e.body).toMatchObject({ direction: "in", helper: "h_exp", state: "auto", binding: { kind: "act", unknown: true, whoId: "USTRANGE1" } });
  expect(triggersPartner(e)).toBe(false);
  expect(handoffs.byMessage(e.body.messageId)).toMatchObject({ state: "taken", taskId: "t_exp1", from: { binding: `slack:${CLAIM}/${root}` } });
  // The task: the helper's partner, unattended, marked as carrying a chat's words, the post fenced as data.
  const t = opened[0]!;
  expect(t).toMatchObject({ persona: "default", unattended: true, untrusted: { from: ["chat"] } });
  expect(t.brief).toContain("Check each claim against the expense policy.");
  expect(t.brief).toContain("<channel-message>");
  expect(t.brief).toContain("上周出差的打车费");
  expect(t.brief).toContain('"name": "didi.jpg"');
  // Someone the people file doesn't list: the transport's identity, said as exactly that.
  expect(t.brief).toContain("not in the team's people file");
  expect(t.brief).toContain("USTRANGE1");
  // 收到 in the thread, under the Auto's name.
  await waitFor(() => posts().length === 1);
  expect(posts()[0]).toMatchObject({ thread_ts: root, username: "报销核对（wey-gu 的 Auto）", text: "收到，在处理了。" });
  // One question when something is missing: into the thread; the answer goes into the task.
  expect(await door.reply("t_exp1", "麻烦补一下出差审批单号")).toBe(true);
  expect(posts().at(-1)).toMatchObject({ thread_ts: root, text: "麻烦补一下出差审批单号" });
  rig.sl.inChannel("USTRANGE1", "TRIP-2291", { thread_ts: root }, CLAIM);
  await waitFor(() => told.length === 1);
  expect(told[0]!.taskId).toBe("t_exp1");
  // Done: the summary goes into the thread (the task said nothing there since the answer), the record ends, nobody wakes.
  const done = report("t_exp1", "done", "已登记：打车 86 元，出差 TRIP-2291，按准则第 3 版核对过，等财务付款。");
  expect(door.wakes(done)).toBe(false);
  await waitFor(() => posts().length === 3);
  expect(posts().at(-1)).toMatchObject({ thread_ts: root, text: "已登记：打车 86 元，出差 TRIP-2291，按准则第 3 版核对过，等财务付款。" });
  await waitFor(() => handoffs.ofHelper("h_exp")[0]?.state === "done");
  // Nothing of it reached the owner's conversation.
  expect(rig.userMsgs()).toEqual([]);
});

test("the Auto asking its owner for a yes (before marking paid) wakes the owner's partner; a task that broke does too and the thread hears it", async () => {
  const { rig, opened, door, handoffs } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "报销：12 月 3 日打车 86 元", {}, CLAIM);
  await waitFor(() => opened.length === 1);
  expect(door.wakes(report("t_exp1", "progress", "reading the receipt"))).toBe(false);
  expect(door.wakes(report("t_exp1", "needs_input", "Mark E-104 paid?"))).toBe(true);
  const failed = report("t_exp1", "failed", "the expense system refused the login");
  expect(door.wakes(failed)).toBe(true);
  await waitFor(() => posts().length === 2);
  expect(posts().at(-1)).toMatchObject({ thread_ts: root, text: "这件没能办完，交回给 wey-gu 了。" });
  await waitFor(() => handoffs.ofHelper("h_exp")[0]?.state === "returned");
  // Anything not a bound item's is untouched.
  expect(door.wakes(report("t_other", "done", "x"))).toBe(true);
});

test("D898: the task's reply that waits for :ok: says which, in the poster's language; the brief tells it how", async () => {
  const { rig, opened, door } = setup();
  await rig.linked("slack");
  rig.sl.inChannel("UKAI00001", "午饭 120 元，帮我报一下", {}, CLAIM);
  await waitFor(() => opened.length === 1);
  expect(opened[0]!.brief).toContain("inbox_reply's awaits");
  await waitFor(() => posts().length === 1);
  expect(await door.reply("t_exp1", "核对好了：午饭 120 元，在准则之内。", { awaits: "ok" })).toBe(true);
  expect(posts().at(-1)!.text).toBe("核对好了：午饭 120 元，在准则之内。\n给这条点 :ok: 就开始。");
  rig.sl.reacts("UKAI00001", CLAIM, rig.sl.lastTs(), "heart");
  await waitFor(() => posts().length === 3);
  expect(posts().at(-1)!.text).toBe("kai，要开始请给上面那条点 :ok:，:heart: 不算。");
});

test("a task that answered in the thread itself: its done isn't posted a second time", async () => {
  const { rig, opened, door } = setup();
  await rig.linked("slack");
  rig.sl.inChannel("UKAI00001", "报销：午饭 120 元", {}, CLAIM);
  await waitFor(() => opened.length === 1);
  await waitFor(() => posts().length === 1);
  expect(await door.reply("t_exp1", "核对好了：午饭 120 元，已记为同意，付款还是财务来。")).toBe(true);
  report("t_exp1", "done", "Recorded as agreed: lunch 120.");
  await new Promise((r) => setTimeout(r, 80));
  expect(posts().map((p) => p.text)).toEqual(["收到，在处理了。", "核对好了：午饭 120 元，已记为同意，付款还是财务来。"]);
});

test("thanks and chit-chat in the channel make no item: no task, no reply, nobody woken; a later post in that thread is read again", async () => {
  const { rig, opened, asked, handoffs } = setup({ judge: (t) => (/谢谢|午饭吃啥/.test(t) ? "not" : "work") });
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "谢谢财务！", {}, CLAIM);
  await waitFor(() => bound().length === 1);
  const e = bound()[0]!;
  expect(e.body.state).toBe("not_work");
  expect(triggersPartner(e)).toBe(false);
  expect(handoffs.byMessage(e.body.messageId)).toBeUndefined();
  expect(opened).toEqual([]);
  expect(posts()).toEqual([]);
  // In that same thread, something that is work: it is read again, and it is an item.
  rig.sl.inChannel("UKAI00001", "对了，还有一张 45 元的停车票", { thread_ts: root }, CLAIM);
  await waitFor(() => opened.length === 1);
  expect(asked).toEqual(["谢谢财务！", "对了，还有一张 45 元的停车票"]);
  expect(opened[0]!.brief).toContain("45 元的停车票");
});

test("a thanks after the Auto finished opens nothing; the model judges, no phrase list (the reader's words are what it got)", async () => {
  const { rig, opened, asked } = setup({ judge: (t) => (t.includes("辛苦") ? "not" : "work") });
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "报销：打车 86 元", {}, CLAIM);
  await waitFor(() => opened.length === 1);
  report("t_exp1", "done", "已登记：打车 86 元。");
  await waitFor(() => posts().length === 2);
  rig.sl.inChannel("UKAI00001", "辛苦了", { thread_ts: root }, CLAIM);
  await waitFor(() => asked.length === 2);
  await new Promise((r) => setTimeout(r, 50));
  expect(opened).toHaveLength(1);
  expect(bound().at(-1)!.body.state).toBe("not_work");
});

test("the reader down or unsure: it is work (the Auto can still decline it)", async () => {
  const { rig, opened } = setup({ judge: () => Promise.reject(new Error("no model")) });
  await rig.linked("slack");
  rig.sl.inChannel("UKAI00001", "报销：打车 86 元", {}, CLAIM);
  await waitFor(() => opened.length === 1);
});

test("past the Auto's daily cap, or with no runner yet, the item waits for the owner as before (the partner's card)", async () => {
  const { rig, opened, handoffs } = setup({ daily: 1 });
  await rig.linked("slack");
  rig.sl.inChannel("UKAI00001", "报销：打车 86 元", {}, CLAIM);
  await waitFor(() => opened.length === 1);
  rig.sl.inChannel("UKAI00001", "报销：午饭 120 元", {}, CLAIM);
  await waitFor(() => bound().length === 2);
  const second = bound()[1]!;
  expect(second.body.state).toBeUndefined();
  expect(triggersPartner(second)).toBe(true);
  expect(handoffs.byMessage(second.body.messageId)).toMatchObject({ state: "given" });
  expect(opened).toHaveLength(1);
});

test("the owner posting in the channel is a claimant like anyone: an item for the Auto, never a rule change", async () => {
  const { rig, opened } = setup();
  await rig.linked("slack");
  rig.sl.inChannel("UWEY00001", "以后超过 500 的先问我。另外报销：机场大巴 30 元", {}, CLAIM);
  await waitFor(() => opened.length === 1);
  const e = bound()[0]!;
  expect(e.body).toMatchObject({ state: "auto", binding: { who: "wey-gu", member: "mem:member/wey-gu" } });
  expect(e.body.mine).toBeUndefined();
  expect(opened[0]!.brief).toContain("They are not the user");
});

test("the reader: one JSON object, two tries, nothing readable is no verdict", async () => {
  const q = { auto: "报销核对", about: "报销单", channel: "#claim", who: "kai", known: true, text: "谢谢", files: [] };
  expect(doorPrompt(q)).toContain('"""谢谢"""');
  expect(await doorReader(async () => ({ text: '```json\n{"work": false, "why": "thanks"}\n```' }))(q)).toBe("not");
  expect(await doorReader(async () => ({ text: '{"work": true}' }))(q)).toBe("work");
  let n = 0;
  expect(await doorReader(async () => (n++, { text: "hmm" }))(q)).toBeUndefined();
  expect(n).toBe(2);
});

test("an item the Auto declines is said back into the thread (D609) and wakes nobody", async () => {
  const { rig, opened, door, handoffs } = setup();
  await rig.linked("slack");
  rig.sl.inChannel("USTRANGE1", "帮我订一张去上海的机票", {}, CLAIM);
  await waitFor(() => opened.length === 1);
  await handoffs.finishForTask("t_exp1", "declined", { why: "报销核对只登记已经花了的钱", say: false });
  expect(door.wakes(report("t_exp1", "blocked", "Declined: not an expense claim."))).toBe(false);
});
