// D1302: which of the person's kept permissions (D413, D499, D596) holds for the step a task's question names, and the
// acts it lets go there. Code's half only: what the question really asks for is read (ask-gate.ts) and held against it.
// A task that carries outside words (D780) has one only for its own branch, its pull request and that one's comments and
// checks, and only where its goal is the person's own typed words, in a repository those words name.
import { STANDING_COVERS, beyondStanding, namesAnotherAct, type Bodies, type StandingAction } from "@ducter/protocol";
import type { KeptGo } from "./ask-gate.ts";
import { githubNames, type Goals } from "./goals.ts";
import type { StandingStore } from "./standing.ts";

const ACTS: Partial<Record<StandingAction, string>> = { branch_push: "push_own_branch", pr_open: "open_pr", ci_rerun: "rerun_ci", pr_comment: "progress_comment", issue_comment: "progress_comment" };
const MARKED_STEPS = new Set<StandingAction>(["branch_push", "pr_open", "ci_rerun", "pr_comment"]);
/** Somebody else's wish stands right in these: their message in a chat, one passed on, one shared in. */
const OTHERS_ASK = new Set(["chat", "forwarded", "shared"]);

export function createKeptGoes(o: {
  standing: Pick<StandingStore, "covers">;
  goals: Pick<Goals, "scopes" | "words">;
  /** The outside words a task carries now. */
  from: (taskId: string) => readonly string[];
  whereOf: (taskId: string) => { owner?: string; repo?: string };
  /** The same as a step's name alone goes by: only from its clone, or a pull request of its own. */
  plainAt?: (taskId: string) => { owner?: string; repo?: string };
  /** Its own pull requests, `owner/repo#n`. */
  owned: (taskId: string) => readonly string[];
}) {
  /** The repository a marked task's step is for, when the person's own goal reaches it. */
  const inTheirGoal = (taskId: string, q: Bodies["report"]["questions"][number]): string | undefined => {
    const push = q.step === "branch_push" || q.step === "pr_open";
    const named = githubNames(`${q.text}\n${q.default ?? ""}`).repos;
    // Where a push goes is read by Ducter, never taken from the question; a first push may make a main branch.
    const repo = (push ? (q.first ? undefined : q.to) : (named[0] ?? o.whereOf(taskId).repo))?.toLowerCase();
    if (!repo || named.some((r) => r !== repo)) return undefined;
    const items = githubNames(`${q.text}\n${q.default ?? ""}`).items;
    const theirs = o.goals.scopes(taskId).some(({ goal, item }) => {
      // Typed by them, naming this repository: a Go to take somebody's work, or where that work happened to open, is no such word.
      if ("auto" in goal.root || !goal.repos.includes(repo)) return false;
      // One that came with a hand-over of one thing is for that thing.
      if (item && (!items.length || items.some((x) => x !== item))) return false;
      const words = o.goals.words(goal);
      return words.length === ("said" in goal.root ? goal.root.said.length : 1) && words.every((w) => !!w.text.trim());
    });
    return theirs ? repo : undefined;
  };
  return (taskId: string, q: Bodies["report"]["questions"][number]): KeptGo[] => {
    const step = q.step as StandingAction | undefined;
    if (!step || !ACTS[step] || beyondStanding(q.text, q.default)) return [];
    const from = o.from(taskId);
    let at = o.whereOf(taskId);
    if (from.length) {
      if (!MARKED_STEPS.has(step) || from.some((k) => OTHERS_ASK.has(k))) return [];
      const repo = inTheirGoal(taskId, q);
      if (!repo) return [];
      at = { owner: repo.split("/")[0]!, repo };
    }
    const s = o.standing.covers(step, { taskId, ...at });
    if (!s) return [];
    // What code lets go by the step's name alone, as it did before any reading: a card where nobody reads in time.
    const plain = !from.length && !!o.standing.covers(step, { taskId, ...(o.plainAt ?? o.whereOf)(taskId) });
    if (!plain && namesAnotherAct(q.text, q.default)) return [];
    // A comment on a pull request: on the task's own, never on somebody else's.
    const only = step === "pr_comment" ? o.owned(taskId).map((x) => x.toLowerCase()) : undefined;
    if (only && !only.length) return plain ? [{ id: `rule:${s.id}`, acts: [], plain }] : [];
    return [{ ...(plain ? { plain } : {}), id: `rule:${s.id}`, acts: [s.action, ...(STANDING_COVERS[s.action] ?? [])].flatMap((a) => ACTS[a] ?? []), ...(only ? { only } : {}), ...(at.repo ? { repo: at.repo } : {}) }];
  };
}
