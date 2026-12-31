// D1284: coming back after five hours. STAGE=wall: as it is told today, one message for every report;
// STAGE=away: only what the person needs. The same made-up afternoon, the shape of a real one. No model, no network.
//
//	DUCTER_PORT=7971 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh STAGE=away bun apps/web/demo-away.ts
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const w = (z: string, e: string) => (zh ? z : e);
const core = startCore({ ooSource: noOo, persona: { id: "default", name: w("小鸭", "Duckie"), identity: "" }, partners: false, bridgeLink: { run: async () => undefined, env: {} } });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" });
const log = core.log;
const user = (text: string) => log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } }).seq;
const say = (text: string, more: object = {}) => log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text, ...more } });
const open = (id: string, title: string) => {
  log.append({ stream: `task:${id}`, origin: "partner", kind: "task_open", body: { taskId: id, title, brief: title, place: { kind: "none" }, harness: "claude-code", project: "", language: zh ? "zh" : "en" } } as never);
  core.tasks.setState(id, "working", "hot");
};

const small: [string, string][] = [
  ["搜索结果少一页", "Search drops a page"], ["登录过期没有提示", "No word when sign-in expires"], ["深色模式里看不清的链接", "Links too faint in dark mode"], ["导出 CSV 乱码", "Garbled CSV export"],
  ["订单页打开太慢", "Orders page opens slowly"], ["邮件里的旧地址", "Old address in emails"], ["阿拉伯语的排版", "Arabic layout"], ["重复扣款的那张单子", "The order charged twice"],
  ["升级测试用的浏览器", "Newer browser for the tests"], ["地图缩放卡住", "Map zoom gets stuck"], ["通知发了两次", "Notifications sent twice"], ["清掉没人用的开关", "Remove unused switches"],
  ["图片压缩太狠", "Pictures compressed too hard"], ["每周备份的检查", "Weekly backup check"],
];
small.forEach(([z, e], i) => open(`w${i}`, w(z, e)));
const m1 = user(w("把旧手机里的照片搬到 NAS；结账页在 iPad 上错位，修好上线；顺便看看春节回成都的机票。", "Move the photos off the old phone to the NAS. The checkout page is broken on iPad: fix it and ship it. And look at flights to Chengdu for the holidays."));
say(w("好，三件一起做，好了告诉你。", "On it, all three. I'll tell you when they're done."), { replyTo: m1 });
open("photos", w("旧手机的照片搬到 NAS", "Photos off the old phone"));
open("ipad", w("结账页在 iPad 上错位", "Checkout page on iPad"));
open("flights", w("春节回成都的机票", "Flights to Chengdu"));
const m2 = user(w("1.8 版今天能发吗？", "Can 1.8 go out today?"));
say(w("能，安装包正在打，下午就发。", "Yes. The installers are building; it goes out this afternoon."), { replyTo: m2 });
open("release", w("发布 1.8 版", "Release 1.8"));
// It waits for a machine, not for them: 等结果 / Waiting on its card.
core.tasks.setState("release", "blocked", "parked");
log.append({ stream: "task:release", origin: "task", kind: "report", body: { taskId: "release", state: "blocked", summary: w("安装包打好了，在等 4 项检查跑完，过了就自动发。", "The installers are built. Four checks are still running; it goes out by itself after them."), questions: [], evidence: [] } });
log.append({ stream: "task:release", origin: "system", kind: "next_step", body: { taskId: "release", key: "demo", steps: [{ who: "outside", what: "checks" }], act: { key: "demo", at: 0, moved: "", told: 0, since: 0 } } } as never);
log.append({ stream: "channel", origin: "user", kind: "read_receipt", body: { upToSeq: log.head() } });

if (process.env.STAGE === "wall") {
  const pr = (n: number) => `#${2100 + n}`;
  const lines = zh
    ? [(n: number) => `${pr(n)} 还在等检查跑完，你不用管。`, (n: number) => `${pr(n)} 没有新进展，等主线的修复 #2190 合进去再重跑。`, (n: number) => `${pr(n)} 复审过了，还有 4 项检查在排队，全过以后就合并。`, () => "同步这一轮没有变化，你不用做什么。", (n: number) => `${pr(n)} 的界面测试没过，是主线的问题，不是这次改动引起的，修好后会重跑。`]
    : [(n: number) => `${pr(n)} is still waiting for its checks. Nothing for you to do.`, (n: number) => `Nothing new on ${pr(n)}: it reruns once the main-branch fix #2190 is in.`, (n: number) => `${pr(n)} passed review. 4 checks are still queued; it merges once they pass.`, () => "This round of the sync changed nothing. Nothing for you to do.", (n: number) => `The screen test on ${pr(n)} failed because of main, not this change. It reruns once that's fixed.`];
  for (let i = 0; i < 46; i++) say(lines[i % 5]!((i * 7) % 14));
}
if (process.env.STAGE !== "wall") for (const id of ["photos", "flights"]) core.tasks.setState(id, "done", "parked");
const q = w("支付组件的旧版 3 月停用。要现在把结账页升到新版吗？", "The old payment component stops working in March. Move the checkout page to the new one now?");
log.append({ stream: "task:ipad", origin: "task", kind: "report", body: { taskId: "ipad", state: "needs_input", summary: q, questions: [{ id: "q", text: q, blocking: true, default: w("好，升级", "Move it"), reversible: true }], evidence: [] } });
core.tasks.setState("ipad", "needs_you", "parked");
const d = log.read({ stream: "channel", kinds: ["decision"], limit: 10 }).map((e) => e.body as { decisionId: string }).at(-1)!;
say(q, { decisionId: d.decisionId });
console.log(`[demo] up at http://127.0.0.1:${core.port}/app`);
