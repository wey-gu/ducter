// A demo core for the website's picture of 按你说过的答 / Answered as you said: two things asked in
// passing, and two questions answered from those words while the person was away.
//   DUCTER_PORT=7961 DUCTER_DATA_DIR=<scratch> DEMO_LANG=en bun apps/web/demo-site-said.ts
// Then headless Chrome at http://127.0.0.1:7961/app (see design/site.md "Pictures").
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "en") === "zh";
const core = startCore({ ooSource: noOo, persona: { id: "default", name: "Ducter", identity: "" }, hostname: process.env.DUCTER_HOST || "127.0.0.1" });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} }); // silent: the seed is the whole story
core.settings.set({ language: zh ? "zh" : "en" });
const log = core.log;
const jobs = zh
  ? [
      { id: "t_ship", title: "发布 Atlas 2.4", say: "我去吃饭了。Mac 版验过就发 2.4，不用等 Windows。", ack: "好，Mac 版验过我就发。", step: "Mac 版编译好了，在跑检查。", after: "先发 Mac 版，Windows 版过了再补上。", go: "先发", ask: "Mac 版全部通过了，Windows 还在跑。等它，还是先发？", ans: "先发，不等 Windows", quote: "Mac 版验过就发 2.4，不用等 Windows", done: "Atlas 2.4 发出去了。Windows 版后来也通过了，已经补上。" },
    ]
  : [
      { id: "t_ship", title: "Ship Atlas 2.4", say: "Off to dinner. Ship 2.4 once the Mac build checks out, don't wait for Windows", ack: "Enjoy. I'll ship it as soon as the Mac build checks out.", step: "The Mac build is done. Running its checks.", after: "Shipping the Mac build now. Windows joins when it passes.", go: "Ship now", ask: "The Mac build passed every check. Windows is still running. Wait for it, or ship now?", ans: "Ship now, don't wait for Windows", quote: "Ship 2.4 once the Mac build checks out, don't wait for Windows", done: "Atlas 2.4 is out. Windows passed later, so I added it." },
    ];
for (const j of jobs) {
  const u = log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: j.say } });
  log.append({ stream: "channel", origin: "partner", kind: "ack", body: { jobId: j.id, text: j.ack, replyTo: u.seq } });
  log.append({ stream: `task:${j.id}`, origin: "partner", kind: "task_open", body: { taskId: j.id, title: j.title, project: "", place: { kind: "none" }, harness: "claude-code", brief: j.say } } as never);
  log.append({ stream: "channel", origin: "partner", kind: "job_status", body: { jobId: j.id, text: j.title, state: "running", taskId: j.id } });
  const step = (text: string) => log.append({ stream: `task:${j.id}`, origin: "task", kind: "task_event", body: { taskId: j.id, role: "assistant", text } });
  step(j.step);
  log.append({ stream: "channel", origin: "partner", kind: "decision", body: { decisionId: `d_${j.id}`, question: j.ask, goLabel: j.go, defaultOption: "hold", reversible: false } } as never);
  log.append({ stream: "channel", origin: "system", kind: "decision_resolved", body: { decisionId: `d_${j.id}`, option: "reply", text: j.ans, by: "standin", standin: { quote: j.quote, source: "said", at: u.ts, where: "ducter" } } } as never);
  step(j.after);
  log.append({ stream: `task:${j.id}`, origin: "task", kind: "report", body: { taskId: j.id, state: "done", summary: j.done, questions: [], evidence: [] } } as never);
  core.tasks.setState(j.id, "done", "warm");
  await Bun.sleep(30);
  log.append({ stream: "channel", origin: "partner", kind: "job_status", body: { jobId: j.id, text: j.title, state: "done", taskId: j.id } });
  log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: j.done, replyTo: u.seq } });
}
console.log(`[demo-site-said] up at http://127.0.0.1:${core.port}/app (data: ${core.dataDir})`);
process.on("SIGINT", async () => {
  await core.stop();
  process.exit(0);
});
