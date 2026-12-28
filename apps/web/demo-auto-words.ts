// D1221: the card that asks before an Auto may do more, on a made-up bookshop's Auto, for shots.
//   DUCTER_PORT=7221 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh DEMO_CASE=six DEMO_STATE=open bun apps/web/demo-auto-words.ts
// DEMO_CASE: short six long whole joined set. DEMO_STATE: open go hold failed reading.
// /app is the conversation, /app#keep=<id> the Auto's page, /app#task=t_words the task that wrote the text.
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";
import { autoAsk, baseOf, titleOf, type Case, type Lang } from "./demo-auto-words-cases.ts";

const lang = (process.env.DEMO_LANG === "en" ? "en" : "zh") as Lang;
const which = (process.env.DEMO_CASE ?? "six") as Case;
const state = process.env.DEMO_STATE ?? "open";
const w = (z: string, e: string) => (lang === "zh" ? z : e);
const core = startCore({ push: false, ooSource: noOo, persona: { id: "default", name: "Ducter", identity: "" }, partners: false, hostname: "127.0.0.1", keeps: { endAsk: async () => ({ none: true }), briefAsk: async () => "" } });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: lang });
const log = core.log;
const made = await core.keeps!.make({ title: titleOf(lang), said: baseOf(lang), brief: "Look at the orders.", wake: { at: { kind: "time", every: "day", time: "08:00", zone: "world", tz: "UTC" } } });
if (!made.ok) throw new Error(made.error);
const id = made.keep.keepId;
log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: w("书店订单那个 Auto 的要求，把店里新写的那份合进去，用合好的", "Merge the shop's new notes into what the bookshop Auto is told, and use that") } });
log.append({ stream: "task:t_words", origin: "partner", kind: "task_open", body: { taskId: "t_words", title: w("合并书店订单的两份要求", "Merge the two texts for Bookshop orders"), project: "", place: { kind: "none" }, harness: "claude-code", brief: w("把两份要求合成一份。", "Merge the two texts into one.") } });
log.append({ stream: "task:t_words", origin: "task", kind: "task_event", body: { taskId: "t_words", role: "assistant", text: w("两份对过了：新写的那份多了傍晚看一遍，退款和补货的说法也不一样。合好的全文在文件里。", "I compared the two: the new one adds an evening look, and says refunds and reorders differently. The merged text is in the file.") } });
log.append({ stream: "task:t_words", origin: "task", kind: "report", body: { taskId: "t_words", state: "done", summary: w("两份要求合成了一份，保留了周末那一条。", "The two texts are one now; the weekend rule is kept."), questions: [], evidence: [] } });
core.tasks.setState("t_words", "done", "parked");
if (state === "reading") {
  const at = new Date(Date.now() - 7_000).toISOString();
  (core as unknown as { activity: { set(a: unknown): void } }).activity.set({ step: "planning", about: titleOf(lang), since: at, stepSince: at });
} else {
  const a = autoAsk(which, lang);
  const decisionId = "d_auto";
  log.append({ stream: "channel", origin: "system", kind: "decision", body: { decisionId, question: a.question, goLabel: a.goLabel, holdLabel: a.holdLabel, defaultOption: "hold", reversible: true, keep: { id, title: titleOf(lang), ask: a.keep.ask, ...(a.keep.words ? { words: { ...a.keep.words, task: "t_words" } } : {}), ...(a.keep.set ? { set: a.keep.set } : {}) } } } as never);
  if (state === "failed") {
    // Its words moved on after the card was shown: the Go can't be carried out, and the partner says so.
    await core.keeps!.change(id, { said: `${baseOf(lang)}\n\n${w("月底对一次账。", "Check the books at month's end.")}` }, { by: "you" });
    log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId, option: "go", by: "user" } });
    await Bun.sleep(300);
    log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: w("没改成：你点的时候，书店订单的要求已经在它的页面上改过了（多了“月底对一次账”）。我让那个任务在新的一份上重新合，合好再给你看。", "That didn't go in: by the time you tapped, the words had been changed on its page (“Check the books at month's end” is new). I've sent the task back to merge from the new text and will show you.") } });
  } else if (state !== "open") log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId, option: state as "go" | "hold", by: "user" } });
}
console.log(`[demo] http://127.0.0.1:${core.port}/app keep ${id}`);
process.on("SIGTERM", () => process.exit(0));
