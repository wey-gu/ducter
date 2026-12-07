// D856: a Slack channel bound to an Auto's inbox, through Ducter's own Slack app, against the
// fake Slack and the fake clock the channel tests use. The binding comes from a flow repository's
// channels.md and auto/tables/people.md; what arrives is Bridge mail to the Auto's inbox; its reply goes into the thread.
import { afterEach, expect, test } from "bun:test";
import type { Bodies, Helper } from "@ducter/protocol";
import { createChannelBind, parseChannelsMd, parsePeopleMd, type ChannelBind } from "../src/channel-bind.ts";
import { createHandoffs, type Handoffs } from "../src/handoffs.ts";
import { slackManifest } from "../src/channels/index.ts";
import { channelRig, waitFor } from "./channels-rig.ts";

const CLAIM = "C0CLAIM01";
const RELEASE = "C0RELEASE";
const CHANNELS_MD = `# Channels

| Channel | Channel id | Feeds inbox | Auto |
|---|---|---|---|
| #claim | | \`expenses\` | [\`auto/expense-check.md\`](auto/expense-check.md) |
| #release | \`${RELEASE}\` | \`mem-release\` | [\`auto/mem-release.md\`](auto/mem-release.md) |
`;
const PEOPLE_MD = `---
title: People
---

\`\`\`csv
slack_user_id,name,mem_member,role
UKAI00001,kai,kai-member,member
ULIN00001,lin,lin-member,finance
\`\`\`
`;

const helper: Helper = { id: "h_exp", name: "expenses", about: "", brief: "", persona: "default", agentId: "a1", state: "on", createdAt: "2026-12-05T00:00:00Z", mem: "ready" };

let rig: ReturnType<typeof channelRig> | undefined;
afterEach(() => {
  rig?.stop();
  rig = undefined;
});

function setup(o: { local?: boolean } = {}) {
  rig = channelRig({ slackChannels: { [CLAIM]: "claim", C1: "general" } });
  const told: { taskId: string; text: string }[] = [];
  const handoffs: Handoffs = createHandoffs({ log: rig.log, helper: (id) => (id === helper.id ? helper : undefined), now: () => rig!.clock.now() });
  const make = () =>
    createChannelBind({
      dataDir: rig!.dir,
      log: rig!.log,
      // Slack's own clock: the fake's ts start at 1700000000, so a read-back starts there too.
      now: () => 1_700_000_000_000,
      lang: () => "zh",
      handoffs,
      local: (inbox) => (o.local !== false && inbox === "expenses" ? { helper: helper.id, title: "报销核对", owner: "wey-gu" } : undefined),
      tellTask: async (taskId, text) => (told.push({ taskId, text }), true),
      atWork: () => true,
      post: (chat, text, thread, as) => rig!.hub.postAs("slack", chat, text, thread, as),
      chatName: (chat) => rig!.hub.chatName("slack", chat),
      saveFile: async (_b, name) => `nowledgemem://artifact/${name}`,
    });
  const bind = make();
  bind.load({ repo: "acme/flow", commit: "abc123", channels: CHANNELS_MD, people: PEOPLE_MD, autos: [{ inbox: "mem-release", title: "Mem release", owner: "wey-gu" }] });
  rig.hub.setBinding(bind);
  return { rig, bind, handoffs, told, make };
}

const boundMsgs = () => rig!.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 200 }).map((e) => e.body as Bodies["bridge_msg"]).filter((b) => b.binding);
const envOf = (b: Bodies["bridge_msg"]) => JSON.parse(/```json\n([\s\S]*)\n```/.exec(b.text)![1]!);

test("channels.md and auto/tables/people.md read as the flow repository writes them", () => {
  const rows = parseChannelsMd(CHANNELS_MD);
  expect(rows.map((r) => [r.channel, r.channelId, r.inbox])).toEqual([
    ["#claim", undefined, "expenses"],
    ["#release", RELEASE, "mem-release"],
  ]);
  expect(parsePeopleMd(PEOPLE_MD)).toEqual([
    { slackId: "UKAI00001", name: "kai", member: "mem:member/kai-member" },
    { slackId: "ULIN00001", name: "lin", member: "mem:member/lin-member" },
  ]);
  // The manifest asks for what a binding needs: reactions as they happen, and a channel's name.
  const m = JSON.parse(slackManifest("Ducter"));
  expect(m.oauth_config.scopes.bot).toEqual(expect.arrayContaining(["reactions:read", "channels:read", "chat:write.customize"]));
  expect(m.settings.event_subscriptions.bot_events).toContain("reaction_added");
});

test("a thread's first message in a bound channel is an act to the Auto's inbox, as Bridge mail; never the partner's words", async () => {
  const { rig, handoffs } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "报销：12 月 3 日打车 86 元", {}, CLAIM);
  const b = await waitFor(() => boundMsgs()[0]);
  expect(b).toMatchObject({ direction: "in", helper: helper.id, agent: "Slack #claim", binding: { kind: "act", conversation: `slack:${CLAIM}/${root}`, who: "kai", whoId: "UKAI00001", member: "mem:member/kai-member" } });
  expect(b.mine).toBeUndefined();
  expect(b.state).toBeUndefined();
  expect(envOf(b)).toMatchObject({ kind: "act", to: "expenses", from: { member: "mem:member/kai-member", slack_user_id: "UKAI00001" }, slack: { ts: root, thread_ts: root }, text: "报销：12 月 3 日打车 86 元" });
  // One hand-off record, the same one Bridge mail to the inbox makes.
  expect(handoffs.byMessage(b.messageId)).toMatchObject({ state: "given", to: { helper: helper.id }, from: { binding: `slack:${CLAIM}/${root}` } });
  expect(rig.userMsgs()).toEqual([]);
});

test("a reply in the thread is a follow-up into the task on that conversation (waiting for one until it takes it)", async () => {
  const { rig, bind, handoffs, told } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "报销：打车 86 元", {}, CLAIM);
  const act = await waitFor(() => boundMsgs()[0]);
  // Before any task took it: the follow-up waits.
  rig.sl.inChannel("UKAI00001", "补一张票", { thread_ts: root }, CLAIM);
  await new Promise((r) => setTimeout(r, 100));
  expect(told).toEqual([]);
  handoffs.claim(act.messageId, "t_exp");
  await bind.flush();
  expect(told.map((x) => x.taskId)).toEqual(["t_exp"]);
  expect(envOf({ text: told[0]!.text } as Bodies["bridge_msg"])).toMatchObject({ kind: "follow-up", conversation: `slack:${CLAIM}/${root}`, text: "补一张票" });
  // Once it is taken, a reply goes straight in, on the same conversation, logged for the task only.
  rig.sl.inChannel("ULIN00001", "已付 MRC-0042", { thread_ts: root }, CLAIM);
  await waitFor(() => told.length === 2);
  expect(envOf({ text: told[1]!.text } as Bodies["bridge_msg"])).toMatchObject({ kind: "follow-up", from: { slack_user_id: "ULIN00001" }, text: "已付 MRC-0042" });
  const f = boundMsgs().at(-1)!;
  expect(f).toMatchObject({ state: "task", taskId: "t_exp", binding: { kind: "follow-up", who: "lin" } });
  // Still one record for the thread.
  expect(handoffs.ofHelper(helper.id)).toHaveLength(1);
});

test("a reaction in the thread is a follow-up naming the message it is on", async () => {
  const { rig, handoffs, told } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "报销：午饭 120 元", {}, CLAIM);
  const act = await waitFor(() => boundMsgs()[0]);
  handoffs.claim(act.messageId, "t_exp");
  rig.sl.reacts("ULIN00001", CLAIM, root, "ok");
  await waitFor(() => told.length === 1);
  expect(envOf({ text: told[0]!.text } as Bodies["bridge_msg"])).toMatchObject({ kind: "follow-up", reaction: "ok", from: { slack_user_id: "ULIN00001", member: "mem:member/lin-member" }, slack: { on: root, thread_ts: root } });
  // A reaction outside any conversation it carries reaches nobody.
  rig.sl.reacts("ULIN00001", CLAIM, "1690000000.000100", "ok");
  await new Promise((r) => setTimeout(r, 100));
  expect(told).toHaveLength(1);
});

test("the Auto's reply goes into the thread as 「{Auto}（{owner} 的 Auto）」, after Slack's Retry-After", async () => {
  const { rig, bind, handoffs, told } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "报销：打车 86 元", {}, CLAIM);
  const act = await waitFor(() => boundMsgs()[0]);
  expect(bind.owns(act.messageId)).toBe(true);
  rig.sl.failNext("chat.postMessage", 429, { ok: false, error: "ratelimited" }, { "retry-after": "7" });
  expect(await bind.reply(act.messageId, "核对好了：打车 86 元，等你的 :ok:")).toBe(true);
  expect(rig.sleeps).toContain(7000);
  const post = rig.sl.sent("chat.postMessage").at(-1)!;
  expect(post).toMatchObject({ channel: CLAIM, thread_ts: root, username: "报销核对（wey-gu 的 Auto）", text: "核对好了：打车 86 元，等你的 :ok:" });
  // No face of its own: the app's icon, never a partner's.
  expect(post.icon_url).toBeUndefined();
  // A reaction on the Auto's own reply is a follow-up on the same conversation too.
  handoffs.claim(act.messageId, "t_exp");
  rig.sl.reacts("UKAI00001", CLAIM, rig.sl.lastTs(), "ok");
  await waitFor(() => told.length === 1);
  expect(envOf({ text: told[0]!.text } as Bodies["bridge_msg"])).toMatchObject({ kind: "follow-up", reaction: "ok", conversation: `slack:${CLAIM}/${root}` });
});

test("D898: a reply that waits for :ok: says so; another reaction on it is told once in the thread and still reaches the Auto", async () => {
  const { rig, bind, handoffs, told } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "准备 0.10.3 的 rc1", {}, CLAIM);
  const act = await waitFor(() => boundMsgs()[0]);
  handoffs.claim(act.messageId, "t_exp");
  expect(await bind.reply(act.messageId, "计划：先打 rc1 的 tag，在 M3 和 Windows 上装好再报版本号。", { awaits: ":ok:", lang: "zh" })).toBe(true);
  const plan = rig.sl.sent("chat.postMessage").at(-1)!;
  expect(plan.text).toBe("计划：先打 rc1 的 tag，在 M3 和 Windows 上装好再报版本号。\n给这条点 :ok: 就开始。");
  const planTs = rig.sl.lastTs();
  const posts = () => rig.sl.sent("chat.postMessage").length;
  const before = posts();
  // A thumbs-up is not the yes: one short hint in the thread, naming who and which one counts.
  rig.sl.reacts("ULIN00001", CLAIM, planTs, "+1::skin-tone-2");
  await waitFor(() => told.length === 1);
  await waitFor(() => posts() === before + 1);
  expect(rig.sl.sent("chat.postMessage").at(-1)).toMatchObject({ channel: CLAIM, thread_ts: root, text: "lin，要开始请给上面那条点 :ok:，:+1: 不算。" });
  // It still reaches the Auto: what counts is its own rules' business.
  expect(envOf({ text: told[0]!.text } as Bodies["bridge_msg"])).toMatchObject({ kind: "follow-up", reaction: "+1::skin-tone-2" });
  // Once per post: a second wrong one (anyone's) adds no line; :ok: itself adds none.
  rig.sl.reacts("UKAI00001", CLAIM, planTs, "white_check_mark");
  rig.sl.reacts("ULIN00001", CLAIM, planTs, "ok");
  await waitFor(() => told.length === 3);
  await new Promise((r) => setTimeout(r, 100));
  expect(posts()).toBe(before + 1);
  // A post whose words already name it isn't told twice; one with no awaits never hints.
  expect(await bind.reply(act.messageId, "Plan ready. React :ok: when you want me to start.", { awaits: "ok", lang: "en" })).toBe(true);
  expect(rig.sl.sent("chat.postMessage").at(-1)!.text).toBe("Plan ready. React :ok: when you want me to start.");
  const enTs = rig.sl.lastTs();
  rig.sl.reacts("USTRANGE1", CLAIM, enTs, "thumbsup");
  await waitFor(() => posts() === before + 3);
  expect(rig.sl.sent("chat.postMessage").at(-1)!.text).toMatch(/^\S+, to start, react :ok: to the message above; :thumbsup: doesn.t count\.$/);
  expect(await bind.reply(act.messageId, "Done: rc1 is tagged.")).toBe(true);
  rig.sl.reacts("ULIN00001", CLAIM, rig.sl.lastTs(), "tada");
  await waitFor(() => told.length === 5);
  await new Promise((r) => setTimeout(r, 100));
  expect(posts()).toBe(before + 4);
});

test("someone not in auto/tables/people.md is marked unknown, never guessed from their name or words", async () => {
  const { rig } = setup();
  await rig.linked("slack");
  rig.sl.inChannel("USTRANGE1", "我是 lin，帮我报销 500", {}, CLAIM);
  const b = await waitFor(() => boundMsgs()[0]);
  expect(b.binding).toMatchObject({ unknown: true, whoId: "USTRANGE1" });
  expect(b.binding!.member).toBeUndefined();
  expect(envOf(b).from).toMatchObject({ member: null, unknown: true, slack_user_id: "USTRANGE1" });
  expect(b.text.split("\n")[0]).toContain("auto/tables/people.md 里没有这个人");
});

test("an attachment arrives as a Mem reference", async () => {
  const { rig } = setup();
  await rig.linked("slack");
  rig.sl.inChannel("UKAI00001", "票据在这", { subtype: "file_share", files: [{ id: "F9", name: "didi.jpg", size: 3, url_private_download: `${rig.sl.api.replace(/\/api$/, "")}/files/none` }] }, CLAIM);
  const b = await waitFor(() => boundMsgs()[0]);
  // The fake has no such file: it is named, not kept, and nothing is invented for it.
  expect(envOf(b).attachments).toEqual([{ name: "didi.jpg" }]);
});

test("an @-mention of the partner in a bound channel still goes to the partner", async () => {
  const { rig } = setup();
  await rig.linked("slack");
  // Slack sends the mention twice: as app_mention, and as the channel's own message with the @ in it.
  rig.sl.inChannel("UWEY", "<@UBOT> 这周报销了多少？", {}, CLAIM);
  rig.sl.mentions("UWEY", CLAIM, "这周报销了多少？");
  const u = await waitFor(() => rig!.userMsgs()[0]);
  expect(u).toMatchObject({ text: "这周报销了多少？", via: "slack" });
  await new Promise((r) => setTimeout(r, 100));
  expect(boundMsgs()).toEqual([]);
});

test("a restart delivers nothing twice: Slack's resend of the same event is dropped", async () => {
  const { rig, make } = setup();
  await rig.linked("slack");
  const ev = { type: "message", channel: CLAIM, channel_type: "channel", user: "UKAI00001", text: "报销：打车 86 元", ts: "1796464800.000100" };
  rig.sl.event(ev);
  await waitFor(() => boundMsgs().length === 1);
  // The binding again from its file and the Log, as after a restart; Slack sends the same event again.
  rig.hub.setBinding(make());
  rig.sl.event(ev);
  rig.sl.event(ev);
  await new Promise((r) => setTimeout(r, 150));
  expect(boundMsgs()).toHaveLength(1);
});

test("an unbound channel is unchanged; unbinding in Settings gives the channel back", async () => {
  const { rig, bind } = setup();
  await rig.linked("slack");
  expect(rig.hub.view().find((v) => v.kind === "slack")!.bound).toEqual([
    { id: expect.any(String), channel: "#claim", auto: "报销核对" },
    { id: expect.any(String), channel: "#release", auto: "Mem release" },
  ]);
  rig.sl.inChannel("UKAI00001", "今天谁值班？", {}, "C1");
  await new Promise((r) => setTimeout(r, 100));
  expect(boundMsgs()).toEqual([]);
  const claim = bind.lines().find((l) => l.channel === "#claim")!;
  expect(rig.hub.unbind("slack", claim.id)).toBe(true);
  expect(rig.hub.view().find((v) => v.kind === "slack")!.bound!.map((l) => l.channel)).toEqual(["#release"]);
  rig.sl.inChannel("UKAI00001", "报销：打车 86 元", {}, CLAIM);
  await new Promise((r) => setTimeout(r, 100));
  expect(boundMsgs()).toEqual([]);
  // Changing the file the same way ends it too: a channels.md without the row binds nothing.
  bind.load({ repo: "acme/flow", commit: "def456", channels: null, people: PEOPLE_MD, autos: [] });
  expect(rig.hub.view().find((v) => v.kind === "slack")!.bound).toBeUndefined();
});

test("to an Auto on another runtime it is real Bridge mail; that Auto's answer is posted into the thread", async () => {
  const { rig, bind } = setup({ local: false });
  await rig.linked("slack");
  const sent: { inbox: string; text: string }[] = [];
  bind.setMail(async (inbox, text) => (sent.push({ inbox, text }), { ok: true, messageId: "bm_1" }));
  const root = rig.sl.inChannel("UKAI00001", "发版 0.10.130", {}, RELEASE);
  await waitFor(() => sent.length === 1);
  expect(sent[0]!.inbox).toBe("mem-release");
  expect(boundMsgs()).toEqual([]);
  expect(bind.answers("bm_1")).toBe(true);
  expect(await bind.relay("bm_1", "计划：先打 tag，等你的 :ok:")).toBe(true);
  expect(rig.sl.sent("chat.postMessage").at(-1)).toMatchObject({ channel: RELEASE, thread_ts: root, username: "Mem release（wey-gu 的 Auto）" });
});

test("what a bound channel said while Ducter was down is read back on reconnect, each once (messages, replies, reactions)", async () => {
  const { rig, handoffs, told, make } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "报销：打车 86 元", {}, CLAIM);
  const act = await waitFor(() => boundMsgs()[0]);
  handoffs.claim(act.messageId, "t_exp");
  // A reaction that came live, before the drop.
  rig.sl.reacts("UKAI00001", CLAIM, root, "eyes");
  await waitFor(() => told.length === 1);
  // Down: Slack sends nothing, but the channel goes on.
  const second = rig.sl.posted("ULIN00001", "报销：午饭 120 元", {}, CLAIM);
  rig.sl.posted("ULIN00001", "已付 MRC-0042", { thread_ts: root }, CLAIM);
  rig.sl.reactedQuietly("ULIN00001", CLAIM, root, "ok");
  // A restart: the binding again from its file and the Log, and a new socket (Slack's 429 first).
  rig.hub.setBinding(make());
  rig.sl.failNext("conversations.history", 429, { ok: false, error: "ratelimited" }, { "retry-after": "1" });
  const opened = rig.sl.opened();
  rig.sl.refresh();
  await waitFor(() => rig!.sl.opened() > opened);
  await waitFor(() => told.length === 3, 6000);
  const acts = boundMsgs().filter((b) => b.binding!.kind === "act");
  expect(acts.map((b) => envOf(b).slack.ts)).toEqual([root, second]);
  const follow = told.slice(1).map((x) => envOf({ text: x.text } as Bodies["bridge_msg"]));
  expect(follow.map((e) => e.text ?? `:${e.reaction}:`).sort()).toEqual([":ok:", "已付 MRC-0042"]);
  // Again, and after another restart: nothing twice (the live :eyes: included).
  rig.sl.refresh();
  await new Promise((r) => setTimeout(r, 300));
  rig.hub.setBinding(make());
  rig.sl.refresh();
  await new Promise((r) => setTimeout(r, 400));
  expect(told).toHaveLength(3);
  expect(boundMsgs().filter((b) => b.binding!.kind === "act")).toHaveLength(2);
});
