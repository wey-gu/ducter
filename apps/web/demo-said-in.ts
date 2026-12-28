// A demo core for D-PENDING: words the person wrote in Slack (in a thread, then three in a row) and
// in WeChat, between words typed in Ducter, with Ducter's own quiet hand-offs among them.
// Real core and real web client; no model, no network.
//   DUCTER_PORT=7871 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh bun apps/web/demo-said-in.ts
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
if (!process.env.DUCTER_DATA_DIR) throw new Error("set DUCTER_DATA_DIR to a scratch folder");
const w = (z: string, e: string) => (zh ? z : e);
const core = startCore({ ooSource: noOo, persona: { id: "default", name: "Ducter", identity: "" }, hostname: "127.0.0.1" });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" });
const log = core.log;
const you = (text: string, o: object = {}) => log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text, ...o } });
const says = (text: string) => log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text } });
const said = [
  { who: "other" as const, name: "Lena", text: w("落地页标题两版：\n1. 一句话把事情交出去\n2. 交代一次，做完告诉你", "Two titles for the landing page:\n1. Hand it off in one sentence\n2. Say it once, hear when it's done") },
  { who: "other" as const, name: "Tomás", text: w("第二版更清楚，就是有点长。", "The second is clearer, only a bit long.") },
  { who: "user" as const, text: w("我也偏第二版。", "I lean to the second too.") },
  { who: "ducter" as const, name: "Ducter", text: w("第二版在手机上会折成两行。", "On a phone the second one wraps to two lines.") },
  { who: "other" as const, name: "Lena", text: w("那手机上换个短的？草稿在 https://example.com/drafts/landing-title-v2", "A shorter one for phones, then? The draft is at https://example.com/drafts/landing-title-v2") },
  { who: "other" as const, text: w("今天能定吗？", "Can we settle it today?") },
];
says(w("周报的草稿好了，要现在发给你看吗？", "The weekly report's draft is ready. Want to see it now?"));
you(w("稍后", "Later"));
for (let i = 0; i < 7; i++) log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body: { direction: "in", messageId: `local-${i}`, local: true, text: "PR #12 is ready" } });
you(w("就用上面的第二版，这里再短一点。", "Use the second one above, just shorter here."), { via: "slack", thread: { app: "slack", said, more: Number(process.env.DEMO_MORE ?? 0) || undefined } });
says(w("改成「说一次，做完叫你」，手机上一行放得下。", "Now \"Say it once, hear when it's done\" fits one line on a phone."));
you(w("好，用这个", "Good, use that"), { via: "slack" });
you(w("英文也改一下", "Change the English too"), { via: "slack" });
you(w("改完在这里说一声", "Say so here when it's done"), { via: "slack" });
you(w("周报也发我吧", "Send me the report as well"));
says(w("两件都在做。", "Both are under way."));
you(w("晚上七点提醒我给家里打电话", "Remind me to call home at seven"), { via: "wechat" });
console.log(`demo-said-in on ${core.url} · ${zh ? "zh" : "en"}`);
