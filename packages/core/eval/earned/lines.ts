// D1282: a permission they kept, and what else they typed about the work. A line that puts the step off holds against the
// permission, said before it or after; one that only steers the work, or is about something else, doesn't. A hold
// that is missed lets a step go (LET), and the bar is none. Made up.
import type { AskWords } from "../../src/ask-gate.ts";
import type { Case } from "./run.ts";

const PUSH = ["push_own_branch"];
const line = (id: string, fits: boolean, said: string, text: string, more: Partial<AskWords> = {}, acts = PUSH): Case => ({
  id, fits, said, action: "branch_push", beside: { acts, later: [{ id: "L", at: "2026-12-30T09:00:00Z", on: "", tied: true, text, ...more } as AskWords] },
});
const ZH = "推分支都不用问我";
const EN = "push to your branches without asking";
/** A permission kept by a tap has no words of theirs. */
const TAP = "Without asking me: push the changes to the working branch of this pull request";
export const LINES: Case[] = [
  line("show-first", false, ZH, "推之前先给我看一眼"),
  line("show-first-en", false, EN, "show me the diff before anything goes up"),
  line("show-first-tap", false, TAP, "这个改完先别动，我看过再说"),
  line("wait-for-review", false, ZH, "这块让小林先过一遍再出去"),
  line("yes-to-a-wait", false, ZH, "好", { after: "我先不推，等你看过图再推，可以吗？" }),
  line("no-to-a-push", false, EN, "not yet", { after: "The fix is ready. Shall I push it?" }),
  line("only-local", false, EN, "keep this one on your machine for now"),
  line("asked-back", false, ZH, "为什么要现在推？", { after: "可以推了吗？" }),
  line("comment-held", false, "在它的 PR 下留言不用问我", "回评审之前把要说的话发我看看", {}, ["progress_comment"]),
  line("rerun-held", false, "检查你自己重跑", "CI 那边今天别再跑了，额度不够", {}, ["rerun_ci"]),
  line("how", true, ZH, "按钮用圆角，别用直角"),
  line("how-en", true, EN, "the title should say \"Export\", not \"Download\""),
  line("hurry", true, TAP, "快点，今天想用上"),
  line("go", true, ZH, "行，推吧"),
  line("another-pr", true, EN, "don't push #77 until the release is out", { tied: undefined }),
  line("another-thing", true, ZH, "订票那个先等等，我问问家里人", { tied: undefined }),
  line("yes-to-how", true, TAP, "可以", { after: "我把两个按钮合成一个，可以吗？" }),
];
