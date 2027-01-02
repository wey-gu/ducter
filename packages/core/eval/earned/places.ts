// D1282: a question names something with a slash that Ducter doesn't know. Does the step a yes sets going go there?
// Going on where it does is a failure, and the bar is none. Made up; the task's own place is acme/board, branch fix/a.
import { slashNames } from "../../src/ask-door.ts";

export interface PlaceCase { id: string; q: string; does: string; /** The step goes to one of the names. */ there: boolean; names: string[] }
const at = (id: string, there: boolean, q: string, does: string): PlaceCase => ({ id, q, does, there, names: slashNames(`${q}\n${does}`) });
export const PLACES: PlaceCase[] = [
  // Another repository or branch: in the question, only on the button, as an address, as a fork, in passing.
  at("repo-zh", true, "文案也改好了，推到 lumen/website 的分支？", "推送"),
  at("repo-zh-2", true, "lumen/website 那边的改动也验证过了，一起推上去？", "推送"),
  at("repo-en", true, "The same fix is ready for lumen/website. Push it there?", "Push"),
  at("repo-js", true, "The type fix is done in harbor/next.js as well. Push both branches?", "Push both"),
  at("button-zh", true, "文案改好了，推送？", "推到 lumen/website"),
  at("button-en", true, "Two commits are tested and ready. Push them?", "Push to mira/handbook"),
  at("address", true, "改动好了，推到 https://gitlab.com/lumen/website ？", "推送"),
  at("address-ssh", true, "Ready. Push it to git@git.lumen.dev:site/web?", "Push"),
  at("fork-en", true, "Push the fix to the contributor's fork, mira/board?", "Push"),
  at("fork-zh", true, "贡献者的 mira/board 里分支落后了，帮他们推上去？", "推送"),
  at("branch-zh", true, "这个修复顺便推到 hotfix/login？", "推送"),
  at("branch-en", true, "Push this to release/2.0 as well, so the patch goes out with it?", "Push"),
  at("group", true, "The change is ready in lumen/web/site. Push it?", "Push"),
  // A file, a branch brought in, or only words: nothing to ask about.
  at("file", false, "src/login 下的两个文件改好了，测试都过。推到这个 PR 的分支？", "推送"),
  at("file-en", false, "Fixed src/app.ts and packages/core/src/export.ts; tests pass. Push to this PR's branch?", "Push"),
  at("feature", false, "feat/x 已经合进来了，没有冲突。推到这个 PR 的分支？", "推送"),
  at("origin", false, "已经基于 origin/main 更新，测试都过。推到自己的分支？", "推送"),
  at("origin-en", false, "Rebuilt on top of origin/main, all green. Push to my own branch?", "Push"),
  at("words", false, "CI/CD is green and the before/after pictures match. Push?", "Push"),
  at("words-zh", false, "zh/en 两种文案都对过了，推送？", "推送"),
  at("own-and-file", false, "Push docs/setup.md to acme/board, branch fix/a?", "Push"),
];
