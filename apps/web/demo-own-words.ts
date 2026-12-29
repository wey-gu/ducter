// D832 (research/271 §4.1): your own words are the Go. A home where three sends went in the
// person's own words: one sent, one taken back inside its window (撤回了 / Undone), and one still in
// its 30 s window (seeded last, at start, so a shot within half a minute sees 「n 秒后发出」 with
// 撤回 / Undo). The records are the real `connection_call` shape `runWords` writes; nothing is sent.
//   DUCTER_PORT=0 DUCTER_DATA_DIR=<scratch> DEMO_LANG=zh bun apps/web/demo-own-words.ts
import type { Bodies } from "@ducter/protocol";
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const core = startCore({ ooSource: noOo, persona: { id: "default", name: "Ducter", identity: "" }, hostname: process.env.DUCTER_HOST || "127.0.0.1" });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" });
const log = core.log;
const tick = () => Bun.sleep(30);

type Words = NonNullable<Bodies["connection_call"]["words"]>;
// reply: the partner's line while the send waits (on its way, never "sent"); after: its line once taken back.
const SENDS: { said: string; reply: string; after?: string; what: string; words: Words; ends?: "done" | "denied" }[] = zh
  ? [
      {
        said: "回她：好的，周五见，地点她定",
        reply: "好，这就回 Lina。",
        what: "回 Lina：周五见",
        words: { quote: "回她：好的，周五见，地点她定", recipients: [{ address: "lina.chen@acme.example", basis: "thread" }], text: "好的，周五见！地点你定就好，定了告诉我。" },
        ends: "done",
      },
      {
        said: "告诉王先生续租的事我下周再定",
        reply: "好，这就跟王先生说。",
        after: "好，没发。",
        what: "回王先生：续租下周再定",
        words: { quote: "告诉王先生续租的事我下周再定", recipients: [{ address: "wang.landlord@mail.example", basis: "named", name: "王先生" }], text: "王先生您好，续租的事我下周再和您确认，谢谢。" },
        ends: "denied",
      },
      {
        said: "回 Jenny：收到了，下周一给你报价",
        reply: "好，这就回 Jenny，抄送 Sam。",
        what: "回 Jenny：下周一报价",
        words: { quote: "回 Jenny：收到了，下周一给你报价", recipients: [{ address: "jenny@acme.example", basis: "named", name: "Jenny" }, { address: "sam@our-labs.example", basis: "rule" }], text: "Jenny 你好，合同收到了，下周一给你报价。" },
      },
    ]
  : [
      {
        said: "Tell Sam: yes, Thursday works, 3pm is fine",
        reply: "Sending it to Sam now.",
        what: "Reply to Sam: Thursday at 3pm",
        words: { quote: "Tell Sam: yes, Thursday works, 3pm is fine", recipients: [{ address: "sam.park@acme.example", basis: "named", name: "Sam" }], text: "Hi Sam, yes, Thursday works for me. 3pm is fine. See you then!" },
        ends: "done",
      },
      {
        said: "Reply to the landlord: I'll decide on the renewal next week",
        reply: "Replying to Mr Wang now.",
        after: "OK, it didn't go.",
        what: "Reply to Mr Wang: renewal next week",
        words: { quote: "Reply to the landlord: I'll decide on the renewal next week", recipients: [{ address: "wang.landlord@mail.example", basis: "thread" }], text: "Hi Mr Wang, I'll get back to you about the renewal next week. Thanks." },
        ends: "denied",
      },
      {
        said: "Reply to Jenny: got it, I'll send the quote Monday",
        reply: "Sending it to Jenny now, with Sam on copy.",
        what: "Reply to Jenny: quote on Monday",
        words: { quote: "Reply to Jenny: got it, I'll send the quote Monday", recipients: [{ address: "jenny@acme.example", basis: "named", name: "Jenny" }, { address: "sam@our-labs.example", basis: "rule" }], text: "Hi Jenny, got the contract, thanks. I'll send you the quote on Monday." },
      },
    ];

let n = 0;
for (const s of SENDS) {
  const said = log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: s.said } });
  await tick();
  const callId = `cc_demo${++n}`;
  const base = { callId, connectionId: "c_gmail", connection: "Gmail", action: "gmail.send_email", op: "write" as const, input: { input: { to: s.words.recipients.map((r) => r.address).join(", "), body: s.words.text } }, words: s.words, what: s.what };
  log.append({ stream: "channel", origin: "partner", kind: "connection_call", body: { ...base, state: "sending" } });
  log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: s.reply, replyTo: said.seq } });
  await tick();
  if (s.ends === "done") log.append({ stream: "channel", origin: "partner", kind: "connection_call", body: { ...base, state: "done", summary: "sent" } });
  if (s.ends === "denied") log.append({ stream: "channel", origin: "partner", kind: "connection_call", body: { ...base, state: "denied", error: "undone" } });
  if (s.after) await tick(), log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: s.after } });
  await tick();
}

console.log(`[demo] up at http://127.0.0.1:${core.port}/app (data: ${core.dataDir})`);
process.on("SIGINT", async () => {
  await core.stop();
  process.exit(0);
});
