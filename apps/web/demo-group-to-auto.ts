// D-PENDING-BRIDGEDOOR (design/channels.md §18.2): an Auto's page shows the groups whose people can hand
// it work, and one way to connect another. Two states:
//   DEMO_GROUPS=some  #claim bound by Ducter's own Slack (D856) and 报销群 on Feishu through Mem's
//                     connector; Mem has a connector, so connecting goes to Mem's page;
//   DEMO_GROUPS=none  no group yet, no connector in Mem: connecting goes to Ducter's own chat apps.
// Mem is a stub (`memChat`), Slack is never reached (the binding is a file the demo loads).
//   DUCTER_PORT=7621 DEMO_LANG=zh DEMO_GROUPS=some bun apps/web/demo-group-to-auto.ts
// then open /app#keep=<id>/full (the id printed).
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const some = (process.env.DEMO_GROUPS ?? "some") === "some";
const dataDir = process.env.DUCTER_DATA_DIR || join(mkdtempSync(join(tmpdir(), "ducter-demo-group-")), "data");
mkdirSync(dataDir, { recursive: true });
const persona = { id: "default", name: "Ducter", identity: "" };
// Its address (the inbox a flow repository's channels.md names) and its title as people read it.
const NAME = "expense-check";
const TITLE = zh ? "报销核对" : "Expense check";
let helperId = "";
const core = startCore({
  dataDir,
  port: Number(process.env.DUCTER_PORT ?? 7621),
  push: false,
  persona,
  ooSource: noOo,
  // The person's Mem, as its chat-app connector would report it (a stub: Mem has no such report yet).
  memChat: () => (some ? { url: "http://127.0.0.1:9/mem-demo/connectors/chat", groups: (id) => (id === helperId ? [{ name: zh ? "报销群" : "Expense claims", app: "feishu" }] : []) } : undefined),
});
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" });

const made = core.helpers.make({
  name: NAME,
  about: zh ? "报销单：打车、餐费、住宿，按报销准则核对" : "Expense claims: taxis, meals, hotels, checked against the expense policy",
  brief: zh ? "按报销准则逐张核对，缺什么在群里问一句，核对完登记，等财务付款。" : "Check each claim against the expense policy, ask once in the group for anything missing, record it for finance to pay.",
});
if (!made.ok) throw new Error(`helper: ${made.error}`);
helperId = made.helper.id;
core.keeps.sync();
const keep = core.keeps.all().find((k) => k.from.kind === "helper" && k.from.helperId === helperId);
if (!keep) throw new Error("the Auto's page did not appear");
await core.keeps.change(keep.keepId, { title: TITLE }, { by: "you" });
if (some) {
  // Ducter's own Slack binding (D856), as a team's flow repository says it.
  const table = `| Channel | Channel id | Feeds inbox | Auto |\n|---|---|---|---|\n| #claim | \`C0CLAIM01\` | \`${NAME}\` | \`auto/expense-check/AUTO.md\` |\n`;
  core.channelBind!.load({ repo: "acme/flow", commit: "abc1234", channels: table, people: null, autos: [] });
  // Two claims #claim handed in this week, each taken straight by the Auto (D883).
  for (const [i, who, words] of [[1, "Kai", zh ? "报销：12 月 3 日打车 86 元" : "Claim: taxi on Dec 3, 86 yuan"], [2, "Lina", zh ? "报销：客户午餐 240 元，发票见附件" : "Claim: client lunch, 240 yuan, receipt attached"]] as const)
    core.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body: { direction: "in", messageId: `bound-slack-demo${i}`, from: "Slack #claim", agent: "Slack #claim", helper: helperId, text: `${who} ${zh ? "在 #claim：" : "in #claim: "}${words}`, state: "auto", binding: { conversation: `slack:C0CLAIM01/1700000000.00010${i}`, kind: "act", via: { kind: "slack", channel: "#claim", thread: `1700000000.00010${i}` }, who, whoId: `U${who.toUpperCase()}0001`, member: who.toLowerCase() } } });
}
if (some) {
  // One claim Mem's connector forwarded from 报销群 (past the day's cap, so it waits for the owner).
  const words = zh ? "上周出差的打车费，86 元，发票在附件" : "Taxi from last week's trip, 86 yuan, receipt attached";
  const group = zh ? "报销群" : "Expense claims";
  const body = { direction: "in" as const, messageId: "bm-demo-1", from: `Feishu ${group}`, agent: `Feishu ${group}`, helper: helperId, text: `Mia Chen ${zh ? "在" : "in"} ${group}${zh ? "：" : ": "}${words}`, binding: { conversation: "mem:feishu:oc_claims/om_1", kind: "act" as const, via: { kind: "mem" as const, app: "feishu", channel: group, thread: "om_1" }, who: "Mia Chen", whoId: "ou_mia", unknown: true as const, key: "feishu:om_1" } };
  const e = core.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body });
  core.handoffs!.givenAgent({ body, at: e.ts, title: words });
}
console.log(`[demo] keep=${keep.keepId} port=${core.port} open=http://127.0.0.1:${core.port}/app#keep=${keep.keepId}/full`);
process.on("SIGINT", async () => {
  await core.stop();
  process.exit(0);
});
