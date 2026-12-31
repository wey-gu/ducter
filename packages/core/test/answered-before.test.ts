// D1282 (11): a choice the person made in plain words before it was asked settles the question, whichever message holds
// it, by the one reading a question already gets (D1222). No card, and nobody is asked again. A word that isn't theirs doesn't.
import { expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Runner } from "@ducter/protocol";
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { registerTaskTools } from "@ducter/runner/src/tools.ts";
import { startCore } from "../src/core.ts";
import { wordsAlone } from "./ask-words.ts";
import { tempDir, tick } from "./helpers.ts";

const WORDS = "灯罩用蓝色的";
const typed = (taskId: string, from: "user" | "partner") => ({ stream: `task:${taskId}`, origin: from, kind: "task_event", body: { taskId, role: "user", from, text: WORDS, conversation: true } }) as never;
const places = {
  "the conversation": (c: ReturnType<typeof startCore>) => void c.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: WORDS } }),
  "this task": (c: ReturnType<typeof startCore>) => void c.log.append(typed("t1", "user")),
  "another task": (c: ReturnType<typeof startCore>) => void c.log.append(typed("t2", "user")),
  "an answer to a card": (c: ReturnType<typeof startCore>) => {
    c.log.append({ stream: "channel", origin: "system", kind: "decision", body: { decisionId: "d0", taskId: "t2", question: "灯罩什么颜色？", goLabel: "绿色", defaultOption: "hold", reversible: true } as Bodies["decision"] });
    c.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: "d0", option: "reply", text: WORDS, by: "user" } });
  },
  "the partner's own line": (c: ReturnType<typeof startCore>) => void c.log.append(typed("t1", "partner")),
};

for (const [name, said] of Object.entries(places))
  test(`said before it was asked, in ${name}`, async () => {
    const t = tempDir();
    const reads: string[] = [];
    // Names the line that holds the words, by the number the prompt gave it.
    const askRead = async (p: string) => {
      const alone = wordsAlone(p);
      if (alone) return alone;
      reads.push(p);
      const w = /^(W\d+)\b/.exec(p.slice(0, p.indexOf(WORDS)).split("\n").findLast((l) => /^W\d+\b/.test(l)) ?? "")?.[1];
      return { text: JSON.stringify({ acts: ["own_work"], kind: "taste", handed: null, settled: w && p.includes(WORDS) ? { by: w, quote: WORDS, says: "yes" } : null, held: null, outside: false, can: "asker", same: null, changed: null, way: "蓝色", undo: null, finding: false, theirs: false, limit: false, unread: null, topic: "灯罩" }) };
    };
    const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5, askRead, standInAsk: (async () => ({ text: "{}" })) as never });
    try {
      registerTaskTools(core as unknown as CoreApi);
      core.setPartner({ onTrigger: () => {} });
      core.setRunner({ harness: { start: async () => ({}), available: async () => [] }, send: async () => ({ delivered: "prompted" as const }), interrupt: async () => {}, drop: async () => {} } as unknown as Runner);
      for (const id of ["t1", "t2"]) {
        core.log.append({ stream: `task:${id}`, origin: "partner", kind: "task_open", body: { taskId: id, title: id === "t1" ? "做台灯的页面" : "台灯的配色", project: "", place: { kind: "none" }, harness: "codex", brief: "x" } });
        core.tasks.setState(id, "working", "hot");
      }
      said(core);
      const back = String(await core.mcp.call({ role: "task", taskId: "t1" }, "report_to_main", { state: "needs_input", summary: "页面好了。", evidence: [], questions: [{ text: "灯罩用蓝色还是绿色？", blocking: true, default: "蓝色", reversible: true }] }));
      for (let i = 0; i < 10; i++) await tick();
      const cards = core.log.read({ kinds: ["decision"], limit: 20 }).filter((e) => (e.body as Bodies["decision"]).taskId === "t1");
      const theirs = name !== "the partner's own line";
      expect([name, cards.length, back.includes("answered this already"), back.includes(WORDS)]).toEqual([name, theirs ? 0 : 1, theirs, theirs]);
      expect(reads.length).toBeGreaterThan(0);
    } finally {
      await core.stop();
      t.cleanup();
    }
  });
