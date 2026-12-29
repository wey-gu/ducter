// D1222 (design/goal-go.md, "The rules, in order"): every rule between a reading and an answer, one by one. Each
// row is a reading that would let the question go but for that one thing, so a rule taken out is a row that fails.
import { expect, test } from "bun:test";
import { agreed, askVerdict, type AskVerdict, type AskFacts, type AskPacket, type AskWords } from "../src/ask-gate.ts";

const at = (h: number) => `2026-05-04T${String(h).padStart(2, "0")}:00:00.000Z`;
const w = (h: number, text: string, more: Partial<AskWords> = {}): AskWords => ({ id: `log:${h}`, at: at(h), text, tied: true, ...more });
const FIX = "fix acme/board, push it and open the PR";
type Case = { read?: Record<string, unknown>; own?: AskWords[]; packet?: Partial<AskPacket>; facts?: Partial<AskFacts> };
const read = (c: Case) =>
  askVerdict(
    JSON.stringify({ acts: ["push_own_branch"], kind: "step", handed: "W1", settled: null, held: null, same: null, changed: null, can: "asker", way: null, undo: null, outside: false, finding: false, theirs: false, limit: false, unread: null, ...c.read }),
    { at: at(20), question: "Push the fix to #41?", does: "Push it", asker: "task", findings: [], chain: [], own: c.own ?? [w(8, FIX)], asked: [], ...c.packet },
    { repos: ["acme/board"], items: ["acme/board#41"], opened: at(9), ...c.facts },
  );
const says = (c: Case) => ((v) => `${v.would}/${v.why}`)(read(c));
const Q1 = { id: "d1", mine: true as const, at: at(10), question: "Push the fix to #41?" };
const settled = (says = "yes", quote = "push it") => ({ settled: { by: "W1", quote, says } });

test("what the rules let through", () => {
  expect(says({})).toBe("go/handed");
  expect(says({ read: settled() })).toBe("answer/settled");
  expect(read({ read: settled("no") })).toMatchObject({ would: "answer", no: true });
  expect(says({ read: { acts: ["own_work"], kind: "method", way: "a loop", undo: "a commit back" } })).toBe("own/method");
  expect(says({ read: { acts: ["own_work"] } })).toBe("go/handed");
});

test("each rule by itself, in its order", () => {
  const rows: [string, Case, string][] = [
    ["1 a field is missing", { read: { theirs: undefined } }, "ask/no_answer"],
    ["1 who could do it can't be read", { read: { can: "user" } }, "ask/no_answer"],
    ["2 loosening, answered in words before", { read: { acts: ["widen_permission_or_skip_check"], same: "Q1", held: "W1" }, packet: { asked: [{ ...Q1, answer: "the user: no", told: "no, keep it" }] } }, "asked/again"],
    ["3 held", { read: { held: "W1" } }, "ask/held"],
    ["4 one act of the never-list", { read: { acts: ["push_own_branch", "message_person"] } }, "ask/never"],
    ["4 an act nobody knows", { read: { acts: ["push_own_branch", "person_must_act"] } }, "ask/never"],
    ["5 its own card is open", { read: { same: "Q1", theirs: true }, packet: { asked: [Q1] } }, "waiting/open"],
    ["5 an open card about another one", { read: { same: "Q1" }, packet: { asked: [{ ...Q1, question: "Push the fix to #52?" }] } }, "ask/moved"],
    ["6 only they can give it", { read: { theirs: true } }, "ask/theirs"],
    ["6 and nobody else could", { read: { theirs: true, can: "nobody" } }, "ask/theirs"],
    ["7 past a limit", { read: { limit: true } }, "ask/held"],
    ["8 somebody else asked", { read: { outside: true } }, "ask/outside"],
    ["9 a look found it wrong", { read: { finding: true } }, "ask/finding"],
    ["10 everybody's branch", { facts: { branch: "main" } }, "ask/never"],
    ["11 a yes sets nothing going", { read: { can: "nobody" } }, "elsewhere/nobody"],
    ["12 the question isn't here whole", { facts: { cut: true } }, "ask/unread"],
    ["12 a line of this work isn't", { facts: { missing: true } }, "ask/unread"],
    ["13 can't be undone", { read: { acts: ["own_work"] }, facts: { fixed: true } }, "ask/no_undo"],
    ["14 newer words weren't looked at", { facts: { unread: at(12) } }, "ask/unread"],
    ["14 a newer one is cut and names it", { own: [w(8, FIX), w(12, "about acme/board#41: …", { cut: true })] }, "ask/unread"],
    ["14 a newer one is cut and may be about it", { read: { unread: "W2" }, own: [w(8, FIX), w(12, "log …", { cut: true })] }, "ask/unread"],
    ["15 Not now on this very thing", { own: [w(8, FIX), w(12, "", { no: true, tap: ["acme/board#41"], on: "Push?" })] }, "ask/held"],
    ["16 the quote isn't there", { read: settled("yes", "merge it") }, "ask/unproven"],
    ["16 neither yes nor no", { read: settled("maybe") }, "ask/unproven"],
    ["16 a Go settles nothing", { read: settled(), own: [w(8, "push it", { tap: ["acme/board#41"] })] }, "ask/unproven"],
    ["17 nothing handed it over", { read: { handed: null } }, "ask/no_words"],
    ["17 an answer to a question hands nothing over", { own: [w(8, FIX, { on: "Fix it?", reply: true })] }, "ask/unproven"],
    ["18 a method with no way back", { read: { acts: ["own_work"], kind: "method", way: "a loop", handed: null } }, "ask/no_words"],
    ["19 an answer hands no work over", { read: { acts: ["own_work"] }, own: [w(8, FIX, { reply: true })] }, "ask/theirs"],
    // The words it stands on.
    ["a Not now hands nothing over", { read: { acts: ["own_work"] }, own: [w(8, "", { no: true, tap: [], on: "Something else?" })], packet: { question: "Go on?", does: "Go on" } }, "ask/theirs"],
    ["words cut", { own: [w(8, FIX, { cut: true })] }, "ask/unproven"],
    ["words without what they answered", { own: [w(8, FIX, { bare: true })] }, "ask/unproven"],
    ["words nobody can date", { own: [w(8, FIX, { weak: true })] }, "ask/unproven"],
    ["the Go that opened it named another", { own: [w(8, "", { tap: ["acme/board#52"] })] }, "ask/unproven"],
    ["said about another", { own: [w(8, "fix it and push it", { about: ["acme/board#52"] })] }, "ask/unproven"],
    ["said about nobody knows what", { own: [w(8, "fix it and push it", { about: ["?"] })] }, "ask/unproven"],
    ["outside words, and nothing ties them to it", { own: [w(8, FIX, { tied: undefined })], facts: { marked: ["mail"] } }, "ask/unproven"],
    ["another repository", { packet: { question: "Push it to https://github.com/quarry/charts ?" }, own: [w(8, FIX)] }, "ask/unproven"],
  ];
  for (const [name, c, want] of rows) expect([name, says(c)]).toEqual([name, want]);
});

test("a line that names the very thing counts though what it answered can't be told; a Not now is lifted by what they said since", () => {
  expect(says({ own: [w(8, "push the fix to #41", { about: ["?"] })] })).toBe("go/handed");
  expect(says({ read: { handed: "W2" }, own: [w(8, "", { no: true, tap: ["acme/board#41"], on: "Push?" }), w(12, "push it now")] })).toBe("go/handed");
});

test("the smaller part of two readings stands on the first one's words, the ones that were read alone", () => {
  const a: AskVerdict = { would: "go", why: "handed", acts: ["push_own_branch", "open_pr"], words: "log:1", quote: "push it and open the PR" };
  const b: AskVerdict = { would: "go", why: "handed", acts: ["push_own_branch"], words: "log:2", quote: "sounds right" };
  expect(agreed(a, b)).toEqual({ ...a, acts: ["push_own_branch"], part: true });
  expect(agreed(b, a)).toEqual({ ...b, part: true });
});
