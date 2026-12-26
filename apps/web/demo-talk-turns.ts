// D1167: answers as turns of the conversation: a tap, a Not now, a default that went, and a long
// typed answer to a task's question that the task is now working on. DEMO_TALK=merge: a question with
// a link, answered from the person's own words just above, a report card, a message with a link (D1168).
// No model, no network.
//
//	DUCTER_PORT=7985 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh bun apps/web/demo-talk-turns.ts
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const w = (z: string, e: string) => (zh ? z : e);
const core = startCore({ ooSource: noOo, persona: { id: "default", name: "Ducter", identity: "" }, partners: false, bridgeLink: { run: async () => undefined, env: {} } });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" });
const log = core.log;
const say = (text: string, more: Record<string, unknown> = {}) => log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text, ...more } });
const ask = (decisionId: string, question: string, goLabel: string, resolved: Record<string, unknown>, taskId?: string) => {
  log.append({ stream: "channel", origin: "system", kind: "decision", body: { decisionId, question, goLabel, defaultOption: "hold", reversible: true, ...(taskId ? { taskId } : {}) } });
  log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId, by: "user", ...resolved } as never });
};
const merge = () => {
  const said = "为什么不直接发 PR 然后合并？ 我同意";
  const u = log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: said } });
  log.append({ stream: "task:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: "给 docs 提交读书精选 PR 并跟进首期周报", brief: "", place: { kind: "none" }, harness: "claude-code" } as never });
  core.tasks.setState("t1", "working", "hot");
  say("之前只确认了准备草稿，我现在就给 docs 提读书精选的 PR，检查通过后再请你确认合并。", { replyTo: u.seq, aboutTask: "t1" });
  ask("m1", "[PR #58](https://github.com/example/docs/pull/58) 已创建，可以合并。确认将当前版本合并到 docs 主分支吗？", "合并", { option: "reply", by: "standin", text: "可以，将当前版本的 example/docs PR #58 合并到主分支。此次不包括发送周报。", standin: { quote: said, source: `log:${u.seq}`, where: "ducter", at: new Date().toISOString(), kind: "合并" } });
  say("[PR #58](https://github.com/example/docs/pull/58) 已创建，可以合并。确认将当前版本合并到 docs 主分支吗？", { decisionId: "m1" });
  say("已开 PR #58。", { ui: [{ type: "sections", summary: "已开正式 PR #58，GitHub 显示可合并，未启用自动合并。只改了正文、索引和归属，未改同步配置。", sections: [{ label: "核对结果", body: "正文、索引、归属三处都对过。" }, { label: "检查与后续", body: "合并后再发周报。" }], plain: "已开 PR #58。" }] });
  log.append({ stream: "channel", origin: "partner", kind: "ack", body: { jobId: "j1", replyTo: u.seq, text: "PR #58 已合并，周报也补上了 [精选的直达链接](https://github.com/example/docs/blob/main/digest/reading/README.md)和小字署名，我接着核对运行版是否同步，再把完整稿给你确认。" } as never });
};
const turns = () => {
  const u = log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: w("你可以每两天把我们收集的读书笔记整理一下，发到群里吗？让大家都知道最近有哪些值得读的内容。\n\n今天先把上周一整周的内容发给大家。", "Could you put our reading notes together every two days and post them to the group?\n\nStart today with all of last week.") } });
  log.append({ stream: "task:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: w("整理并发出 12 月 14–20 日读书周报", "Write and post the Dec 14–20 reading digest"), brief: "", place: { kind: "none" }, harness: "claude-code" } as never });
  say(w("我先核对上周的笔记，整理成适合群里读的周报，安排好之后每两天的同步，再告诉你。", "I'll check last week's notes first, turn them into a digest that reads well in the group, then tell you."), { replyTo: u.seq, aboutTask: "t1" });
  log.append({ stream: "channel", origin: "partner", kind: "memory_noted", body: { title: w("读书群隔日精选", "Reading group, every two days"), replyTo: u.seq } as never });
  ask("d1", w("开始 Auto「读书群｜每两天的精选」？", "Start the Auto “Reading group, every two days”?"), w("开始", "Start"), { option: "go" });
  say(w("已开启，12 月 28 日起每两天精选一次，有值得读的才发。", "It's on: every two days from Dec 28, and only when something is worth reading."));
  ask("d2", w("要不要把上周没读完的 6 篇也列进来？", "Add the 6 you didn't finish last week too?"), w("列进来", "Add them"), { option: "hold" });
  ask("d3", w("旧的周报草稿要不要归档？", "Archive the old digest drafts?"), w("归档", "Archive them"), { option: "go", by: "default" });
  core.tasks.setState("t1", "working", "hot");
  ask("d4", w("首期补充了从公开原文核实的事实，有两份笔记没能打开全文。确认把 12 月 14–20 日周报发到读书群吗？", "The first issue has facts checked against the public originals; two notes wouldn't open in full. Post the Dec 14–20 digest to the reading group?"), w("发出去", "Post it"), { option: "reply", text: w("把《长文写作的苦涩教训》第二篇也找出来一起放进去，作者这周刚发的。另外我发现最近那个读书工具新出的「想法」功能挺不错，希望你也介绍一下它是怎么做的，和我们现在的做法比一比。最后一段别写成总结，留一个问题给大家讨论。", "Find part two of the long-form essay as well and put it in; the author posted it this week. I also like the new Thoughts feature in that reading tool, so please say how it works and how it compares with ours. Don't end on a summary: leave one question for people to discuss.") }, "t1");
};
if (process.env.DEMO_TALK === "merge") merge();
else turns();
console.log("demo core up");
