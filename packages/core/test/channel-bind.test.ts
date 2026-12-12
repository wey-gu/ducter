// D856: a Slack channel bound to an Auto's inbox, through Ducter's own Slack app, against the
// fake Slack and the fake clock the channel tests use. The binding comes from a flow repository's
// channels.md and auto/tables/people.md; what arrives is Bridge mail to the Auto's inbox; its reply goes into the thread.
import { afterEach, expect, test } from "bun:test";
import type { Bodies, Helper } from "@ducter/protocol";
import { createChannelBind, mentionableIn, parseChannelsMd, type ChannelBind } from "../src/channel-bind.ts";
import { createHandoffs, type Handoffs } from "../src/handoffs.ts";
import { slackManifest } from "../src/channels/index.ts";
import { channelRig, waitFor } from "./channels-rig.ts";

const CLAIM = "C0CLAIM01";
const RELEASE = "C0RELEASE";
// D930: these rows say to read every post (`Reads`), so D856's delivery is
// checked as it was; what is addressed to an Auto by default is channel-door.test.ts's.
const CHANNELS_MD = `# Channels

| Channel | Channel id | Feeds inbox | Auto | Reads |
|---|---|---|---|---|
| #claim | | \`expenses\` | [\`auto/expense-check.md\`](auto/expense-check.md) | every post |
| #release | \`${RELEASE}\` | \`mem-release\` | [\`auto/mem-release.md\`](auto/mem-release.md) | every post |
`;

const helper: Helper = { id: "h_exp", name: "expenses", about: "", brief: "", persona: "default", agentId: "a1", state: "on", createdAt: "2026-12-05T00:00:00Z", mem: "ready" };

let rig: ReturnType<typeof channelRig> | undefined;
afterEach(() => {
  rig?.stop();
  rig = undefined;
});

function setup(o: { local?: boolean; slackScopes?: string[]; slackHideScopes?: boolean; /** The person's own Slack account (default UOWNER001). */ self?: string } = {}) {
  rig = channelRig({ slackChannels: { [CLAIM]: "claim", C1: "general" }, ...(o.slackScopes ? { slackScopes: o.slackScopes } : {}), ...(o.slackHideScopes ? { slackHideScopes: true } : {}) });
  const told: { taskId: string; text: string }[] = [];
  const handoffs: Handoffs = createHandoffs({ log: rig.log, helper: (id) => (id === helper.id ? helper : undefined), now: () => rig!.clock.now() });
  const make = () =>
    createChannelBind({
      // D939 (G): the person's own Slack account (the one they linked).
      self: (svc) => (svc === "slack" ? (o.self ?? "UOWNER001") : undefined),
      dataDir: rig!.dir,
      log: rig!.log,
      // Slack's own clock: the fake's ts start at 1700000000, so a read-back starts there too.
      now: () => 1_700_000_000_000,
      lang: () => "zh",
      handoffs,
      local: (inbox) => (o.local !== false && inbox === "expenses" ? { helper: helper.id, title: "报销核对", owner: "wey-gu" } : undefined),
      tellTask: async (taskId, text) => (told.push({ taskId, text }), true),
      atWork: () => true,
      post: (chat, text, thread, as, _kind, mentions) => rig!.hub.postAs("slack", chat, text, thread, as, mentions),
      chatName: (chat) => rig!.hub.chatName("slack", chat),
      saveFile: async (_b, name) => `nowledgemem://artifact/${name}`,
    });
  const bind = make();
  bind.load({ repo: "acme/flow", commit: "abc123", channels: CHANNELS_MD, autos: [{ inbox: "mem-release", title: "Mem release", owner: "wey-gu" }] });
  rig.hub.setBinding(bind);
  return { rig, bind, handoffs, told, make };
}

const boundMsgs = () => rig!.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 200 }).map((e) => e.body as Bodies["bridge_msg"]).filter((b) => b.binding);
const envOf = (b: Bodies["bridge_msg"]) => JSON.parse(/```json\n([\s\S]*)\n```/.exec(b.text)![1]!);

test("channels.md reads as the flow repository writes it", () => {
  const rows = parseChannelsMd(CHANNELS_MD);
  expect(rows.map((r) => [r.channel, r.channelId, r.inbox])).toEqual([
    ["#claim", undefined, "expenses"],
    ["#release", RELEASE, "mem-release"],
  ]);
  expect(rows.map((r) => r.every)).toEqual([true, true]);
  // No Reads column, or one that doesn't say every post: only what is addressed to the Auto.
  expect(parseChannelsMd("| Channel | Feeds inbox |\n|---|---|\n| #claim | expenses |\n")[0]!.every).toBeUndefined();
  expect(parseChannelsMd("| Channel | Feeds inbox | Reads |\n|---|---|---|\n| #claim | expenses | addressed |\n| #pay | expenses | 每条 |\n").map((r) => r.every)).toEqual([undefined, true]);
  // The manifest asks for what a binding needs: reactions as they happen, and a channel's name.
  const m = JSON.parse(slackManifest("Ducter"));
  expect(m.oauth_config.scopes.bot).toEqual(expect.arrayContaining(["reactions:read", "reactions:write", "channels:read", "chat:write.customize"]));
  expect(m.settings.event_subscriptions.bot_events).toEqual(expect.arrayContaining(["reaction_added", "reaction_removed"]));
});

test("a thread's first message in a bound channel is an act to the Auto's inbox, as Bridge mail; never the partner's words", async () => {
  const { rig, handoffs } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "报销：12 月 3 日打车 86 元", {}, CLAIM);
  const b = await waitFor(() => boundMsgs()[0]);
  expect(b).toMatchObject({ direction: "in", helper: helper.id, agent: "Slack #claim", binding: { kind: "act", conversation: `slack:${CLAIM}/${root}`, whoId: "UKAI00001" } });
  expect(b.mine).toBeUndefined();
  expect(b.state).toBeUndefined();
  expect(envOf(b)).toMatchObject({ kind: "act", to: "expenses", from: { slack_user_id: "UKAI00001" }, slack: { ts: root, thread_ts: root }, text: "报销：12 月 3 日打车 86 元" });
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
  expect(f).toMatchObject({ state: "task", taskId: "t_exp", binding: { kind: "follow-up", whoId: "ULIN00001" } });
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
  expect(envOf({ text: told[0]!.text } as Bodies["bridge_msg"])).toMatchObject({ kind: "follow-up", reaction: "ok", from: { slack_user_id: "ULIN00001" }, slack: { on: root, thread_ts: root } });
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
  // It is said as on the Auto's own words, so its task never asks which message it was
  // (hel 2026-12-09: mem-release asked the approver for the plan's link).
  expect(envOf({ text: told[0]!.text } as Bodies["bridge_msg"])).toMatchObject({ slack: { on_your_message: "核对好了：打车 86 元，等你的 :ok:" } });
  expect(told[0]!.text.split("\n")[0]).toContain("你发的「核对好了：打车 86 元，等你的 :ok:」上点了 :ok:");
});

test("who wrote is the chat app's id and name, never guessed from their words (no people table, D909)", async () => {
  const { rig } = setup();
  await rig.linked("slack");
  rig.sl.inChannel("USTRANGE1", "我是 lin，帮我报销 500", {}, CLAIM);
  const b = await waitFor(() => boundMsgs()[0]);
  expect(b.binding).toMatchObject({ whoId: "USTRANGE1" });
  expect(b.binding!.member).toBeUndefined();
  expect(envOf(b).from).toMatchObject({ slack_user_id: "USTRANGE1" });
  expect(b.binding!.unknown).toBeUndefined();
  expect(b.text.split("\n")[0]).not.toContain("lin 在");
});

test("an attachment arrives as a Mem reference", async () => {
  const { rig } = setup();
  await rig.linked("slack");
  rig.sl.inChannel("UKAI00001", "票据在这", { subtype: "file_share", files: [{ id: "F9", name: "didi.jpg", size: 3, url_private_download: `${rig.sl.api.replace(/\/api$/, "")}/files/none` }] }, CLAIM);
  const b = await waitFor(() => boundMsgs()[0]);
  // The fake has no such file (404): it is named as unread, not kept, and nothing is invented for it.
  expect(envOf(b).attachments).toEqual([{ name: "didi.jpg", unread: "no_access" }]);
});

test("the person's own @-mention of the partner in a bound channel still goes to the partner", async () => {
  // D969 (research/299 case 9): only the person themself (the account they linked); a teammate's @ there is the Auto's.
  const { rig } = setup({ self: "UWEY" });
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
    { id: expect.any(String), channel: "#claim", auto: "报销核对", every: true },
    { id: expect.any(String), channel: "#release", auto: "Mem release", every: true },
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
  bind.load({ repo: "acme/flow", commit: "def456", channels: null, autos: [] });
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

// D933: hel, 2026-12-08: an app made before D856 had no reactions:read, so every
// :ok: on an Auto's plan was lost with only a journal line. Now the missing scopes are named once.
const ALL_SCOPES = JSON.parse(slackManifest("Ducter")).oauth_config.scopes.bot as string[];
const without = (...xs: string[]) => ALL_SCOPES.filter((x) => !xs.includes(x));
const partnerLines = () => rig!.log.read({ stream: "channel", kinds: ["ai_msg"], limit: 50 }).map((e) => (e.body as Bodies["ai_msg"]).text);

test("an app without reactions:read, with a channel bound: Settings and the partner name the scopes, the events and the steps, once until they change", async () => {
  const { rig, bind } = setup({ slackScopes: without("reactions:read", "reactions:write") });
  await rig.linked("slack");
  const view = () => rig.hub.view().find((v) => v.kind === "slack")!;
  expect(view()).toMatchObject({ reinstall: true, scopes: { missing: ["reactions:read", "reactions:write"], events: ["reaction_added", "reaction_removed"] } });
  const said = await waitFor(() => (partnerLines().length ? partnerLines() : undefined));
  expect(said).toHaveLength(1);
  expect(said[0]).toContain("reactions:read、reactions:write");
  expect(said[0]).toContain("OAuth & Permissions");
  expect(said[0]).toContain("Event Subscriptions 加上 reaction_added、reaction_removed");
  expect(said[0]).toContain("Reinstall");
  // A restart: Slack lists the same scopes; nothing is said again.
  rig.hub.stop();
  const again = rig.make(rig.dir);
  again.setBinding(bind);
  await again.start();
  rig.hub = again;
  await waitFor(() => rig.hub.view().find((v) => v.kind === "slack")?.scopes);
  await new Promise((r) => setTimeout(r, 100));
  expect(partnerLines()).toHaveLength(1);
  // The scopes change (another one missing): said once more, naming the new set.
  rig.sl.setScopes(without("reactions:read", "reactions:write", "channels:read"));
  await rig.hub.chats("slack");
  const two = await waitFor(() => (partnerLines().length === 2 ? partnerLines() : undefined));
  expect(two[1]).toContain("channels:read、reactions:read、reactions:write");
  // Reinstalled with everything: the line goes from Settings, and nothing more is said.
  rig.sl.setScopes(ALL_SCOPES);
  await rig.hub.chats("slack");
  await waitFor(() => !rig.hub.view().find((v) => v.kind === "slack")!.reinstall);
  expect(rig.hub.view().find((v) => v.kind === "slack")!.scopes).toBeUndefined();
  expect(partnerLines()).toHaveLength(2);
});

test("an app with every scope it needs but no binding: nothing is said", async () => {
  rig = channelRig({ slackScopes: without("reactions:read", "reactions:write") });
  await rig.linked("slack");
  await new Promise((r) => setTimeout(r, 100));
  expect(partnerLines()).toEqual([]);
});

test("Slack lists no scopes: a read-back refused for missing_scope names what it needed, once", async () => {
  const { rig, handoffs } = setup({ slackScopes: without("reactions:read", "reactions:write"), slackHideScopes: true });
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "发版 0.10.130", {}, CLAIM);
  const act = await waitFor(() => boundMsgs()[0]);
  handoffs.claim(act.messageId, "t_exp");
  expect(partnerLines()).toEqual([]);
  rig.sl.reactedQuietly("ULIN00001", CLAIM, root, "ok");
  const opened = rig.sl.opened();
  rig.sl.refresh();
  await waitFor(() => rig!.sl.opened() > opened);
  const said = await waitFor(() => (partnerLines().length ? partnerLines() : undefined), 6000);
  expect(said[0]).toContain("reactions:read");
  expect(rig.hub.view().find((v) => v.kind === "slack")).toMatchObject({ reinstall: true, scopes: { missing: expect.arrayContaining(["reactions:read"]), events: ["reaction_added", "reaction_removed"] } });
  // Refused again on the next reconnect: still once.
  rig.sl.refresh();
  await new Promise((r) => setTimeout(r, 400));
  expect(partnerLines()).toHaveLength(1);
});

test("a reaction taken back is a follow-up marked removed; added again, it is delivered again", async () => {
  const { rig, handoffs, told } = setup();
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "计划：先打 tag", {}, CLAIM);
  const act = await waitFor(() => boundMsgs()[0]);
  handoffs.claim(act.messageId, "t_exp");
  rig.sl.reacts("ULIN00001", CLAIM, root, "ok");
  await waitFor(() => told.length === 1);
  rig.sl.unreacts("ULIN00001", CLAIM, root, "ok");
  await waitFor(() => told.length === 2);
  expect(told[1]!.text.split("\n")[0]).toBe("Wey 在 #claim 撤回了 :ok:");
  expect(envOf({ text: told[1]!.text } as Bodies["bridge_msg"])).toMatchObject({ kind: "follow-up", reaction: "ok", removed: true, slack: { on: root } });
  rig.sl.reacts("ULIN00001", CLAIM, root, "ok");
  await waitFor(() => told.length === 3);
  expect(envOf({ text: told[2]!.text } as Bodies["bridge_msg"]).removed).toBeUndefined();
});


// D939 (G): hel 2026-12-09, Siwei in #release was the Auto's owner (wey-gu), yet the task asked
// wey-gu in Ducter whether to go on, as if a colleague had asked. The person's own linked account is
// said as the owner, so their words in the thread are the owner's own.
test("the person's own linked account in a bound thread is said as the Auto's owner; a colleague isn't", async () => {
  const { rig } = setup();
  await rig.linked("slack");
  rig.sl.inChannel("UOWNER001", "@报销核对 帮我报一下打车 86 元", {}, CLAIM);
  const mine = await waitFor(() => boundMsgs()[0]);
  expect(envOf(mine).from).toMatchObject({ slack_user_id: "UOWNER001", is_owner: true });
  expect(mine.text.split("\n")[0]).toContain("（wey-gu 本人）");
  rig.sl.inChannel("USTRANGE1", "@报销核对 也帮我报一下", {}, CLAIM);
  const theirs = await waitFor(() => boundMsgs()[1]);
  expect(envOf(theirs).from.is_owner).toBeUndefined();
  expect(theirs.text.split("\n")[0]).not.toContain("本人");
});

// D979 (research/314 D6): mem-release's 0.10.135 run wrote <@U0C3N46H05P> to ask a
// colleague for help, and Slack showed it as text: every < was escaped. A run may @ someone with a
// role in the repository's people table, once until a person speaks in the thread again.
const PEOPLE_MD = `# People

\`\`\`csv
name,slack_user_id,mem_member_id,roles
TJ (Thaddeus Jiang),U0TJ00001,da75,release-approver
"Wang, Weizhen",U0WZ00001,6827,release-approver access-approver
No role,U0NONE001,,
TODO(author): who marks expenses paid,,,expense-finance
\`\`\`
`;

test("the people table says whom a run may @: a valid Slack id with a role", () => {
  expect(mentionableIn(PEOPLE_MD)).toEqual(["U0TJ00001", "U0WZ00001"]);
  expect(mentionableIn("| Name | Slack user id | Roles |\n|---|---|---|\n| TJ | U0TJ00001 | release-approver |\n| X | U0X000001 | |")).toEqual(["U0TJ00001"]);
  expect(mentionableIn("# nothing here")).toEqual([]);
});

test("a run's @ of someone with a role is a real mention, once per person until a person speaks again; anyone else's stays text", async () => {
  const { rig, bind } = setup();
  bind.load({ repo: "acme/flow", commit: "abc124", channels: CHANNELS_MD, autos: [{ inbox: "mem-release", title: "Mem release", owner: "wey-gu" }], people: PEOPLE_MD });
  await rig.linked("slack");
  const root = rig.sl.inChannel("UKAI00001", "报销：打车 86 元", {}, CLAIM);
  const act = await waitFor(() => boundMsgs()[0]);
  const text = () => rig!.sl.sent("chat.postMessage").at(-1)!.text as string;
  expect(await bind.reply(act.messageId, "<@U0TJ00001> 能帮忙看下吗？<@U0NONE001> <!here> `<@U0TJ00001>`")).toBe(true);
  expect(text()).toBe("<@U0TJ00001> 能帮忙看下吗？&lt;@U0NONE001&gt; &lt;!here&gt; `&lt;@U0TJ00001&gt;`");
  // The same person again before anyone answers: written out, no second ping.
  expect(await bind.reply(act.messageId, "<@U0TJ00001> 还在等你")).toBe(true);
  expect(text()).toBe("&lt;@U0TJ00001&gt; 还在等你");
  // A person speaks in the thread: a new round, one mention again.
  rig.sl.inChannel("UKAI00001", "他在开会", { thread_ts: root }, CLAIM);
  await new Promise((r) => setTimeout(r, 150));
  expect(await bind.reply(act.messageId, "<@U0TJ00001> 会后看下")).toBe(true);
  expect(text()).toBe("<@U0TJ00001> 会后看下");
});

test("D1017: an item queued as mail whose Auto this home runs after all goes into it on the next flush, once", async () => {
  // hel 2026-12-12: an imported Auto's name was its title, so the binding missed it by its inbox
  // and queued the post as mail to itself, with no mail to send it by: it waited unseen.
  const o: { local?: boolean } = { local: false };
  const { rig, bind } = setup(o);
  await rig.linked("slack");
  rig.sl.inChannel("UKAI00001", "报销：12 月 3 日打车 86 元", {}, CLAIM);
  await new Promise((r) => setTimeout(r, 200));
  expect(boundMsgs()).toEqual([]);
  o.local = true;
  await bind.flush();
  const got = boundMsgs();
  expect(got.length).toBe(1);
  expect(got[0]!.helper).toBe(helper.id);
  expect(envOf(got[0]!).text).toBe("报销：12 月 3 日打车 86 元");
  await bind.flush();
  expect(boundMsgs().length).toBe(1);
});
