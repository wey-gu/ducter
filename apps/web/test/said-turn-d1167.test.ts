// D1167: an answer is a turn of the conversation. The side says whose words they are, so no caption;
// what was typed is shown whole; what the person didn't say never stands on their side.
import { expect, test } from "bun:test";
import { strings } from "../src/i18n.ts";
import { A } from "../src/app.ts";
import { phraseBreaks } from "../src/phrases.ts";
import { SaidTurn, saidTurn } from "../src/views.tsx";

const LONG = "先别 rebase。CI 配置那两处冲突我昨天在 fix-ci 上手改过，先把我改的那版和 main 的对一下，再 rebase。\n\n改完告诉我。";
const card = (resolved: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ({ decisionId: "d1", question: "Rebase it?", goLabel: "Apply the file", defaultOption: "go", reversible: true, ...extra, resolved: { decisionId: "d1", ...resolved } }) as never;

test("typed words are the person's own message, whole; a tap is its button's words", () => {
  A.L = strings("zh");
  expect(saidTurn(card({ option: "reply", text: LONG, by: "user" }))).toEqual({ words: LONG, typed: true, line: "" });
  expect(saidTurn(card({ option: "hold", by: "user" }))).toEqual({ words: "先不用", typed: false, line: "" });
  A.L = strings("en");
  expect(saidTurn(card({ option: "go", by: "user" }))).toEqual({ words: "Apply the file", typed: false, line: "" });
});

test("what the person didn't say is the partner's line, with no words on their side", () => {
  A.L = strings("en");
  for (const by of ["ended", "default", "said"]) {
    const s = saidTurn(card({ option: "go", by }));
    expect(s.words).toBe("");
    expect(s.line).not.toBe("");
    expect(s.line).not.toContain("You said:");
  }
});

test("what a Go also did, and Always, is said after it on the partner's side", () => {
  A.L = strings("en");
  expect(saidTurn(card({ option: "go", by: "user" }, { afterGo: "Your yes is recorded for the gate." })).line).toBe("Your yes is recorded for the gate.");
  expect(saidTurn(card({ option: "go", by: "user", always: true })).line).toBe("This kind goes without asking now");
});

test("a message's Chinese may break between any two words; a label's short run stays whole", () => {
  const s = "作者这周刚发的";
  expect(phraseBreaks(s, true).split("\u200b").length).toBeGreaterThan(phraseBreaks(s).split("\u200b").length);
  expect(phraseBreaks("和我们现在的做法比一比", true)).not.toMatch(/现\u200b在|我\u200b们|做\u200b法/);
});

test("typed words show while they are on their way, and never twice when they are a message already", () => {
  A.L = strings("en");
  const sent = { ...(card({}) as object), resolved: undefined, pending: "reply", pendingText: "Rebase it on main" } as never;
  expect(saidTurn(sent)).toEqual({ words: "Rebase it on main", typed: true, line: "" });
  expect(SaidTurn({ d: card({ option: "reply", text: "Do it", by: "user", msgSeq: 8 }) })).toBeNull();
});
