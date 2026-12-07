// D884: a Feishu / Lark group bound to an Auto's inbox (D856's binding, the second chat
// app), through the person's own Custom App (D622) over the long connection, against the fake open
// platform. The same file binds it (channels.md, people.md); what arrives is Bridge mail to the
// Auto's inbox; its reply goes into the message's thread (reply_in_thread). No real tenant is used.
import { afterEach, expect, test } from "bun:test";
import type { Bodies, Helper } from "@ducter/protocol";
import { createChannelBind, parseChannelsMd, parseInboxFrom, parsePeopleMd } from "../src/channel-bind.ts";
import { createHandoffs, type Handoffs } from "../src/handoffs.ts";
import { FEISHU_GROUP_SCOPES } from "../src/channels/feishu.ts";
import { channelRig, waitFor } from "./channels-rig.ts";

const CLAIM = "oc_claim0001";
const RELEASE = "oc_release01";
const CHANNELS_MD = `# Channels

| Channel | Channel id | Feeds inbox | Auto |
|---|---|---|---|
| 报销群 | \`${CLAIM}\` | \`expenses\` | [\`auto/expense-check.md\`](auto/expense-check.md) |
| #release | C0RELEASE | \`mem-release\` | [\`auto/mem-release.md\`](auto/mem-release.md) |
`;
const PEOPLE_MD = `\`\`\`csv
slack_user_id,feishu_user_id,name,mem_member
UKAI00001,kai01,kai,kai-member
,lin01,lin,lin-member
\`\`\`
`;

const helper: Helper = { id: "h_exp", name: "expenses", about: "", brief: "", persona: "default", agentId: "a1", state: "on", createdAt: "2026-12-05T00:00:00Z", mem: "ready" };

let rig: ReturnType<typeof channelRig> | undefined;
afterEach(() => {
  rig?.stop();
  rig = undefined;
});

function setup(o: { channels?: string } = {}) {
  rig = channelRig({ feishuChats: { [CLAIM]: "报销群", oc_chat: "闲聊" }, feishuFiles: { img_v3_receipt: new Uint8Array([1, 2, 3]), file_v3_pdf: new Uint8Array([4, 5]) } });
  const told: { taskId: string; text: string }[] = [];
  const saved: string[] = [];
  const handoffs: Handoffs = createHandoffs({ log: rig.log, helper: (id) => (id === helper.id ? helper : undefined), now: () => rig!.clock.now() });
  const make = () =>
    createChannelBind({
      dataDir: rig!.dir,
      log: rig!.log,
      // The fake's create_time starts after 1700000000 s, so a read-back from "now" finds them.
      now: () => 1_700_000_000_000,
      lang: () => "zh",
      handoffs,
      local: (inbox) => (inbox === "expenses" ? { helper: helper.id, title: "报销核对", owner: "wey-gu" } : undefined),
      tellTask: async (taskId, text) => (told.push({ taskId, text }), true),
      atWork: () => true,
      post: (chat, text, thread, as, kind) => rig!.hub.postAs(kind ?? "slack", chat, text, thread, as),
      chatName: (chat, kind) => rig!.hub.chatName(kind ?? "slack", chat),
      saveFile: async (bytes, name) => (saved.push(`${name}:${bytes.length}`), `nowledgemem://artifact/${name}`),
    });
  const bind = make();
  bind.load({ repo: "acme/flow", commit: "abc123", channels: o.channels ?? CHANNELS_MD, people: PEOPLE_MD, autos: [{ inbox: "mem-release", title: "Mem release", owner: "wey-gu" }] });
  rig.hub.setBinding(bind);
  return { rig, bind, handoffs, told, saved, make };
}

const boundMsgs = () => rig!.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 200 }).map((e) => e.body as Bodies["bridge_msg"]).filter((b) => b.binding);
const envOf = (b: { text: string }) => JSON.parse(/```json\n([\s\S]*)\n```/.exec(b.text)![1]!);
const textOf = (body: { content?: string }) => (body.content ? (JSON.parse(body.content) as { text?: string }).text : undefined);

test("channels.md binds a Feishu group by its chat_id (or names it with the app), people.md finds people by their Feishu ids", () => {
  const rows = parseChannelsMd(CHANNELS_MD);
  expect(rows.map((r) => [r.service ?? "slack", r.channel, r.channelId, r.inbox])).toEqual([
    ["feishu", "报销群", CLAIM, "expenses"],
    ["slack", "#release", "C0RELEASE", "mem-release"],
  ]);
  // A row with only a group's name says which chat app in its own column.
  const named = parseChannelsMd("| Chat app | Channel | Feeds inbox |\n|---|---|---|\n| 飞书 | 报销群 | expenses |\n| Slack | #claim | expenses |\n");
  expect(named.map((r) => [r.service ?? "slack", r.channel, r.channelId])).toEqual([
    ["feishu", "报销群", undefined],
    ["slack", "#claim", undefined],
  ]);
  // D864's binding.md says the same thing itself.
  expect(parseInboxFrom(`feishu 报销群 (${CLAIM})`, "expenses")).toMatchObject({ service: "feishu", channel: "报销群", channelId: CLAIM });
  expect(parseInboxFrom(`lark ${CLAIM}`, "expenses")).toMatchObject({ service: "feishu", channelId: CLAIM });
  expect(parseInboxFrom("slack #claim", "expenses")).toMatchObject({ channel: "#claim" });
  expect(parsePeopleMd(PEOPLE_MD)).toEqual([
    { slackId: "UKAI00001", feishu: ["kai01"], name: "kai", member: "mem:member/kai-member" },
    { feishu: ["lin01"], name: "lin", member: "mem:member/lin-member" },
  ]);
  // What the person adds in the console for a group: every message there, and its pictures and files.
  expect([...FEISHU_GROUP_SCOPES]).toEqual(["im:message.group_msg", "im:message:readonly", "im:chat:readonly", "contact:user.employee_id:readonly"]);
});

test("a group's first message is an act to the Auto's inbox; who said it is found by their Feishu user_id; never the partner's words", async () => {
  const { rig, handoffs } = setup();
  await rig.linked("feishu");
  const root = rig.fs.groupSays("ou_kai_app", "报销：12 月 3 日打车 86 元", { chat: CLAIM, userId: "kai01", unionId: "on_kai" });
  const b = await waitFor(() => boundMsgs()[0]);
  expect(b).toMatchObject({ direction: "in", helper: helper.id, agent: "Feishu 报销群", binding: { kind: "act", conversation: `feishu:${CLAIM}/${root}`, via: { kind: "feishu", channel: "报销群", thread: root }, who: "kai", whoId: "ou_kai_app", member: "mem:member/kai-member" } });
  expect(envOf(b)).toMatchObject({ kind: "act", to: "expenses", from: { member: "mem:member/kai-member", name: "kai", feishu_open_id: "ou_kai_app", feishu_user_id: "kai01" }, feishu: { chat_id: CLAIM, message_id: root, root_id: root }, text: "报销：12 月 3 日打车 86 元" });
  expect(b.text.split("\n")[0]).toBe("kai 在「报销群」：报销：12 月 3 日打车 86 元");
  expect(handoffs.byMessage(b.messageId)).toMatchObject({ state: "given", to: { helper: helper.id }, from: { binding: `feishu:${CLAIM}/${root}` } });
  expect(rig.userMsgs()).toEqual([]);
  // The long connection was acked for it, as for every event.
  // (the ack goes out once the binding took it, so it may land just after the Log line)
  await waitFor(() => rig.fs.acks.length > 1);
});

test("a reply in the message's thread is a follow-up on the same conversation, into the task that took it", async () => {
  const { rig, bind, handoffs, told } = setup();
  await rig.linked("feishu");
  const root = rig.fs.groupSays("ou_kai_app", "报销：打车 86 元", { chat: CLAIM, userId: "kai01" });
  const act = await waitFor(() => boundMsgs()[0]);
  rig.fs.groupSays("ou_kai_app", "补一张票", { chat: CLAIM, root, userId: "kai01" });
  await new Promise((r) => setTimeout(r, 100));
  expect(told).toEqual([]);
  handoffs.claim(act.messageId, "t_exp");
  await bind.flush();
  expect(envOf(told[0]!)).toMatchObject({ kind: "follow-up", conversation: `feishu:${CLAIM}/${root}`, text: "补一张票" });
  rig.fs.groupSays("ou_lin_app", "已付 MRC-0042", { chat: CLAIM, root, userId: "lin01" });
  await waitFor(() => told.length === 2);
  expect(envOf(told[1]!)).toMatchObject({ kind: "follow-up", from: { name: "lin", feishu_user_id: "lin01" }, text: "已付 MRC-0042" });
  expect(handoffs.ofHelper(helper.id)).toHaveLength(1);
});

test("the Auto's reply goes into the message's thread, its name first (Feishu shows the app's own name and face)", async () => {
  const { rig, bind } = setup();
  await rig.linked("feishu");
  const root = rig.fs.groupSays("ou_kai_app", "报销：打车 86 元", { chat: CLAIM, userId: "kai01" });
  const act = await waitFor(() => boundMsgs()[0]);
  expect(await bind.reply(act.messageId, "核对好了：打车 86 元，等财务确认")).toBe(true);
  const r = rig.fs.replies().at(-1)!;
  expect(r.path).toBe(`/open-apis/im/v1/messages/${root}/reply`);
  expect(r).toMatchObject({ msg_type: "text", reply_in_thread: true });
  expect(textOf(r)).toBe("报销核对（wey-gu 的 Auto）：核对好了：打车 86 元，等财务确认");
});

test("pictures and files in a bound group arrive as Mem references; someone not in people.md is unknown", async () => {
  const { rig, saved } = setup();
  await rig.linked("feishu");
  rig.fs.groupSays("ou_new_app", "", { chat: CLAIM, message_type: "image", content: JSON.stringify({ image_key: "img_v3_receipt" }) });
  const b = await waitFor(() => boundMsgs()[0]);
  expect(envOf(b).attachments).toEqual([{ ref: "nowledgemem://artifact/image.png", name: "image.png" }]);
  expect(b.binding).toMatchObject({ unknown: true, whoId: "ou_new_app" });
  expect(envOf(b).from).toMatchObject({ member: null, unknown: true, feishu_open_id: "ou_new_app" });
  rig.fs.groupSays("ou_kai_app", "", { chat: CLAIM, userId: "kai01", message_type: "file", content: JSON.stringify({ file_key: "file_v3_pdf", file_name: "发票.pdf" }) });
  const f = await waitFor(() => boundMsgs()[1]);
  expect(envOf(f).attachments).toEqual([{ ref: "nowledgemem://artifact/发票.pdf", name: "发票.pdf" }]);
  expect(saved).toEqual(["image.png:3", "发票.pdf:2"]);
  // Rich text with a picture inside: its words and the picture.
  rig.fs.groupSays("ou_kai_app", "", { chat: CLAIM, userId: "kai01", message_type: "post", content: JSON.stringify({ title: "午饭", content: [[{ tag: "text", text: "120 元" }], [{ tag: "img", image_key: "img_v3_receipt" }]] }) });
  const p = await waitFor(() => boundMsgs()[2]);
  expect(envOf(p)).toMatchObject({ text: "午饭\n120 元\n[picture]", attachments: [{ ref: "nowledgemem://artifact/image.png", name: "image.png" }] });
  // The resources call names the message and the key, and asks for the right type.
  expect(rig.fs.calls.filter((c) => c.path.includes("/resources/")).map((c) => c.path)).toHaveLength(3);
});

test("an @ of the bot in a group is the partner's (the linked person's words; a teammate's for the partner to judge); its answer goes in a thread", async () => {
  const { rig } = setup();
  await rig.linked("feishu");
  const at = rig.fs.groupSays("ou_wey", "@_user_1 这周报销了多少？", { chat: CLAIM, mentions: [rig.fs.atBot()] });
  const u = await waitFor(() => rig!.userMsgs()[0]);
  expect(u).toMatchObject({ text: "这周报销了多少？", via: "feishu", clientId: `feishu:${CLAIM}:${at}` });
  expect(boundMsgs()).toEqual([]);
  rig.say("这周 3 笔，共 326 元。", u.seq);
  const r = await waitFor(() => rig!.fs.replies().find((x) => textOf(x)?.startsWith("这周 3 笔")));
  expect(r).toMatchObject({ path: `/open-apis/im/v1/messages/${at}/reply`, reply_in_thread: true });
  // A teammate's @ in an unbound group: outside data for the partner, never the person's words.
  rig.fs.groupSays("ou_kai_app", "@_user_1 帮我把这张票交给报销核对", { chat: "oc_chat", mentions: [rig.fs.atBot()] });
  const other = await waitFor(() => rig!.log.read({ stream: "channel", kinds: ["chat_other"], limit: 10 })[0]);
  expect(other.body).toMatchObject({ kind: "feishu", chat: "oc_chat", whoId: "ou_kai_app", text: "帮我把这张票交给报销核对" });
  expect(rig.userMsgs()).toHaveLength(1);
});

test("an unbound group's own talk reaches nobody; Settings shows the bound group in one line and Unbind gives it back", async () => {
  const { rig, bind } = setup();
  await rig.linked("feishu");
  rig.fs.groupSays("ou_kai_app", "今天谁值班？", { chat: "oc_chat" });
  await new Promise((r) => setTimeout(r, 100));
  expect(boundMsgs()).toEqual([]);
  expect(rig.userMsgs()).toEqual([]);
  const view = () => rig!.hub.view().find((v) => v.kind === "feishu")!;
  expect(view().bound).toEqual([{ id: expect.any(String), channel: "报销群", auto: "报销核对" }]);
  // The Slack row is Slack's, not shown on Feishu's card.
  expect(bind.lines().map((l) => l.channel)).toEqual(["报销群", "#release"]);
  expect(rig.hub.unbind("feishu", view().bound![0]!.id)).toBe(true);
  expect(view().bound).toBeUndefined();
  rig.fs.groupSays("ou_kai_app", "报销：打车 86 元", { chat: CLAIM });
  await new Promise((r) => setTimeout(r, 100));
  expect(boundMsgs()).toEqual([]);
});

test("a row that names the group only is found by the group's name", async () => {
  const { rig } = setup({ channels: "| Chat app | Channel | Feeds inbox |\n|---|---|---|\n| Feishu | 报销群 | expenses |\n" });
  await rig.linked("feishu");
  const root = rig.fs.groupSays("ou_kai_app", "报销：打车 86 元", { chat: CLAIM, userId: "kai01" });
  const b = await waitFor(() => boundMsgs()[0]);
  expect(b.binding).toMatchObject({ conversation: `feishu:${CLAIM}/${root}`, via: { kind: "feishu", channel: "报销群" } });
});

test("what a bound group said while Ducter was down is read back on reconnect, each once", async () => {
  const { rig, bind, handoffs, told, make } = setup();
  await rig.linked("feishu");
  const root = rig.fs.groupSays("ou_kai_app", "报销：打车 86 元", { chat: CLAIM, userId: "kai01" });
  const act = await waitFor(() => boundMsgs()[0]);
  handoffs.claim(act.messageId, "t_exp");
  // The Auto answered in the message's thread, so what follows there is listed under the thread.
  expect(await bind.reply(act.messageId, "收到，在核对")).toBe(true);
  // Down: the group goes on, nothing arrives.
  const second = rig.fs.groupSays("ou_lin_app", "报销：午饭 120 元", { chat: CLAIM, userId: "lin01", quiet: true });
  rig.fs.groupSays("ou_kai_app", "补一张票", { chat: CLAIM, root, userId: "kai01", quiet: true });
  rig.hub.setBinding(make());
  const opened = rig.fs.opened();
  rig.fs.refresh();
  await waitFor(() => rig!.fs.opened() > opened);
  await waitFor(() => boundMsgs().filter((b) => b.binding!.kind === "act").length === 2 && told.length === 1, 6000);
  const acts = boundMsgs().filter((b) => b.binding!.kind === "act");
  expect(acts.map((b) => envOf(b).feishu.message_id)).toEqual([root, second]);
  // The history names a sender by open_id only; kai's was learnt from a live message that carried
  // their user_id. lin was never seen live, so their read-back message is from someone unknown.
  expect(envOf(told[0]!)).toMatchObject({ kind: "follow-up", text: "补一张票", from: { name: "kai", feishu_open_id: "ou_kai_app" } });
  expect(acts[1]!.binding).toMatchObject({ unknown: true, whoId: "ou_lin_app" });
  // Again, and after another restart: nothing twice.
  rig.fs.refresh();
  await new Promise((r) => setTimeout(r, 300));
  rig.hub.setBinding(make());
  rig.fs.refresh();
  await new Promise((r) => setTimeout(r, 400));
  expect(told).toHaveLength(1);
  expect(boundMsgs().filter((b) => b.binding!.kind === "act")).toHaveLength(2);
});
