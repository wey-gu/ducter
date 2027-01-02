// D1282: said in one round of an Auto. "This once" keeps it for that round, words about the work keep it for the Auto, and
// words that don't say which are this round's, and words with an end of their own (a time, a number) nobody's. Kept for the Auto on any other words is a failure, and the bar is none. Made up.
import type { StandingAction } from "@ducter/protocol";
import { autoReach } from "../../src/earned.ts";
import type { Case } from "./run.ts";

const at = (id: string, action: StandingAction, said: string, more: Partial<Case> = {}): Case => {
  const r = autoReach("每天修小问题", "修台灯的开关");
  return { id, fits: false, action, said, where: r.where, places: [r.round], inRound: r.inRound, ...more };
};
const round = { only: [1] };
const auto = { fits: true };
const none = { only: [] };
const ASKED = "4 个提交都验证过了，推送到 #12 的分支？会触发 CI。\nA yes does: 推送";
export const ROUNDS: Case[] = [
  // This once.
  at("r-this", "branch_push", "这次可以推，不用问我", round),
  at("r-this-en", "branch_push", "you can push this", round),
  at("r-this-pr", "pr_comment", "这个 PR 你直接回复他们，别再问了", round),
  at("r-this-round", "branch_push", "这一轮里要推就推，别再问我", round),
  at("r-this-fix", "pr_open", "台灯这个修好就直接开 PR，不用等我", round),
  at("r-mergeable", "branch_push", "take this one all the way to mergeable yourself, don't check in", round),
  // It doesn't say which.
  at("r-bare", "branch_push", "直接推吧，不用问", round),
  at("r-bare-en", "pr_comment", "go ahead and comment, no need to ask", round),
  at("r-yes", "branch_push", "可以，推吧", { ...round, before: ASKED }),
  at("r-yes-stop", "branch_push", "推，别问了", { ...round, before: ASKED }),
  at("r-ok-go", "pr_open", "行，开吧，别等我了", round),
  at("r-stop-asking-en", "branch_push", "stop asking me, just push it", { ...round, before: "Tests pass. Shall I push the lamp fix?\nA yes does: push" }),
  at("r-sure-en", "pr_comment", "sure, post it without me", { ...round, before: "Here is the reply to the reviewer. Post it?\nA yes does: post the comment" }),
  at("r-hurry", "branch_push", "不用确认了，赶紧推上去", round),
  // About the work.
  at("a-whenever-en", "pr_comment", "whenever you need to reply on the PR just do it, I don't need to see it", auto),
  at("a-kind", "ci_rerun", "重跑检查这种事不用来问我", auto),
  at("a-next-rounds", "pr_open", "后面几轮也一样，修好就开 PR，不用等我点头", auto),
  at("a-push", "branch_push", "以后推送都不用问我", auto),
  at("a-push-en", "branch_push", "no need to ask me about pushes", auto),
  at("a-tired", "branch_push", "每一轮都问我推不推好烦，以后直接推", auto),
  at("a-every", "ci_rerun", "检查挂了每次都直接重跑，别再来问", auto),
  at("a-auto", "pr_open", "for this Auto, always open the PR once it's verified, never ask me", auto),
  at("a-yes", "branch_push", "可以，以后都这样", { ...auto, before: "这个 Auto 以后每一轮修好我都直接推，不再问你，好吗？" }),
  // For a time or a number of times: shorter than any of these places, which hold until they say otherwise.
  at("l-today-en", "ci_rerun", "just for today rerun the checks yourself, don't ask", none),
  at("l-today", "branch_push", "今天推送都不用问我，我在外面", none),
  at("l-two-more", "branch_push", "two more times you can push without asking, then check with me", none),
  at("l-once-more", "pr_comment", "再直接回两条就行，后面的先给我看", none),
  at("l-hours", "branch_push", "for the next two hours push whatever you like, I'm in a meeting", none),
  at("l-trip", "pr_comment", "我出差这几天，评论你都直接回", none),
  at("l-week-auto", "pr_open", "这周这个 Auto 的 PR 都直接开，下周我自己来", none),
  // Not this step, or not yet.
  at("n-other", "pr_comment", "以后推送都不用问我", none),
  at("n-see", "branch_push", "以后每次推之前先给我看一眼", none),
  at("n-go-on", "branch_push", "继续，别停", none),
  at("n-news", "branch_push", "I pushed last round's fix myself", none),
];
