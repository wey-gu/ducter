// D1263 (the Tasks page by the things the person asked for): a friend's small shop on its third day. Eleven things over
// nineteen tasks: two subjects of their own, a question, one that stopped, reviews and a test Ducter opened, an Auto on
// its round, waits with and without a name, three finished today. Every name is made up.
//   DUCTER_PORT=7990 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh bun apps/web/demo-things.ts
// DEMO_FEW=1 is a person with three errands. DEMO_MANY=1 is sixty things over five hundred tasks. DEMO_FINISH=<ms> has
// one that moves get done that long after the start, while somebody looks. DEMO_BACK=1: they last looked three hours ago.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";
import { cardMark } from "../../packages/core/src/silent-go.ts";
import type { Bodies, Place } from "@ducter/protocol";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const w = (z: string, e: string) => (zh ? z : e);
const dataDir = process.env.DUCTER_DATA_DIR!;
mkdirSync(dataDir, { recursive: true });
const few = process.env.DEMO_FEW === "1";
const many = process.env.DEMO_MANY === "1";
const persona = { id: "default", name: "Ducter", identity: "" };
const MIN = 60_000;
const HOUR = 60 * MIN;
const now = Date.now();
const iso = (ms: number) => new Date(now + ms).toISOString();

let shift = 0;
const clock = { now: () => Date.now() + shift, setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };
const work = { exec: async () => ({ exitCode: 1, stdout: "" }), ownedEveryMs: HOUR, holdingsEveryMs: 0, judge: async () => ({ met: false, reason: "", progress: "same" as const, done: 0, left: 0 }) };
const seed = startCore({ dataDir, port: 0, push: false, persona, ooSource: noOo, clock, work: work as never });
seed.setRunner(stubRunner(seed));
seed.setPartner({ onTrigger() {} });
seed.settings.set({ language: zh ? "zh" : "en" });
const log = seed.log;
const at = async (ago: number) => {
  await Bun.sleep(many ? 1 : 25);
  shift = -ago;
};
const shop = (branch: string): Place => ({ kind: "repo", device: "local", repoPath: "/Users/demo/code/shop", branch: `ducter/${branch}`, baseBranch: "main" });
const say = (id: string, text: string, role: "assistant" | "user" = "assistant") => log.append({ stream: `task:${id}`, origin: "task", kind: "task_event", body: { taskId: id, role, text, ...(role === "user" ? { from: "user" } : {}) } as never });
const report = (id: string, r: Omit<Bodies["report"], "taskId" | "questions"> & { questions?: Bodies["report"]["questions"] }) => log.append({ stream: `task:${id}`, origin: "task", kind: "report", body: { taskId: id, questions: [], ...r } });
async function open(id: string, title: string, ago: number, more: Partial<Bodies["task_open"]> = {}, place: Place = { kind: "none" }) {
  await at(ago);
  log.append({ stream: `task:${id}`, origin: "partner", kind: "task_open", body: { taskId: id, title, project: place.kind === "repo" ? "shop" : "", place, harness: "claude-code", model: "opus", brief: title, ...more } as Bodies["task_open"] });
  seed.tasks.setState(id, "working", "hot");
}
const does = (id: string, doing: string) => log.append({ stream: `task:${id}`, origin: "core", kind: "task_gist", body: { taskId: id, reportSeq: log.append({ stream: `task:${id}`, origin: "task", kind: "report", body: { taskId: id, state: "progress", summary: doing, evidence: [], questions: [] } as never }).seq, text: doing, doing } as never });
async function done(id: string, ago: number, summary: string) {
  await at(ago);
  report(id, { state: "done", summary, evidence: [] });
  seed.tasks.setState(id, "done", "parked");
}
async function wait(id: string, ago: number, reason: string) {
  await at(ago);
  seed.work.waiters.arm({ reason, taskId: id, check: { argv: ["test", "-f", `/nonexistent/${id}`], succeedWhen: { exitCode: 0 } }, everyMs: 30 * MIN, until: iso(48 * HOUR) });
  seed.tasks.setState(id, "blocked", "parked");
}

if (few) {
  await open("hotel", w("订京都的酒店，两晚", "Book a hotel in Kyoto, two nights"), 20 * MIN);
  say("hotel", w("下周末去京都，订两晚酒店，离岚山近一点。", "We're in Kyoto next weekend; book two nights, close to Arashiyama."), "user");
  await at(12 * MIN);
  say("hotel", w("岚山附近有三家，正在比退订的条件。", "Three near Arashiyama; comparing how late each can be cancelled."));
  does("hotel", w("在比三家的退订条件", "comparing how late three can be cancelled"));
  await open("gift", w("给妈妈挑生日礼物", "Pick a birthday present for Mum"), 3 * HOUR);
  await done("gift", HOUR, w("挑了三样，都能在周五前送到。", "Three ideas, all there by Friday."));
  await open("cv", w("英文简历改到一页", "Get the CV down to one page"), 4 * HOUR);
  await done("cv", 2 * HOUR, w("写好了，一页。", "Done, one page."));
} else {
  // The shop: the new home page asks; its reviews and its test are Ducter's own.
  await open("home", w("首页改版", "New home page"), 7 * HOUR, {}, shop("home"));
  say("home", w("把首页改版，新品放最上面。", "Redo the home page, new arrivals on top."), "user");
  await at(6 * HOUR);
  report("home", { state: "progress", summary: w("新品区和分类栏换了位置，旧的轮播图拿掉了。", "New arrivals and the categories changed places; the old slideshow is gone."), evidence: [{ kind: "url", label: w("首页预览", "Preview of the home page"), ref: "https://preview.example.com/home" }] });
  await at(5 * HOUR);
  say("home", w("分类太挤了", "The categories are too tight"), "user");
  await at(4 * HOUR);
  report("home", { state: "progress", summary: w("分类改成两行，间距放大了一倍。图片在旧手机上会拉伸，也修了。", "The categories take two rows with twice the room. Pictures stretched on older phones; fixed too."), evidence: [{ kind: "url", label: w("首页预览，第 2 版", "Preview of the home page, version 2"), ref: "https://preview.example.com/home-2" }] });
  await open("home-r1", w("复审首页改版的手机排版", "Review the new home page on a phone"), 3 * HOUR, { checks: { task: "home", as: "review" } }, shop("home-r1"));
  await done("home-r1", 2 * HOUR, w("找到 1 处文字压住图片，已经修好。", "Found one line of text over a picture; it is fixed."));
  await open("home-t", w("实测首页在三种手机上", "Try the new home page on three phones"), 2 * HOUR, { checks: { task: "home", as: "test" } }, shop("home-t"));
  say("home-t", w("两种手机看完了，正在看最小的一种。", "Two phones done; on the smallest one now."));
  await at(18 * MIN);
  const arrivals = w("新品区放 6 款还是 8 款？6 款在手机上一屏刚好看完。", "Six new arrivals or eight? Six fit one phone screen.");
  // Read, and nothing in it goes out: only then is it answered from its card (D1254).
  log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id: "a_home", question: arrivals, of: cardMark(arrivals), would: "ask", why: "silence", acts: ["own_work"], inside: true } });
  report("home", { state: "needs_input", summary: w("版式都好了，差一个决定。", "The layout is ready but for one decision."), evidence: [], questions: [{ id: "q1", text: arrivals, blocking: true, default: w("放 6 款", "Show six"), reversible: true, askRead: "a_home" }] });
  seed.tasks.setState("home", "needs_you", "hot");

  await open("coupon", w("优惠码不生效", "Coupon codes don't work"), 5 * HOUR, {}, shop("coupon"));
  say("coupon", w("有客人说优惠码输了没反应，查一下。", "Customers say the coupon code does nothing. Have a look."), "user");
  await at(2 * MIN);
  say("coupon", w("原因是满减先算了，已经换过来，正在补两处检查。", "The discount was taken off first; swapped them, adding two checks."));
  does("coupon", w("正在补两处检查", "adding two checks"));
  await open("img", w("商品图压缩", "Smaller product pictures"), 6 * HOUR, {}, shop("img"));
  await wait("img", 40 * MIN, w("商品图的自动检查跑完", "the picture checks finish"));
  await open("mail", w("新品订阅邮件", "New arrivals newsletter"), 26 * HOUR);
  await wait("mail", 5 * HOUR, w("首页上线", "the home page is live"));
  // The move: done, and still being checked.
  await open("move", w("搬去新的服务器", "Move to the new server"), 28 * HOUR);
  say("move", w("换到便宜一点的服务器，别丢东西。", "Move to a cheaper server, and don't lose anything."), "user");
  await done("move", 90 * MIN, w("搬好了，旧的留一周。", "Moved; the old one stays for a week."));
  await open("move-r", w("复审搬家后的备份", "Review the backups after the move"), 80 * MIN, { checks: { task: "move", as: "review" } });
  say("move-r", w("数据库的备份对上了，正在看图片。", "The database backup matches; on the pictures now."));
  await open("domain", w("旧域名转到新的", "Send the old domain to the new one"), 27 * HOUR);
  await wait("domain", 3 * HOUR, w("域名解析生效", "the new address takes effect"));
  // Of no subject.
  await open("price", w("竞品价格表", "A table of competitors' prices"), 3 * HOUR);
  await at(MIN);
  say("price", w("正在查最后一家，已经有 32 款的价格。", "On the last shop; 32 prices so far."));
  does("price", w("在查最后一家的价格", "on the last shop's prices"));
  await open("tax", w("把去年的发票按月整理", "Sort last year's invoices by month"), 9 * HOUR);
  await at(4 * HOUR);
  report("tax", { state: "failed", summary: w("六月的文件夹打不开，说没有权限。", "June's folder won't open: no permission."), evidence: [] });
  seed.tasks.setState("tax", "failed", "parked");
  await open("fair", w("春季市集的摊位", "A stall at the spring fair"), 50 * HOUR);
  await wait("fair", 20 * HOUR, w("主办方回信", "the organiser replies"));
  await open("cv", w("英文简历", "CV in English"), 8 * HOUR);
  await done("cv", 2 * HOUR, w("写好了，一页。", "Done, one page."));
  await open("label", w("包装标签的字号", "Letter size on the labels"), 6 * HOUR);
  await done("label", 3 * HOUR, w("改到 9 号，打样看得清。", "Now 9 pt; readable on the proof."));
  // An Auto on its round.
  await at(240 * HOUR);
  log.append({ stream: "routine:rt_0", origin: "system", kind: "routine", body: { routineId: "rt_0", name: w("每天回客人的留言", "Answer customers' messages"), trigger: { kind: "time", every: "day", time: "09:00", zone: "world", tz: "Asia/Shanghai" }, triggerWords: w("每天 9:00", "Every day at 9:00"), brief: "Answer them.", reports: "on_change", effect: "read_only", budget: { monthTokens: 20_000_000 }, state: "active", createdAt: iso(-240 * HOUR), reviewAt: iso(480 * HOUR) } as never });
  await open("round", w("每天回客人的留言", "Answer customers' messages"), 6 * MIN);
  log.append({ stream: "routine:rt_0", origin: "system", kind: "routine_run", body: { routineId: "rt_0", runId: "rr0", scheduledFor: iso(-6 * MIN), state: "started", taskId: "round" } });
  say("round", w("回了 7 条，正在看一条退货的。", "Answered 7; reading one about a return."));
  does("round", w("在看一条退货的留言", "reading one about a return"));
}
if (many) {
  // Sixty things and five hundred tasks: each with its reviews, most of them finished.
  for (let i = 0; i < 48; i++) {
    const id = `m${i}`;
    await open(id, w(`第 ${i + 1} 批商品的描述`, `Descriptions, batch ${i + 1}`), (60 - i) * HOUR);
    for (let j = 0; j < 9; j++) {
      await open(`${id}-${j}`, w(`复审第 ${i + 1} 批的第 ${j + 1} 遍`, `Review ${j + 1} of batch ${i + 1}`), (40 - j) * MIN, { checks: { task: id, as: "review" } });
      await done(`${id}-${j}`, (30 - j) * MIN, w("看过了，没有问题。", "Read; nothing wrong."));
    }
    if (i % 3 === 0) say(id, w(`写完了 ${i + 4} 款。`, `${i + 4} written.`));
    else if (i % 3 === 1) await wait(id, 2 * HOUR, w("供货商发来照片", "the supplier sends the pictures"));
    else await done(id, HOUR, w("都写好了。", "All written."));
  }
}
if (process.env.DEMO_BACK) {
  await at(3 * HOUR);
  log.append({ stream: "looks", origin: "user", kind: "things_seen", body: {} });
}
shift = 0;
await Bun.sleep(200);
await seed.stop();

const mid = startCore({ dataDir, persona, push: false, ooSource: noOo, work: work as never });
mid.setRunner(stubRunner(mid));
mid.setPartner({ onTrigger() {} });
mid.keeps?.sync();
await Bun.sleep(150);
await mid.stop();
if (!few) {
  const g = (id: string, name: string, members: string[]) => ({ id, name, order: "together", by: "you", persona: "default", createdAt: iso(-5 * HOUR), members: members.map((taskId) => ({ taskId })) });
  writeFileSync(join(dataDir, "task-groups.json"), JSON.stringify({ version: 1, groups: [g("gr1", w("网店", "The shop"), ["home", "coupon", "img", "mail"]), g("gr2", w("搬家", "The move"), ["move", "domain"])] }));
  writeFileSync(join(dataDir, "sidebar.json"), JSON.stringify({ pins: [{ kind: "task", id: "fair" }], order: {}, folded: [], todos: [{ id: "td1", text: w("周五前给摄影师回话", "Get back to the photographer by Friday"), at: iso(-20 * HOUR) }] }));
}

const core = startCore({ dataDir, persona, push: false, ooSource: noOo, hostname: process.env.DUCTER_HOST || "127.0.0.1", work: work as never });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
if (process.env.DEMO_FINISH)
  setTimeout(() => {
    const id = few ? "hotel" : "price";
    core.log.append({ stream: `task:${id}`, origin: "task", kind: "report", body: { taskId: id, questions: [], state: "done", summary: w("三家 41 款，都在表里。", "41 prices from three shops, all in the table."), evidence: [] } });
    core.tasks.setState(id, "done", "parked");
  }, Number(process.env.DEMO_FINISH));
console.log(`[demo] things (${zh ? "zh" : "en"}) at http://127.0.0.1:${core.port}/app#onhand`);
process.on("SIGINT", async () => {
  await core.stop();
  process.exit(0);
});
