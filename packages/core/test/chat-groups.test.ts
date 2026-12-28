// D893: the Auto page's 「让群里的人直接交给它…」 and the partner's 把 #报销 交给报销核对, over
// the one binding (channel-bind.ts) and Ducter's own Slack app, against the fake Slack.
import { afterEach, expect, test } from "bun:test";
import type { Bodies, Helper } from "@ducter/protocol";
import { createChannelBind } from "../src/channel-bind.ts";
import { createChatGroups } from "../src/chat-groups.ts";
import { registerKeepTools, type Keeps } from "../src/keeps.ts";
import { channelRig, waitFor } from "./channels-rig.ts";

const CLAIM = "C0CLAIM01";
const RANDOM = "C0RANDOM1";
const helper: Helper = { id: "h_exp", name: "expense-check", about: "", brief: "", persona: "default", agentId: "a1", state: "on", createdAt: "2026-12-07T00:00:00Z", mem: "ready" };
const ALL = ["app_mentions:read", "channels:history", "channels:read", "chat:write", "chat:write.customize", "groups:history", "groups:read", "im:history", "im:read", "im:write", "reactions:read", "users:read", "files:read", "files:write"];

let rig: ReturnType<typeof channelRig> | undefined;
afterEach(() => {
  rig?.stop();
  rig = undefined;
});

function setup(scopes = ALL) {
  rig = channelRig({ slackChannels: { [CLAIM]: "报销", [RANDOM]: "random" }, slackList: [{ id: CLAIM, name: "报销", member: true }, { id: RANDOM, name: "random" }], slackScopes: scopes });
  const bind = createChannelBind({
    dataDir: rig.dir,
    log: rig.log,
    now: () => 1_700_000_000_000,
    lang: () => "en",
    local: (inbox) => (inbox === helper.name ? { helper: helper.id, title: "Expense check" } : undefined),
    tellTask: async () => true,
    atWork: () => true,
    post: (chat, text, thread, as) => rig!.hub.postAs("slack", chat, text, thread, as),
    chatName: (chat) => rig!.hub.chatName("slack", chat),
    notice: (chat, text) => rig!.hub.post("slack", chat, text),
  });
  rig.hub.setBinding(bind);
  const groups = createChatGroups({ log: rig.log, channels: rig.hub, bind, autoOf: (k) => (k === "kp_exp" ? { helperId: helper.id, inbox: helper.name, title: "Expense check" } : undefined) });
  return { rig, bind, groups };
}

test("the page's row: nothing connected, the picker, a channel the app isn't in, connected, then removed", async () => {
  const { rig, groups } = setup();
  await rig.linked("slack");
  expect(groups.of("kp_exp")).toEqual({ list: [], slack: "ready" });
  expect(groups.of("kp_other")).toBeUndefined();
  const l = await groups.list();
  expect(l.ok && l.list.map((c) => [c.name, c.member])).toEqual([
    ["random", false],
    ["报销", true],
  ]);
  // The app isn't in #random: nothing connects, and the words for /invite come back.
  expect(await groups.connect("kp_exp", { chat: RANDOM })).toEqual({ ok: false, error: "invite", app: "ducter", channel: "random", url: `https://slack.com/app_redirect?channel=${RANDOM}&team=T0ACME` });
  const c = await groups.connect("kp_exp", { chat: CLAIM });
  expect(c).toEqual({ ok: true, channel: "#报销", auto: "Expense check", fresh: true });
  // The owner is the person linked in Slack (the fake's "Wey"), named in the one notice.
  await waitFor(() => rig.sl.sent("chat.postMessage").some((b) => b.channel === CLAIM));
  expect(rig.sl.sent("chat.postMessage").find((b) => b.channel === CLAIM)).toMatchObject({ text: "@-mention me or @Expense check in this channel and it goes to Expense check (Wey's Auto)." });
  const after = await groups.list();
  expect(after.ok && after.list.find((x) => x.id === CLAIM)?.bound).toBe("Expense check");
  // What it handed in shows on the row, as its own count.
  rig.sl.inChannel("UMIA00001", "<@UBOT> Taxi 86", {}, CLAIM);
  await waitFor(() => rig.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 50 }).some((e) => (e.body as Bodies["bridge_msg"]).binding));
  const row = groups.of("kp_exp")!;
  expect(row.list).toEqual([{ id: expect.any(String), name: "#报销", app: "slack", from: "app", handed: 1 }]);
  expect(groups.remove("kp_other", row.list[0]!.id)).toBe(false);
  expect(groups.remove("kp_exp", row.list[0]!.id)).toBe(true);
  expect(groups.of("kp_exp")!.list).toEqual([]);
});

test("an app missing a scope a binding needs: the row says it needs an update, and nothing connects", async () => {
  const { rig, groups } = setup(ALL.filter((s) => s !== "groups:history"));
  await rig.linked("slack");
  await groups.list();
  expect(groups.of("kp_exp")!.slack).toBe("update");
  expect(await groups.connect("kp_exp", { chat: CLAIM })).toEqual({ ok: false, error: "update", app: "ducter" });
});

test("Slack not connected: the row says so", () => {
  const { groups } = setup();
  expect(groups.of("kp_exp")!.slack).toBe("off");
});

test("by talking: keep_change channel connects on the user's own words only, by the channel's name", async () => {
  const { rig, groups } = setup();
  await rig.linked("slack");
  const tools = new Map<string, (a: unknown, ctx: unknown) => Promise<unknown>>();
  const mcp = { register: (_r: string, name: string, _d: string, _s: unknown, h: (a: unknown, ctx: unknown) => Promise<unknown>) => void tools.set(name, h), registerWhen: () => {} };
  const keep = { keepId: "kp_exp", persona: "default", title: "Expense check", from: { kind: "helper", helperId: helper.id } };
  const keeps = { get: (id: string) => (id === "kp_exp" ? keep : undefined), all: () => [keep] } as unknown as Keeps;
  registerKeepTools(mcp as never, keeps, () => "default", (n) => n, { connectChannel: (k, ch) => groups.connect(k, { name: ch }), disconnectChannel: (k, ch) => groups.removeNamed(k, ch) });
  const change = tools.get("keep_change")!;
  // A turn the user didn't open (a forwarded message, a teammate's words): refused, nothing bound.
  expect(await change({ id: "kp_exp", channel: "#报销" }, { role: "partner" })).toMatchObject({ ok: false, connected: false });
  expect(groups.of("kp_exp")!.list).toEqual([]);
  expect(await change({ id: "kp_exp", channel: "#random" }, { role: "partner", personSaid: true })).toMatchObject({ ok: false, tell: expect.stringContaining("/invite @ducter in #random") });
  expect(await change({ id: "kp_exp", channel: "#报销" }, { role: "partner", personSaid: true })).toMatchObject({ ok: true, connected: "#报销", auto: "Expense check" });
  expect(groups.of("kp_exp")!.list.map((g) => g.name)).toEqual(["#报销"]);
  // D1221: and off again the same way, on their own words only.
  expect(await change({ id: "kp_exp", channel: "报销", off: true }, { role: "partner" })).toMatchObject({ ok: false });
  expect(groups.of("kp_exp")!.list).toHaveLength(1);
  expect(await change({ id: "kp_exp", channel: "报销", off: true }, { role: "partner", personSaid: true })).toMatchObject({ ok: true, connected: false });
  expect(groups.of("kp_exp")!.list).toEqual([]);
  expect(await change({ id: "kp_exp", channel: "报销", off: true }, { role: "partner", personSaid: true })).toMatchObject({ ok: false });
});
