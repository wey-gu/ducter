// D1222 through the core: a task's question and the partner's own, read before a card exists; the switch;
// Done for you; the stand-in doesn't read the same question again.
import { expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Runner } from "@ducter/protocol";
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { registerTaskTools } from "@ducter/runner/src/tools.ts";
import { startCore } from "../src/core.ts";
import { wordsAlone } from "./ask-words.ts";
import { tempDir, tick } from "./helpers.ts";

test("spared, asked, switched off, asked first: one read each, on the record", async () => {
  const t = tempDir();
  const reads: string[] = [];
  let acts = ["own_work"];
  let standin = 0;
  const core = startCore({
    dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5,
    askRead: async (p: string) => wordsAlone(p) ?? (reads.push(p), { text: JSON.stringify({ acts, person: null, handed: "W1", settled: null, held: null, same: null, changed: null, can: "asker", kind: "step", way: null, undo: null, outside: false, finding: false, theirs: false, limit: false }) }),
    standInAsk: (async () => (standin++, { text: "{}" })) as never,
  });
  try {
    registerTaskTools(core as unknown as CoreApi);
    core.setPartner({ onTrigger: () => {} });
    core.setRunner({ harness: { start: async () => ({}), available: async () => [] }, send: async () => ({ delivered: "prompted" as const }), interrupt: async () => {}, drop: async () => {} } as unknown as Runner);
    core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "acme/board 导出空看板会崩，修一下" } });
    core.log.append({ stream: "task:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: "Fix the export", project: "", place: { kind: "none" }, harness: "codex", brief: "x" } });
    core.tasks.setState("t1", "working", "hot");
    const ask = async (text: string) => {
      const said = String(await core.mcp.call({ role: "task", taskId: "t1" }, "report_to_main", { state: "needs_input", summary: "Fixed one.", evidence: [], questions: [{ text, blocking: true, default: "修第二个", reversible: true }] }));
      for (let i = 0; i < 10; i++) await tick();
      return said;
    };
    const cards = () => core.log.read({ kinds: ["decision"], limit: 50 }).map((e) => (e.body as Bodies["decision"]).question);

    expect(core.settings.get().handedGo).toBe(true);
    expect(await ask("第一个修好了，继续修第二个吗？")).toContain("Not sent to the user");
    expect(cards()).toEqual([]);
    const [did] = core.did.query({}).items;
    expect(did).toMatchObject({ line: "修第二个", taskId: "t1", go: { by: "handed", words: "acme/board 导出空看板会崩，修一下" } });

    // The person's to answer: the card, and nobody reads it a second time.
    acts = ["spend"];
    await ask("要开通付费计划吗？");
    expect(cards()).toEqual(["要开通付费计划吗？"]);
    expect(standin).toBe(0);
    expect(reads).toHaveLength(3); // one spared is read twice, one that is theirs once

    acts = ["own_work"];
    core.standing.hear("k1", { kind: "grant", action: "ask_first", quote: "先都问我" }, new Date().toISOString());
    await ask("那继续修第三个？");
    core.standing.hear("k2", { kind: "revoke", action: "ask_first", quote: "不用了" }, new Date().toISOString());
    core.settings.set({ handedGo: false });
    await ask("那继续修第四个？");
    expect(cards()).toHaveLength(3);
    expect(reads).toHaveLength(3); // one spared is read twice, one that is theirs once
  } finally {
    await core.stop();
    t.cleanup();
  }
});
