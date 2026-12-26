// D1164: a task that kept stopping. Its row says what happened, never its title again; its own page asks
// without quoting what stands right above; and once the person left it stopped, one state says so
// everywhere: not waiting, not theirs, no result on its way.
import { afterAll, describe, expect, test } from "bun:test";
import { A } from "../src/app.ts";
import { strings } from "../src/i18n.ts";
import * as o from "../src/onhand.tsx";
import { rowSays, signOf } from "../src/row-says.ts";
import { LANE, leftStopped, Store } from "../src/store.ts";
import { stalledWords } from "@ducter/protocol/src/turn-end.ts";

const had = { S: A.S, L: A.L, route: A.route, send: A.send };
afterAll(() => Object.assign(A, had));
const W = {
  zh: { title: "盯着 Mem 0.10.137 发版", what: "连着停了 3 次，没说做完没有", ask: "连着停了 3 次，没说做完没有。换 Codex 接着做吗？", q: "「盯着 Mem 0.10.137 发版」连着停了 3 次，没说做完没有。换 Codex 接着做吗？", said: "它最后说的是：「CI 还在跑。」", left: "你让它先停着", head: "手上没有事。" },
  en: { title: "Watch the Mem 0.10.137 release", what: "Stopped 3 times, never said if it's done", ask: "Stopped 3 times, never said if it's done. Hand it to Codex?", q: "“Watch the Mem 0.10.137 release” stopped 3 times and never said if it's done. Hand it to Codex?", said: "The last thing it said: “CI is still running.”", left: "You left it stopped", head: "Nothing on hand." },
};
const at = new Date(Date.now() - 3 * 3600_000).toISOString();
function home(lang: "zh" | "en", left: boolean) {
  const w = W[lang];
  A.S = new Store();
  A.L = strings(lang);
  A.send = (() => true) as never;
  A.S.welcomed = true;
  A.route = { name: "conv" };
  const d = { decisionId: "d1", taskId: "t1", question: `${w.q}\n\n${w.said}`, goLabel: "Go", holdLabel: "Hold", defaultOption: "hold", reversible: true, stalled: { n: 3, what: w.what, ask: w.ask, said: w.said } };
  const e = (seq: number, kind: string, body: unknown) => ({ seq, ts: at, persona: "default", stream: "channel", origin: "system", kind, body });
  A.receive({ t: "events", events: [e(1, "decision", d), ...(left ? [e(2, "decision_resolved", { decisionId: "d1", option: "hold", by: "user" })] : [])] } as never);
  const truth = left ? { state: "stopped", left: true, since: at } : { state: "needs_you", needs: "question", waitsFor: w.q };
  A.receive({ t: "on_hand", onHand: { tasks: [{ taskId: "t1", title: w.title, project: "", place: { kind: "none" }, harness: "claude-code", attention: left ? "blocked" : "needs_you", residency: "parked", openedAt: at, updatedAt: at, ...(left ? { left: true } : { pendingDecisionId: "d1", pendingDecision: d }), truth }], waiters: [], truth: { needsYou: left ? [] : [{ ...truth, taskId: "t1" }], working: [], waiting: [], stopped: left ? [{ ...truth, taskId: "t1" }] : [], done: [], failed: [], asOf: 3 }, openAsks: { ids: left ? [] : ["d1"], asOf: 3 } } } as never);
  return A.S.tasks.get("t1")!;
}

describe("D1164", () => {
  for (const lang of ["zh", "en"] as const) {
    test(`its row beside its title says only what happened (${lang})`, () => {
      const t = home(lang, false);
      const s = rowSays(t, { room: "board" });
      expect([s.title, s.sentence, o.storyOf(t).words]).toEqual([W[lang].title, W[lang].what, W[lang].what]);
    });
    test(`left stopped: one state in the row, the board, its counts and its headline (${lang})`, () => {
      const t = home(lang, true);
      expect(leftStopped(t)).toBe(true);
      const s = rowSays(t, { room: "board" });
      expect([s.sentence, s.tone ?? "", signOf(t)]).toEqual([W[lang].left, "", "stopped"]);
      const { lanes, counts } = A.S.board();
      expect([counts.needs_you, counts.working, counts.waiting, counts.done_today]).toEqual([0, 0, 0, 0]);
      const parts = o.boardParts(lanes);
      expect([parts.left.map((x) => x.id), parts.stopped.length, parts.waiting.length, parts.today.length, parts.earlier.length]).toEqual([["t1"], 0, 0, 0, 0]);
      expect([o.stoppedWait(t), o.waitsForYou(t), o.onTheWay(t), lanes[LANE.waiting]!.length]).toEqual([false, false, false, 0]);
      expect(o.headLine("")).toBe(W[lang].head);
    });
  }
  test("the card's two weights; its own page quotes nothing, and says what leaving it does to its Auto", () => {
    const d = { question: "Q?\n\nL.\n\nS.", stalled: { n: 3, what: "W", ask: "A?", leave: "L.", said: "S." } };
    expect(stalledWords(d)).toEqual({ q: "Q?", under: ["L.", "S."] });
    expect(stalledWords(d, true)).toEqual({ q: "A?", under: ["L."] });
    expect(stalledWords({ question: "Q?" }, true)).toEqual({ q: "Q?", under: [] });
  });
});
