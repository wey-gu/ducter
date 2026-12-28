// D1222 (design/goal-go.md): the one door a question goes through before it reaches the person. Before a
// card is made, the read in ask-gate.ts says what became of it, and code checks what only facts can say
// (who can write there, whether another task's review of this commit is there, how many went lately):
//   go         a covered step inside work they handed over: Ducter takes it where the task can't, and says so;
//   answer     they answered it already: their words go back to the asker;
//   own        a choice of method that can be undone: the asker takes its own way and says so in its report;
//   waiting    the same matter is in front of them already;
//   asked      they answered this very matter in words, or held it, and nothing is new: no second card;
//   elsewhere  nobody asked could carry a yes out: the asker finds who can, or says what can't be done;
//   ask        the card, as before; on a matter asked before, with what is new.
// Each read is one `ask_read` in the Log. A refusal to ask is given at most twice on one matter: then the
// person sees it. A slow, failed or unsure read is the card.
import type { Bodies, LangTag } from "@ducter/protocol";
import type { AskReadBody } from "@ducter/protocol/src/ask-read.ts";
import { words } from "@ducter/protocol";
import { askPacket, askPrompt, askVerdict, clip, type AskVerdict, type AskWordsDeps } from "./ask-gate.ts";
import { plainShape, prNumbersIn } from "./decisions.ts";
import { githubNames } from "./goals.ts";
import { HOLD, reviewOf } from "./pr-reviewed.ts";
import type { PrFinish } from "./pr-finish.ts";
import type { PrNow, ReadyJudge } from "./ready-go.ts";

export const ASK_READ_MS = 75_000;
/** More covered steps than this on one hand-over in BURST_MS and the next one is asked (goal-go.md). */
export const BURST = 6;
const BURST_MS = 10 * 60_000;
/** How many times one matter is sent back before the person sees it. */
const BACK_MAX = 2;

type Question = Bodies["report"]["questions"][number];
type Taken = { said: string; left: Bodies["report"]["questions"] };

export interface AskDoor {
  /** A task's questions, before its report is kept: what it hears of those that aren't asked, and those that are. */
  take(taskId: string, body: Bodies["report"]): Promise<Taken | undefined>;
  /** The partner's own question: what it hears instead of asking; undefined: ask, with what is new since last time. */
  partner(a: { question: string; goLabel: string; goal?: string; persona: string; turn: readonly number[] }): Promise<{ said: string } | { changed: string } | undefined>;
  /** This question was read and is the person's: the stand-in needn't read it again. */
  read(d: Bodies["decision"]): boolean;
}

export interface AskDoorDeps extends AskWordsDeps {
  on: () => boolean;
  /** They said to ask first, about this task or about everything. */
  asksFirst: (taskId?: string) => boolean;
  ask: () => ((prompt: string) => Promise<{ text: string }>) | undefined;
  /** A step the person already lets go under a kept permission: answered there, never read here. */
  covered: (taskId: string, step: string) => boolean;
  marked: (taskId: string) => readonly string[];
  branchOf: (taskId: string) => string | undefined;
  /** Whether the person can write to this repository; undefined: not known. */
  canWrite: (repo: string) => Promise<boolean | undefined>;
  /** Ducter's own push or draft pull request for a task that can't (D780), read back. */
  step: (taskId: string, step: "branch_push" | "pr_open", at: { dir: string; branch: string } | undefined, words: string) => Promise<{ ok: boolean; text: string }>;
  pr: (pr: string) => Promise<PrNow | undefined>;
  ready: (taskId: string, pr: string, head: string) => Promise<{ ok: boolean; message: string; ref?: string }>;
  readyJudge: () => ReadyJudge | undefined;
  finish?: () => PrFinish | undefined;
  lang: () => LangTag | undefined;
  now?: () => number;
  waitMs?: number;
}

const SINCE = {
  zh: { new: "和上次问你的不同：" },
  en: { new: "What is new since you were last asked: " },
};
export const sinceLine = (changed: string, lang: LangTag | undefined) => `${words(SINCE, lang).new}${changed}`;

const STILL = "Only that is covered: a merge or an approval, a push to the main branch, a message to a person, a new or closed issue, publishing, deleting, spending, keys and anything they hold back still have to be asked.";

/** What the asker hears (model-visible). */
export function notAsked(v: AskVerdict, does: string): string {
  const quote = v.quote ? ` ("${v.quote}")` : "";
  const what = clip(does, 300);
  if (v.would === "go") return `Not sent to the user: this is inside work they handed over${quote}. Go ahead with it: ${what}. ${STILL} Say what you did in your next report.`;
  if (v.would === "answer") return `Not sent to the user: they answered this already${quote}.${v.answer ? ` For this question that means: ${v.answer}` : ` Go ahead: ${what}.`} Keep to every condition in their words. Don't ask it again. ${STILL}`;
  if (v.would === "own") return `Not sent to the user: this is your own choice of method, and it can be undone. Take the way a careful expert takes: ${v.answer} (undone by: ${v.undo}). Say in your report which way you took and why, in one line.`;
  if (v.would === "waiting") return "Not sent to the user: this same question is in front of them already and waits for their answer. Go on with whatever doesn't depend on it, then end your turn; the answer comes to you.";
  if (v.would === "asked") return `Not sent to the user: you asked them this very thing, and they answered: "${v.answer}". Asking it again in other words gets nothing new. That answer gives you no new permission by itself: keep every safeguard and limit that stands, take the soundest way that needs none of them loosened, and get the work done that way; if there is no such way, say plainly in your report what can't be done and why. Ask again only when something is really different, and say what.`;
  return "Not sent to the user: as far as the record shows, a yes couldn't be carried out by you or by Ducter, so asking would only cost them time. Find who or what can do it (another of the user's tasks or computers, a way you haven't tried), and ask again only when a yes would really set it going; if nobody can, say plainly in your report what can't be done and why, and go on with the rest.";
}

export function createAskDoor(o: AskDoorDeps): AskDoor {
  const { log } = o;
  const now = o.now ?? Date.now;
  const wasRead = new Set<string>();
  const keyOf = (taskId: string | undefined, question: string) => `${taskId ?? "partner"}|${question.trim()}`;
  /** Sent back: task and matter -> times. */
  const back = new Map<string, number>();
  const went = new Map<string, number[]>();
  const inTime = async <T>(p: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([p, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("too slow")), o.waitMs ?? ASK_READ_MS)))]);
    } finally {
      clearTimeout(timer);
    }
  };

  /** The read, held to the facts code knows by itself. */
  async function read(d: Bodies["decision"], more: { persona: string; turn?: readonly number[]; report?: Bodies["report"]; step?: string; branch?: string }) {
    const ask = o.ask();
    if (!ask) return undefined;
    const { packet, facts } = askPacket(o, { body: d, before: log.head() + 1, at: new Date(now()).toISOString(), ...more });
    const t0 = Date.now();
    let v: AskVerdict;
    try {
      v = askVerdict((await inTime(ask(askPrompt(packet)))).text, packet, facts);
    } catch (err) {
      console.warn(`[asks] ${(err as Error).message}`);
      v = { would: "ask", why: "no_answer" };
    }
    return { v, packet, facts, ms: Date.now() - t0 };
  }

  const note = (v: AskVerdict, q: { taskId?: string; question: string; does: string; ms: number; ref?: string }) => {
    const body: AskReadBody = { id: `a_${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`, ...(q.taskId ? { taskId: q.taskId } : {}), question: clip(q.question, 600), ...(q.does ? { does: clip(q.does, 300) } : {}), ...v, ...(q.ref ? { ref: q.ref } : {}), ms: q.ms };
    log.append({ stream: "asks", origin: "system", kind: "ask_read", body });
  };
  /** Sent back twice already on this matter: the person's. */
  const tired = (v: AskVerdict, id: string): AskVerdict => {
    if (v.would !== "waiting" && v.would !== "elsewhere" && v.would !== "asked") return v;
    const k = `${id}|${v.same ?? v.would}`;
    const n = (back.get(k) ?? 0) + 1;
    back.set(k, n);
    return n > (v.would === "asked" ? 1 : BACK_MAX) ? { ...v, would: "ask", why: "again" } : v;
  };
  const burst = (v: AskVerdict): boolean => {
    const k = v.words ?? "";
    const lately = (went.get(k) ?? []).filter((t) => t > now() - BURST_MS);
    went.set(k, lately);
    if (lately.length < BURST) return false;
    went.set(k, []); // asked once; then it goes on
    return true;
  };

  /** They can write to every one of them, and there is one. */
  const writes = async (repos: readonly string[]) => repos.length > 0 && (await Promise.all(repos.map((x) => o.canWrite(x).catch(() => undefined)))).every((x) => x === true);

  /** The pull requests a question names, in full. */
  const prsOf = (text: string, taskId: string, repos: readonly string[]): string[] | undefined => {
    const full = githubNames(text).items;
    const owned = o.owned(taskId);
    const out = prNumbersIn(text).map((n) => full.find((x) => x.endsWith(`#${n}`)) ?? owned.find((x) => x.endsWith(`#${n}`)) ?? (repos.length === 1 ? `${repos[0]}#${n}` : undefined));
    return out.length && out.length <= 4 && out.every(Boolean) ? (out as string[]) : undefined;
  };

  async function question(taskId: string, body: Bodies["report"], q: Question): Promise<{ said: string } | { left: Question }> {
    const does = q.default?.trim() ?? "";
    const marked = o.marked(taskId);
    const branch = q.branch ?? o.branchOf(taskId);
    const d: Bodies["decision"] = { decisionId: "-", taskId, question: q.text, goLabel: does || "Go", defaultOption: "hold", reversible: q.reversible, ...(body.look ? { look: { by: body.look.by, left: body.look.left } } : {}) };
    // The rest of a report's own kinds of question (a form, a payment, a sign-in, a device) are read by nobody.
    const plain = !Object.keys(q).some((k) => !["id", "text", "blocking", "reversible", "default", "step", "repoDir", "branch", "laterPushes", "need"].includes(k) && (q as unknown as Record<string, unknown>)[k] !== undefined);
    if (!plain || body.stop || body.media?.length || !plainShape({ ...d, look: undefined }) || o.asksFirst(taskId) || (q.step && !marked.length && o.covered(taskId, q.step))) return { left: q };
    const r = await read(marked.length ? { ...d, untrusted: { from: [...marked] as never } } : d, { persona: log.read({ stream: `task:${taskId}`, kinds: ["task_open"], limit: 1 })[0]?.persona ?? "default", report: body, ...(q.step ? { step: q.step } : {}), ...(branch ? { branch } : {}) });
    if (!r) return { left: q };
    const text = `${q.text}\n${does}`;
    let v = tired(r.v, taskId);
    let ref: string | undefined;
    let said: string | undefined;
    const stop = (why: AskVerdict["why"]) => void (v = { ...v, would: "ask", why });
    const going = () => v.would !== "ask";

    // Finishing a reviewed pull request: only on the kept permission, and only when that is all a yes does.
    const acts = v.acts ?? [];
    if (v.would === "ask" && v.why === "never" && acts.includes("approve_or_merge_by_hand") && acts.every((a) => ["approve_or_merge_by_hand", "own_work", "hand_to_own_agent"].includes(a))) {
      const prs = prsOf(text, taskId, r.facts.repos);
      const f = prs?.length === 1 ? await o.finish?.()?.take(prs[0]!, body) : undefined;
      if (f && "done" in f) {
        v = { ...v, would: "go", why: "handed", words: `rule:${f.done.standing}`, quote: clip(f.done.words, 90) };
        ref = f.done.ref;
        said = `Done by Ducter, on the user's standing words ("${clip(f.done.words, 200)}"): ${prs![0]} was ${f.done.how === "merged" ? "merged at its reviewed commit" : "approved, and its repository's bot merges it"}: ${f.done.ref}. Don't merge or approve it again. Go on with what is left.`;
      } else if (f?.why === "over") {
        // Another task's question, or a person, was first.
        v = tired({ ...v, would: "elsewhere", why: "nobody" }, `${taskId}|${prs![0]}`);
        if (v.would === "elsewhere") said = `Not sent to the user: ${prs![0]} isn't open any more: it was merged or closed already. Read how it ended, and go on with what is left.`;
      } else if (f?.no === "wait") {
        v = { ...v, would: "waiting", why: "open" };
        v = tired(v, `${taskId}|${prs![0]}`);
        if (v.would === "waiting") said = `Not sent to the user: they let Ducter finish ${prs![0]} without asking. It isn't ready yet (its checks are still running, or its bot has it); Ducter looks again by itself. Don't merge or approve it yourself. Go on with the rest.`;
      }
    }

    if (!said && (v.would === "go" || v.would === "answer")) {
      const out = acts.filter((a) => a !== "own_work");
      const names = githubNames(text).repos;
      const repos = names.length ? names : r.facts.repos;
      if (out.some((a) => a !== "hand_to_own_agent") && !(await writes(repos))) stop("write_access");
      if (going() && out.length && burst(v)) stop("burst");
      if (going() && acts.includes("mark_ready")) {
        const got = await makeReady(taskId, body, prsOf(text, taskId, repos));
        if (typeof got === "string") {
          stop("not_reviewed");
          const k = `${taskId}|ready|${got}`;
          if (got && !back.has(k)) {
            back.set(k, 1);
            note(v, { taskId, question: q.text, does, ms: r.ms });
            return { said: `Not sent to the user: marking a pull request ready is inside work they handed over, once another task than its writer has reviewed its present commit and nothing is left to fix. Ducter found no such review (${got}). Get it reviewed, with the reviewer naming that commit in its report, then ask again. If only the user can settle it, ask once more and it goes to them. Meanwhile go on with the rest.` };
          }
        } else (ref = got.ref), (said = `${got.message} Ducter did it: the user handed this over. `);
      }
      if (going() && marked.length && (acts.includes("push_own_branch") || acts.includes("open_pr"))) {
        const got = await o.step(taskId, acts.includes("open_pr") ? "pr_open" : "branch_push", q.repoDir && q.branch ? { dir: q.repoDir, branch: q.branch } : undefined, text).catch((err: Error) => ({ ok: false, text: err.message }));
        if (!got.ok) stop("failed");
        else said = `${said ?? ""}${got.text} (Ducter did this for you: the user handed this work over${v.quote ? `: "${v.quote}"` : ""}. Don't push or open it yourself.) `;
      }
      if (going()) {
        if (out.length) went.set(v.words ?? "", [...(went.get(v.words ?? "") ?? []), now()]);
        const rest = acts.filter((a) => !(a === "mark_ready" || (marked.length && (a === "push_own_branch" || a === "open_pr"))));
        said = `${said ?? ""}${!said || rest.length ? notAsked(v, does || q.text) : STILL}`;
      }
    }
    note(v, { taskId, question: q.text, does, ms: r.ms, ...(ref ? { ref } : {}) });
    if (v.would === "ask") {
      if (v.why !== "no_answer") wasRead.add(keyOf(taskId, q.text));
      const asked = v.same && v.changed ? `${q.text}\n\n${sinceLine(v.changed, o.lang())}` : q.text;
      if (asked !== q.text && v.why !== "no_answer") wasRead.add(keyOf(taskId, asked));
      return { left: asked === q.text ? q : { ...q, text: asked } };
    }
    return { said: said ?? notAsked(v, does || q.text) };
  }

  /** Marked ready by Ducter, each at the commit another task reviewed; a string: which one has no such review. */
  async function makeReady(taskId: string, body: Bodies["report"], prs: string[] | undefined): Promise<{ message: string; ref: string } | string> {
    const judge = o.readyJudge();
    if (!prs || !judge) return "";
    const drafts: { pr: string; now: PrNow }[] = [];
    for (const pr of prs) {
      const x = await o.pr(pr).catch(() => undefined);
      if (!x) return "";
      if (x.open && x.draft) drafts.push({ pr, now: x });
    }
    if (drafts.length !== 1) return "";
    const { pr, now: x } = drafts[0]!;
    if (x.labels.some((l) => HOLD.test(l))) return "";
    const r = reviewOf(o, pr, x.head, x.branch, body);
    const at = `${pr} at ${x.head.slice(0, 10)}`;
    if (!r || !(await judge({ pr, head: x.head, reviews: r.reviews }).catch(() => false))) return at;
    const done = await o.ready(taskId, pr, x.head);
    return done.ok && done.ref ? { message: done.message, ref: done.ref } : "";
  }

  return {
    read: (d) => wasRead.has(keyOf(d.taskId, d.question)),
    async take(taskId, body) {
      if (body.state !== "needs_input" || !o.on()) return undefined;
      const blocking = body.questions.filter((q) => q.blocking && q.text.trim());
      const mine = new Set(blocking.length ? blocking : body.questions.filter((q) => q.text.trim()));
      if (!mine.size) return undefined;
      const said: string[] = [];
      const left: Question[] = [];
      let new_ = false;
      for (const q of body.questions) {
        const r = mine.has(q) ? await question(taskId, body, q).catch((err: Error) => (console.warn(`[asks] ${taskId}: ${err.message}`), { left: q })) : { left: q };
        if ("said" in r) said.push(r.said);
        else left.push(r.left), (new_ ||= r.left !== q);
      }
      // Only questions that ask nobody are left: they went with the ones answered.
      const still = left.some((q) => q.blocking || !blocking.length) ? left : [];
      return said.length || new_ ? { said: said.join("\n"), left: still } : undefined;
    },
    async partner(a) {
      const d: Bodies["decision"] = { decisionId: "-", question: a.question, goLabel: a.goLabel, defaultOption: "hold", reversible: false, ...(a.goal ? { goal: a.goal } : {}) };
      if (!o.on() || o.asksFirst() || !plainShape(d)) return undefined;
      const r = await read(d, { persona: a.persona, turn: a.turn }).catch((err: Error) => (console.warn(`[asks] ${err.message}`), undefined));
      if (!r) return undefined;
      let v = tired(r.v, "partner");
      const out = (v.acts ?? []).filter((x) => x !== "own_work");
      const named = githubNames(`${a.question}\n${a.goLabel}`).repos;
      if (v.would === "go" || v.would === "answer") {
        // Whatever leaves through a task is that task's to do, and read again there.
        if (out.includes("mark_ready") || (out.some((x) => x !== "hand_to_own_agent") && !(await writes(named.length ? named : r.facts.repos)))) v = { ...v, would: "ask", why: "write_access" };
        else if (out.length && burst(v)) v = { ...v, would: "ask", why: "burst" };
        else if (out.length) went.set(v.words ?? "", [...(went.get(v.words ?? "") ?? []), now()]);
      }
      note(v, { question: a.question, does: a.goLabel, ms: r.ms });
      if (v.would === "ask") return v.same && v.changed && v.why !== "no_answer" ? { changed: sinceLine(v.changed, o.lang()) } : undefined;
      return { said: notAsked(v, a.goLabel) };
    },
  };
}
