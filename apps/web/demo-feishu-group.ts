// A demo core for D884: Feishu / Lark in Settings › 聊天软件 / Chat apps, with the one
// extra permission line for groups (in the steps) and a Feishu group bound to an Auto's inbox (D856's
// line, on Feishu's card). Real core and real web client; Feishu is a stub adapter (nothing leaves
// the machine, no tenant, app or account).
//   DUCTER_PORT=7983 DUCTER_DATA_DIR=$(mktemp -d) DEMO_FEISHU=off bun apps/web/demo-feishu-group.ts
// then open http://127.0.0.1:7983/app#settings=chats.
// DEMO_FEISHU: off (the steps, after 设置 / Set up on Feishu's card), bound (linked, with 报销群 fed
// to 报销核对 and a Slack channel the same file binds, shown on Slack's card only).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Channel } from "../../packages/core/src/channels/port.ts";
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const dataDir = process.env.DUCTER_DATA_DIR;
if (!dataDir) throw new Error("set DUCTER_DATA_DIR to a scratch folder");
const state = process.env.DEMO_FEISHU ?? "off";
const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const at = new Date(Date.now() - 3 * 86400_000).toISOString();
const fsBot = { id: "ou_demo_bot", name: "Ducter", appId: "cli_demo_not_an_app" };
const slBot = { id: "UBOT", name: "Ducter", team: "Nowledge Labs", teamId: "T0NOWLEDGE", appId: "A0DUCTER" };
if (state === "bound") {
  writeFileSync(
    join(dataDir, "channels.json"),
    JSON.stringify({
      feishu: { token: "demo-feishu-not-a-secret", appId: fsBot.appId, domain: "feishu", bot: fsBot, linked: { id: "ou_demo_wey", chat: "ou_demo_wey", name: "", at } },
      slack: { token: "demo-slack-not-a-token", appToken: "demo-slack-app-not-a-token", bot: slBot, linked: { id: "UWEY", chat: "DUWEY", name: "Wey Gu", at } },
      lastRoute: "app",
    }),
    { mode: 0o600 },
  );
}
const stub = (kind: "telegram" | "slack" | "wechat" | "feishu"): Channel => ({
  kind,
  caps: { buttons: kind !== "feishu", edit: true, typing: false, files: kind !== "feishu", maxText: 4000, as: kind === "slack" } as Channel["caps"],
  start: async () => (kind === "feishu" ? fsBot : slBot),
  stop() {},
  send: async () => "m1",
  edit: async () => {},
  typing: async () => {},
  answerTap: async () => {},
  sendFile: async () => "m2",
});
const core = startCore({
  ooSource: noOo,
  persona: { id: "default", name: "Ducter", identity: "" },
  hostname: "127.0.0.1",
  channels: { gapMs: 0, sleep: async () => {}, make: (kind) => stub(kind) },
} as never);
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" } as never);
if (state === "bound") {
  core.channelBind.load({
    repo: "nowledge-co/flow",
    commit: "demo",
    channels: "| Channel | Channel id | Feeds inbox | Auto |\n|---|---|---|---|\n| 报销群 | oc_7d2a9e41b3c5f6a8 | expenses | auto/expense-check.md |\n| #release | C0BQZJ7HU87 | mem-release | auto/mem-release.md |\n",
    people: null,
    autos: [
      { inbox: "expenses", title: "报销核对", owner: "wey-gu" },
      { inbox: "mem-release", title: "Mem release", owner: "wey-gu" },
    ],
  });
}
console.log(`[demo] http://127.0.0.1:${core.port}/app#settings=chats (${state})`);
