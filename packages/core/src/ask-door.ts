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
import type { AskReadBody, AskReadingBody } from "@ducter/protocol/src/ask-read.ts";
import { words } from "@ducter/protocol";
import { MCP_CALL_WAIT } from "@ducter/protocol/src/harness-facts.ts";
import { askPacket, clip, COVERED_ACTS, readAsk, stepsAre, type AskVerdict, type AskWordsDeps } from "./ask-gate.ts";
import { plainShape, prNumbersIn } from "./decisions.ts";
import { githubNames } from "./goals.ts";
import { HOLD, reviewOf } from "./pr-reviewed.ts";
import type { PrNow, ReadyJudge } from "./ready-go.ts";
import { createStill, type Still } from "./still-true.ts";

/** For a whole report, its reads and its checks together: under what the most impatient agent gives one tool call. */
export const ASK_READ_MS = Math.min(...Object.values(MCP_CALL_WAIT).map((f) => f.value)) - 5_000;
/** More covered steps than this on one hand-over in BURST_MS and the next one is asked (goal-go.md). */
export const BURST = 6;
const BURST_MS = 10 * 60_000;
/** How many times one matter is sent back before the person sees it. */
const BACK_MAX = 2;

type Question = Bodies["report"]["questions"][number];
type Taken = { said: string; left: Bodies["report"]["questions"] };
/** What a question came to: the person's (left), or an answer for its task. Nothing of it is said before `still` is asked once more. */
interface Settled {
  q: Question;
  left?: Question;
  said?: string;
  v?: AskVerdict;
  still?: Still;
  /** What Ducter did itself: what the task hears of it, which acts, and what came back. */
  did?: { said: string; acts: string[]; v: AskVerdict };
  ms?: number;
}

export interface AskDoor {
  /** A task's questions, before its report is kept: what it hears of those that aren't asked, and those that are. */
  take(taskId: string, body: Bodies["report"], end?: number): Promise<Taken | undefined>;
  /** The partner's own question: what it hears instead of asking; undefined: ask, with what is new since last time. */
  partner(a: { question: string; goLabel: string; reversible?: boolean; goal?: string; persona: string; turn: readonly number[] }): Promise<{ said: string } | { changed: string } | undefined>;
  /** What went on without a question since the last report the person saw, in one line they can answer; undefined: nothing. */
  owed(taskId: string): string | undefined;
  /** Questions that were being read when Ducter stopped: their report was never kept, so nobody has them. heard: say so once the task has been told. */
  lost(): { taskId: string; text: string; heard: () => void }[];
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
  /** The task is still at it: not ended, dropped, or stopped by the person. */
  live?: (taskId: string) => boolean;
  /** Ducter's own push or draft pull request for a task that can't (D780), read back. by: the person's words it is taken on, and whether they still hold (asked before every try). */
  step: (taskId: string, step: "branch_push" | "pr_open", at: { dir: string; branch: string } | undefined, words: string, by: { quote?: string; still: () => boolean }) => Promise<{ ok: boolean; text: string; ref?: string }>;
  pr: (pr: string) => Promise<PrNow | undefined>;
  ready: (taskId: string, pr: string, head: string) => Promise<{ ok: boolean; message: string; ref?: string }>;
  readyJudge: () => ReadyJudge | undefined;
  lang: () => LangTag | undefined;
  now?: () => number;
  waitMs?: number;
}

const SINCE = {
  zh: { new: "和上次问你的不同：" },
  en: { new: "What is new since you were last asked: " },
};
export const sinceLine = (changed: string, lang: LangTag | undefined) => `${words(SINCE, lang).new}${changed}`;

const OWED = {
  zh: { one: "没停下来问你就定了：{a}。不合适就回一句，照你说的改。", quote: "{a}（你说过「{q}」）", undo: "{a}（要改回：{q}）", asked: "{a}，问的是「{k}」", more: "还有 {n} 个，在「替你做过的」里", join: "；" },
  en: { one: "Decided without stopping to ask you: {a}. If any of it isn't what you want, say so and it gets changed.", quote: "{a} (you said “{q}”)", undo: "{a} (to undo: {q})", asked: "{a}, on “{k}”", more: "{n} more, in Done for you", join: "; " },
};
const OWED_MAX = 3;

const STILL = "Only that is covered: a merge or an approval, a push to the main branch, a message to a person, a new or closed issue, publishing, deleting, spending, keys and anything they hold back still have to be asked.";

/** What the asker hears (model-visible). */
export function notAsked(v: AskVerdict, does: string): string {
  const quote = v.quote ? ` ("${v.quote}")` : "";
  const what = clip(does, 300);
  const out = (v.acts ?? []).filter((a) => a !== "own_work");
  // Never more than what was read: the default's own words may hold a step nobody named.
  const only = out.length ? ` This lets you do exactly this and no more: ${stepsAre(out)}.` : "";
  if (v.would === "go") return `Not sent to the user: this is inside work they handed over${quote}. Go ahead with it: ${what}.${only} ${STILL} Say what you did in your next report.`;
  if (v.would === "answer" && v.no) return `Not sent to the user: they answered this already, and it was no${quote}. Don't do it.${v.answer ? ` For this question that means: ${v.answer}` : ""} Go on with what their words leave you; if nothing is left, report that. Don't ask it again.`;
  if (v.would === "answer") return `Not sent to the user: they answered this already${quote}.${v.answer ? ` For this question that means: ${v.answer}` : ` Go ahead: ${what}.`}${only} Keep to every condition in their words. Don't ask it again. ${STILL}`;
  if (v.would === "own") return `Not sent to the user: this is your own choice of method, and it can be undone. Take the way a careful expert takes: ${v.answer} (undone by: ${v.undo}). Say in your report which way you took and why, in one line.`;
  if (v.would === "waiting") return "Not sent to the user: this same question is in front of them already and waits for their answer. Go on with whatever doesn't depend on it, then end your turn; the answer comes to you.";
  if (v.would === "asked") return `Not sent to the user: you asked them this very thing, and they answered: "${v.answer}". Asking it again in other words gets nothing new. That answer gives you no new permission by itself: keep every safeguard and limit that stands, take the soundest way that needs none of them loosened, and get the work done that way; if there is no such way, say plainly in your report what can't be done and why. Ask again only when something is really different, and say what.`;
  return "Not sent to the user: as far as the record shows, a yes couldn't be carried out by you or by Ducter, so asking would only cost them time. Find who or what can do it (another of the user's tasks or computers, a way you haven't tried), and ask again only when a yes would really set it going; if nobody can, say plainly in your report what can't be done and why, and go on with the rest.";
}

/** What a task hears when Ducter stopped between its question and the card (model-visible). */
export const lostWords = (questions: readonly string[], did: readonly string[] = [], unsure: readonly string[] = []): string =>
  `Ducter restarted while it was taking in your last report, so that report was not kept: nobody has seen what you asked, and no answer is on its way. You asked: ${questions.map((q) => `"${q}"`).join("; ")}.${did.length ? ` Ducter did this for you before it stopped, on the user's words, and it went: ${did.join("; ")}. Don't do it again and don't ask for it.` : ""}${unsure.length ? ` Ducter was in the middle of this when it stopped, and doesn't know whether it went: ${stepsAre(unsure)}. Look on GitHub how it stands before you do or ask anything about it, and never do it twice.` : ""} If it still has to be asked, report it again; if not, go on.`;

export function createAskDoor(o: AskDoorDeps): AskDoor {
  const { log } = o;
  const now = o.now ?? Date.now;
  const began = log.head();
  const keyOf = (taskId: string | undefined, question: string) => `${taskId ?? "partner"}|${clip(question, 600)}`;
  /** Read, and found to be the person's: nobody else answers those, after a restart too. */
  const wasRead = new Set<string>();
  const theirsNow = (b: Pick<AskReadBody, "taskId" | "question" | "would" | "why" | "changed">) => {
    if (b.would === "ask" && b.why !== "no_answer") wasRead.add(keyOf(b.taskId, b.question));
  };
  for (const e of log.read({ stream: "asks", kinds: ["ask_read"], limit: 2000 })) theirsNow(e.body as AskReadBody);
  /** Sent back: task and matter -> times. */
  const back = new Map<string, number>();
  const went = new Map<string, number[]>();

  const inTime = async <T>(p: Promise<T>, until: number): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([p, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("too slow")), Math.max(0, until - Date.now()))))]);
    } finally {
      clearTimeout(timer);
    }
  };

  const until = () => Date.now() + (o.waitMs ?? ASK_READ_MS);
  const begin = createStill(o);
  /** What changed since the reading began wins. */
  const anew = (v: AskVerdict, still: Still): AskVerdict => ((why) => (v.would !== "ask" && why ? { ...v, would: "ask", why } : v))(still(v));

  /** The read, held to the facts code knows by itself. */
  async function read(end: number, d: Bodies["decision"], more: { persona: string; turn?: readonly number[]; report?: Bodies["report"]; step?: string; branch?: string }) {
    const ask = o.ask();
    if (!ask) return undefined;
    const still = begin(d.taskId);
    const { packet, facts } = askPacket(o, { body: d, before: log.head() + 1, at: new Date(now()).toISOString(), ...more });
    const t0 = Date.now();
    const v = await readAsk(async (p) => {
      try {
        return (await inTime(ask(p), end)).text;
      } catch (err) {
        console.warn(`[asks] ${(err as Error).message}`);
        return undefined;
      }
    }, packet, facts);
    return { v, packet, facts, still, ms: Date.now() - t0 };
  }

  const note = (said: AskVerdict, q: { taskId?: string; question: string; does: string; ms: number; ref?: string; done?: boolean }) => {
    const { part: _p, ...v } = said;
    const body: AskReadBody = { id: `a_${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`, ...(q.taskId ? { taskId: q.taskId } : {}), question: clip(q.question, 600), ...(q.does ? { does: clip(q.does, 300) } : {}), ...v, ...(q.done ? { done: true as const } : {}), ...(q.ref ? { ref: q.ref } : {}), ms: q.ms };
    log.append({ stream: "asks", origin: "system", kind: "ask_read", body });
    theirsNow({ ...body, question: q.question });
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

  /** Reads one question. Nothing is done yet: a report's questions are read at the same time, and acted on one after the other. */
  async function look(end: number, taskId: string, body: Bodies["report"], q: Question) {
    const does = q.default?.trim() ?? "";
    const marked = o.marked(taskId);
    const branch = q.branch ?? o.branchOf(taskId);
    const d: Bodies["decision"] = { decisionId: "-", taskId, question: q.text, goLabel: does || "Go", defaultOption: "hold", reversible: q.reversible, ...(body.look ? { look: { by: body.look.by, left: body.look.left } } : {}) };
    // The rest of a report's own kinds of question (a form, a payment, a sign-in, a device) are read by nobody.
    const plain = !Object.keys(q).some((k) => !["id", "text", "blocking", "reversible", "default", "step", "repoDir", "branch", "laterPushes", "need"].includes(k) && (q as unknown as Record<string, unknown>)[k] !== undefined);
    if (!plain || body.stop || body.media?.length || !plainShape({ ...d, look: undefined }) || o.asksFirst(taskId) || (q.step && !marked.length && o.covered(taskId, q.step))) return undefined;
    return read(end, marked.length ? { ...d, untrusted: { from: [...marked] as never } } : d, { persona: log.read({ stream: `task:${taskId}`, kinds: ["task_open"], limit: 1 })[0]?.persona ?? "default", report: body, ...(q.step ? { step: q.step } : {}), ...(branch ? { branch } : {}) });
  }

  /** Reads it against what only facts can say, and takes the steps that are Ducter's to take, each on the record the moment it went. Nothing is said yet: `close` does that. */
  async function settle(end: number, taskId: string, body: Bodies["report"], q: Question, r: Awaited<ReturnType<typeof look>>, taking: (acts: string[]) => void): Promise<Settled> {
    if (!r) return { q, left: q };
    const { still, ms } = r;
    const does = q.default?.trim() ?? "";
    const marked = o.marked(taskId);
    const text = `${q.text}\n${does}`;
    let v = anew(tired(r.v, taskId), still);
    const did: NonNullable<Settled["did"]> = { said: "", acts: [], v };
    const out = (): Settled => ({ q, v, still, ms, ...(did.acts.length ? { did } : {}), ...(v.would === "ask" ? {} : { said: notAsked(v, does || q.text) }) });
    const asks = () => v.would === "ask";
    const stop = (why: AskVerdict["why"]) => void (asks() || (v = { ...v, would: "ask", why })); // the first reason stands
    const going = () => ((v = anew(v, still)), !asks()); // asked right before each step
    /** It went: written before anything else is read or waited for. A stop after this finds it. */
    const went1 = (acts: string[], said: string, ref?: string) => {
      note({ ...did.v, acts }, { taskId, question: q.text, does, ms, done: true, ...(ref ? { ref } : {}) });
      did.acts.push(...acts);
      did.said += said;
    };

    const acts = v.acts ?? [];
    if ((v.would !== "go" && v.would !== "answer") || v.no) return out();
    const leaves = acts.filter((a) => a !== "own_work");
    const names = githubNames(text).repos;
    const repos = names.length ? names : r.facts.repos;
    // Only some of the steps were named by both readings: Ducter may take those itself. A task told to go ahead
    // would do all its question says.
    const byDucter = marked.length > 0 && (acts.includes("push_own_branch") || acts.includes("open_pr"));
    if (v.part && !(leaves.length && leaves.every((a) => a === "mark_ready" || (byDucter && (a === "push_own_branch" || a === "open_pr"))))) stop("unproven");
    if (leaves.some((a) => a !== "hand_to_own_agent") && !(await inTime(writes(repos), end).catch(() => false))) stop("write_access");
    if (going() && leaves.length && burst(v)) stop("burst");
    if (going() && acts.includes("mark_ready")) {
      const got = await makeReady(end, taskId, body, prsOf(text, taskId, repos), () => going() && (taking(["mark_ready"]), true));
      if (typeof got === "string") {
        const k = `${taskId}|ready|${got}`;
        const again = asks() || back.has(k);
        stop("not_reviewed");
        if (got && !again) {
          back.set(k, 1);
          return { ...out(), said: `Not sent to the user: marking a pull request ready is inside work they handed over, once another task than its writer has reviewed its present commit and nothing is left to fix. Ducter found no such review (${got}). Get it reviewed, with the reviewer naming that commit in its report, then ask again. If only the user can settle it, ask once more and it goes to them. Meanwhile go on with the rest.` };
        }
      } else went1(["mark_ready"], `${got.message} Ducter did it: the user handed this over. `, got.ref);
    }
    if (byDucter && Date.now() > end) stop("no_answer");
    if (byDucter && going()) {
      const steps = acts.filter((a) => a === "push_own_branch" || a === "open_pr");
      taking(steps);
      const got = await o.step(taskId, acts.includes("open_pr") ? "pr_open" : "branch_push", q.repoDir && q.branch ? { dir: q.repoDir, branch: q.branch } : undefined, text, { ...(v.quote ? { quote: v.quote } : {}), still: going }).catch((err: Error) => ({ ok: false, text: err.message, ref: undefined }));
      if (!got.ok) stop("failed");
      else went1(steps, `${got.text} Don't push or open it yourself. `, got.ref);
    }
    if (leaves.length && (did.acts.length || !asks())) went.set(v.words ?? "", [...(went.get(v.words ?? "") ?? []), now()]);
    return out();
  }

  /** The last look, then the record and the answer: together, with no wait between them and the task's ear. */
  function close(taskId: string, s: Settled): { said?: string; left?: Question } {
    const { q, still, did } = s;
    if (!s.v || !still) return { left: q };
    const does = q.default?.trim() ?? "";
    const put = (v: AskVerdict) => note(v, { taskId, question: q.text, does, ms: s.ms ?? 0 });
    const told = s.said !== undefined && s.v.would === "ask" ? s.said : undefined; // sent back to have it reviewed first
    const why = still(s.v);
    const v: AskVerdict = s.v.would !== "ask" && why ? { ...s.v, would: "ask", why } : s.v;
    if (told && !why) return put(v), { said: told };
    if (did) {
      // What Ducter did is on the record already, that and no more, whatever became of the rest.
      const rest = (did.v.acts ?? []).filter((a) => !did.acts.includes(a));
      const leaves = rest.some((a) => a !== "own_work");
      const over = v.would === "ask";
      if (!over && leaves) put({ ...v, acts: rest });
      if (over && leaves) return theirsNow({ taskId, question: q.text, would: "ask", why: v.why }), { said: did.said.trim(), left: q };
      return { said: `${did.said}${over ? "Something has changed since: go by the user's latest words for the rest." : rest.length && !v.part ? notAsked({ ...v, acts: rest }, does || q.text) : STILL}` };
    }
    put(v);
    if (v.would !== "ask") return { said: s.said ?? notAsked(v, does || q.text) };
    const asked = v.same && v.changed ? `${q.text}\n\n${sinceLine(v.changed, o.lang())}` : q.text;
    if (asked !== q.text) theirsNow({ taskId, question: asked, would: "ask", why: v.why });
    return { left: asked === q.text ? q : { ...q, text: asked } };
  }

  /** Marked ready by Ducter, each at the commit another task reviewed; a string: which one has no such review. */
  async function makeReady(end: number, taskId: string, body: Bodies["report"], prs: string[] | undefined, going: () => boolean): Promise<{ message: string; ref: string } | string> {
    const judge = o.readyJudge();
    if (!prs || !judge) return "";
    const drafts: { pr: string; now: PrNow }[] = [];
    for (const pr of prs) {
      const x = await inTime(o.pr(pr), end).catch(() => undefined);
      if (!x) return "";
      if (x.open && x.draft) drafts.push({ pr, now: x });
    }
    if (drafts.length !== 1) return "";
    const { pr, now: x } = drafts[0]!;
    if (x.labels.some((l) => HOLD.test(l))) return "";
    const r = reviewOf(o, pr, x.head, x.branch, body);
    const at = `${pr} at ${x.head.slice(0, 10)}`;
    if (!r || !(await inTime(judge({ pr, head: x.head, reviews: r.reviews }), end).catch(() => false))) return Date.now() > end ? "" : at;
    if (!going()) return "";
    const done = await o.ready(taskId, pr, x.head);
    return done.ok && done.ref ? { message: done.message, ref: done.ref } : "";
  }

  return {
    owed(taskId) {
      const seen = log.read({ stream: `task:${taskId}`, kinds: ["report"], limit: 200 }).findLast((e) => (e.body as Bodies["report"]).state !== "progress")?.seq ?? 0;
      const each = log.read({ stream: "asks", kinds: ["ask_read"], fromSeq: seen + 1, text: taskId, limit: 200 }).map((e) => e.body as AskReadBody).filter((b) => b.taskId === taskId && (b.would === "go" || b.would === "own" || (b.would === "answer" && !b.no)));
      // A question done in parts is said once.
      const all = each.filter((b, i) => !each.slice(i + 1).some((x) => x.question === b.question));
      if (!all.length) return undefined;
      const w = words(OWED, o.lang());
      const put = (t: string, a: string, q: string) => t.replace("{a}", () => a).replace("{q}", () => q);
      const one = (b: AskReadBody) => {
        const end = (s: string, n: number) => clip(s, n).replace(/[。.;；\s]+$/u, "");
        // What was decided, and on which question: the question alone tells them nothing to judge.
        const what = b.would !== "go" && b.answer ? w.asked.replace("{k}", () => end(b.question, 60)).replace("{a}", () => end(b.answer!, 90)) : end(b.does || b.question, 90);
        return b.would === "own" ? (b.undo ? put(w.undo, what, clip(b.undo, 60)) : what) : b.quote ? put(w.quote, what, clip(b.quote, 40)) : what;
      };
      const rest = all.length - OWED_MAX;
      return put(w.one, [...all.slice(-OWED_MAX).map(one), ...(rest > 0 ? [w.more.replace("{n}", String(rest))] : [])].join(w.join), "");
    },
    lost() {
      const last = new Map(log.read({ stream: "asks", kinds: ["ask_reading"], limit: 200 }).map((e) => [(e.body as AskReadingBody).taskId, e]));
      return [...last.values()].flatMap((e) => {
        const b = e.body as AskReadingBody;
        if (b.told || e.seq > began || log.read({ stream: `task:${b.taskId}`, kinds: ["report"], fromSeq: e.seq + 1, limit: 1 }).length) return [];
        const last = log.read({ stream: `task:${b.taskId}`, kinds: ["report"], beforeSeq: e.seq, limit: 1 })[0]?.seq ?? 0;
        const did = log.read({ stream: "asks", kinds: ["ask_read"], fromSeq: last + 1, text: b.taskId, limit: Number.MAX_SAFE_INTEGER }).filter((x) => ((y) => y.taskId === b.taskId && y.done === true)(x.body as AskReadBody));
        const unsure = did.some((x) => x.seq > e.seq) ? [] : b.taking ?? [];
        return [{ taskId: b.taskId, text: lostWords(b.questions, did.map((x) => ((y) => `${stepsAre(y.acts ?? [])}${y.ref ? ` (${y.ref})` : ""}`)(x.body as AskReadBody)), unsure), heard: () => void log.append({ stream: "asks", origin: "system", kind: "ask_reading", body: { ...b, told: true } }) }];
      });
    },
    read: (d) => wasRead.has(keyOf(d.taskId, d.question)),
    async take(taskId, body, by) {
      if (body.state !== "needs_input" || !o.on()) return undefined;
      const blocking = body.questions.filter((q) => q.blocking && q.text.trim());
      const mine = new Set(blocking.length ? blocking : body.questions.filter((q) => q.text.trim()));
      if (!mine.size) return undefined;
      const end = Math.min(by ?? Infinity, until());
      const reading = (taking?: string[]) => void log.append({ stream: "asks", origin: "system", kind: "ask_reading", body: { taskId, questions: [...mine].map((q) => clip(q.text, 600)), ...(taking ? { taking } : {}) } });
      reading();
      const failed = (q: Question) => (err: Error): Settled => (console.warn(`[asks] ${taskId}: ${err.message}`), { q, left: q });
      const reads = new Map([...mine].map((q) => [q, look(end, taskId, body, q).catch((err: Error) => (console.warn(`[asks] ${taskId}: ${err.message}`), undefined))] as const));
      const all: Settled[] = [];
      for (const q of body.questions) all.push(mine.has(q) ? await settle(end, taskId, body, q, await reads.get(q), reading).catch(failed(q)) : { q, left: q });
      // One question's checks take time too: every answer is looked at again once all of them are in.
      const said: string[] = [];
      const left: Question[] = [];
      let new_ = false;
      for (const s of all) {
        const r = close(taskId, s);
        if (r.said) said.push(r.said);
        if (r.left) left.push(r.left), (new_ ||= r.left !== s.q);
      }
      // Only questions that ask nobody are left: they went with the ones answered.
      const still = left.some((q) => q.blocking || !blocking.length) ? left : [];
      return said.length || new_ ? { said: said.join("\n"), left: still } : undefined;
    },
    async partner(a) {
      const d: Bodies["decision"] = { decisionId: "-", question: a.question, goLabel: a.goLabel, defaultOption: "hold", reversible: a.reversible === true, ...(a.goal ? { goal: a.goal } : {}) };
      if (!o.on() || o.asksFirst() || !plainShape(d)) return undefined;
      const end = until();
      const r = await read(end, d, { persona: a.persona, turn: a.turn }).catch((err: Error) => (console.warn(`[asks] ${err.message}`), undefined));
      if (!r) return undefined;
      let v = anew(tired(r.v, `partner|${a.persona}`), r.still);
      const out = (v.acts ?? []).filter((x) => x !== "own_work");
      const named = githubNames(`${a.question}\n${a.goLabel}`).repos;
      if ((v.would === "go" || v.would === "answer") && !v.no) {
        // Whatever leaves through a task is that task's to do, and read again there.
        if (out.includes("mark_ready") || (out.some((x) => x !== "hand_to_own_agent") && !(await inTime(writes(named.length ? named : r.facts.repos), end).catch(() => false)))) v = { ...v, would: "ask", why: "write_access" };
        else if (out.length && burst(v)) v = { ...v, would: "ask", why: "burst" };
        else if (out.length) went.set(v.words ?? "", [...(went.get(v.words ?? "") ?? []), now()]);
      }
      v = anew(v, r.still);
      note(v, { question: a.question, does: a.goLabel, ms: r.ms });
      if (v.would === "ask") {
        if (!v.same || !v.changed || v.why === "no_answer") return undefined;
        const changed = sinceLine(v.changed, o.lang());
        theirsNow({ question: `${a.question}\n\n${changed}`, would: "ask", why: v.why });
        return { changed };
      }
      return { said: notAsked(v, a.goLabel) };
    },
  };
}
