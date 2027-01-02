// D413: 不用问我的 / Without asking. What the person says Ducter may do for them from now on without
// asking ("review 做好了直接发别和我确认", "just post the reviews, don't ask me") is kept in their words,
// like a rule: no card, no Go. The review routine then posts its drafts on the PRs inside it through
// the same audited write (Done for you), and asks only for what is outside it (another org). Said the
// other way, or 收回 / Take back on the Partner page, ends it.
//
// D495 (principle 21): the model judges, code guards. The partner records a permission with its
// without_asking tool (keep / take_back), quoting the person's own words, which code checks were said
// (never what they mean). Code holds the invariants: only actions with an audited write that honours
// them (STANDING_ACTIONS) can be kept, so the floor (D61 GQ5: paying, passwords and sign-ins,
// deleting, what an untrusted source asked for) can never become standing; where it holds is the
// owners recorded, else where the review routine looks. No regex reads the person's words here.
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { STANDING_ACTIONS, STANDING_COVERS, fill, words, type Bodies, type ConnGo, type LangTag, type StandingAction, type StandingView } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { sameCall } from "./write-reach.ts";

import { TYPED_TEXT } from "./log-lines.ts";
import { personLine } from "./person-lines.ts";

/** D601: the button a tap keeps a permission with (always.ts says it on the card). */
export const TAP_LABEL = {
  zh: { any: "以后这类直接做", pr_review: "以后直接发" },
  en: { any: "Always do this", pr_review: "Always post" },
};

/** D1282: on the first card asked because words kept before weren't read to reach this. True whatever else they say. */
const DOUBT = {
  zh: "你说过「{said}」，我拿不准这包不包括这一步，所以还是问你。",
  en: "You said “{said}”. I can't tell whether that covers this, so I'm asking.",
};
/** D1282: how long a use waits for words kept before to be read; what comes later is kept for the next time. */
const READ_WAIT_MS = 20_000;
/** D1282: how far a reading found words to reach: all that was offered, only so far, nothing, or not known. "nobody": no line of the person's own holds them. */
export type RowRead = "fits" | "not" | "unread" | "nobody" | Pick<StandingView, "orgs" | "taskId" | "taskTitle" | "keepId" | "keepTitle">;
/** Where a permission holds, or a take-back does: absent is everywhere. */
export interface Reach { taskId?: string; orgs?: string[]; keepId?: string; conn?: KeptWrite }
type KeptWrite = Pick<ConnGo, "connectionId" | "action" | "account"> & Partial<Pick<ConnGo, "unsaid" | "at" | "who" | "form" | "shapes">>;
/** What the step is done to: a task and where it works, one owner/repo#n, or a connection's action. */
export type StepAt = { taskId: string; owner?: string; repo?: string } | string | WriteAt | { keepRepo: string };
/** D1301: `unsaid` is there for a write its service says nothing about: who it goes to, the catalog's words, and the call. */
type WriteAt = { connectionId: string; action: string; account?: string; unsaid?: { who: string; form?: string; shape?: string } };
interface Point { taskId?: string; owner?: string; repo?: string; keepId?: string; conn?: WriteAt | KeptWrite }

export const STANDING_FILE = "standing.json";

/** Words as they are looked for in the person's lines: a kept quote is cut with "…" and may stand in quotation marks. */
export const bareWords = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").replace(/^["'“”‘’「」『』《》 ]+|["'“”‘’「」『』《》 .。…]+$/g, "");
/** Every line the person typed. A task's by the Log's own index of them: a long home has millions of its agents' steps. */
export const personWords = (log: LogStore): string[] => {
  const all = { fromSeq: 0, limit: Number.MAX_SAFE_INTEGER } as const;
  return [...log.read({ ...all, kinds: ["user_msg"] }), ...log.read({ ...all, kinds: ["decision_resolved", "task_open"] }), ...log.read({ ...all, kinds: ["task_event"], lines: true, text: TYPED_TEXT })].flatMap((e) => ((l) => (l ? [bareWords(l.text)] : []))(personLine(e)));
};
/** D1282: what each kept row got by a tap (D601), from the cards they tapped. */
export function tapsIn(log: LogStore, lang?: LangTag): Map<string, StandingView[]> {
  const cards = new Map<string, Bodies["decision"]>();
  const out = new Map<string, StandingView[]>();
  for (const e of log.read({ fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: ["decision", "decision_resolved"] })) {
    if (e.kind === "decision") {
      const d = e.body as Bodies["decision"];
      if (d.always) cards.set(d.decisionId, d);
      continue;
    }
    const r = e.body as Bodies["decision_resolved"];
    const a = r.always && r.standing ? cards.get(r.decisionId)?.always : undefined;
    if (a && !a.conn) out.set(r.standing!, [...(out.get(r.standing!) ?? []), { id: "", action: a.action, orgs: a.where, text: words(TAP_LABEL, lang)[a.action === "pr_review" ? "pr_review" : "any"], createdAt: e.ts, by: "tap" }]);
  }
  return out;
}

/**
 * D596: the one line the first time a pr_open go is used (pushed, the PR with its link, who it goes
 * to next); after that, silence: every one is in Done for you. A table per language (D292).
 */
const PR_FIRST = {
  zh: { line: "按你说的，「{title}」验证好了，我直接推了分支、开了 PR：{link}{hand}。以后照这样做，不再一一说；都在「替你做过的」里，想收回说一声。", hand: "，交给了 {who}，等它接手" },
  en: { line: "As you said, “{title}” is verified, so I pushed its branch and opened the PR: {link}{hand}. From now on I'll do this without a word each time; it's all in Done for you, and you can take it back any time.", hand: ", handed to {who}, waiting for it to take it" },
};

export function prFirstLine(lang: LangTag | undefined, v: { title: string; link: string; who?: string }): string {
  const w = words(PR_FIRST, lang);
  const title = [...v.title].length > 60 ? `${[...v.title].slice(0, 59).join("")}…` : v.title;
  return fill(w.line, { title, link: v.link, hand: v.who ? fill(w.hand, { who: v.who }) : "" });
}

/** What the partner recorded about asking first (their words in quote). */
export type StandingSaying =
  | { kind: "grant"; action: StandingAction; orgs?: string[]; quote: string; taskId?: string; taskTitle?: string; keepId?: string; keepTitle?: string; conn?: ConnGo }
  | { kind: "revoke"; action: StandingAction; quote: string; taskId?: string; orgs?: string[]; conn?: { connectionId: string; action: string; account?: string } };

/** D774 (#353): the same bound: one connection, one action, the same account (or none); D1301: the same place and account behind it. */
type ConnBound = Pick<ConnGo, "connectionId" | "action" | "account" | "unsaid" | "at" | "who">;
/** D1301: the calls one go holds (each was on a card they tapped); the oldest make room. */
const SHAPES_MAX = 12;
const samePlace = (a?: { ids: string[] }, b?: { ids: string[] }) => (a?.ids ?? []).join("\n") === (b?.ids ?? []).join("\n");
const sameConn = (a: ConnBound, b: ConnBound) =>
  a.connectionId === b.connectionId && a.action === b.action && (a.account ?? "") === (b.account ?? "") && !!a.unsaid === !!b.unsaid && samePlace(a.at, b.at) && (a.who ?? "") === (b.who ?? "");

/** D1301 (#1054): what a go for a write its service says nothing about must fit: the account now, the catalog's words now, and the call itself. */
export interface WriteFit {
  taskId?: string;
  unsaid?: { who: string; form?: string; shape?: string };
}

export interface StandingStore {
  list(): StandingView[];
  /** The standing permission that lets this action on ref (owner/repo#n) go without asking, if any. */
  allows(action: StandingAction, ref: string): StandingView | undefined;
  /**
   * D499: the permission that covers this step of this task, if any: one kept for this task, or one
   * for the action where its owners hold (owner: the task's repo owner; unbounded holds anywhere).
   * D596: repo (owner/repo) matches a permission bounded by repos. D1282: by effect: a step goes when everything it
   * does is let go there, by words newer than any that took it back.
   */
  covers(action: StandingAction, at: { taskId: string; owner?: string; repo?: string }): StandingView | undefined;
  /**
   * Keep a saying (grant: kept; revoke: ended), once per saying key. What changed. D1282: each saying is a
   * permission of its own, with its own places and time; it replaces only one that reaches no further than it does.
   */
  hear(key: string, s: StandingSaying, at: string, seq?: number): { kept?: StandingView; revoked?: StandingView[]; /** Taken back for every round of this Auto. */ auto?: string } | undefined;
  /**
   * D601: kept by a tap on a card's 以后这类直接做 / Always do this: the action, where the card acted
   * (its owners), the button's label as its text, by "tap". Said or tapped before for that action:
   * a row of its own beside it (D1282: what they said never covers what they only tapped). quiet:
   * no onGrant (the card's own Go does what waits on it now). at: the card's own place: a wide one that doesn't hold
   * there (taken back for that task) is no reason not to keep this. Undefined for an action that can't stand.
   */
  tap(action: StandingAction, where: string[], at: string, label: string, opts?: { quiet?: boolean; at?: StepAt }): StandingView | undefined;
  /**
   * D774 (#353): the go that lets this write on this connection run without a card: one kept
   * for this connection and action, for this account or for any account in it. D1301: a write its
   * service says nothing about goes only as a call they saw, with other words in it, in the same account.
   */
  coversWrite(connectionId: string, action: string, account?: string, fit?: WriteFit): StandingView | undefined;
  /**
   * D1282: before a kept permission is used: one from before its words were ever read is read now, once. Until then,
   * and when they don't say it, it lets nothing go; words that reach less far make it what they say; one that couldn't be
   * read, or was read while they wrote something, is read again at its next use. Two at a time, READ_WAIT_MS at most.
   */
  settled(action: StandingAction, at: StepAt, until?: number): Promise<void>;
  /** D1282: this row lets things go: its words were read to say so, or needed no reading. `ask`: one not read yet is read from here on, for the next time. */
  holds(s: StandingView, ask?: boolean): boolean;
  /** D1282: a permission is there for this, read or not (what a tool list may show; never a go). */
  maybe(action: StandingAction, at: StepAt): boolean;
  /** D1282: said once, on the first card that is asked although they had said something: their words, and that they don't say this. "" otherwise. */
  doubt(action: StandingAction, at: StepAt): string;
  /** D774 (#353): kept by a tap on a connection write's Always do this (by "tap", the label as its text). */
  tapWrite(conn: ConnGo, at: string, label: string): StandingView | undefined;
  /** D1120: this Auto's reviewed PRs in these repositories (owner/repo) may leave draft without asking. */
  keepReady(a: { keepId: string; keepTitle: string; repos: string[]; quote: string; at: string; seq?: number }): StandingView | undefined;
  /** D1227: the person's Go on the card made for it: exactly the owners and repositories that card said. Once a card. */
  keepFinish(a: { card: string; orgs: string[]; quote: string; at: string; seq?: number }): StandingView | undefined;
  /** D1227: whether a merge in this repository (owner/name) releases or deploys anything, as they answered on a card; forgotten with the permission. */
  deploys(repo: string): "yes" | "no" | undefined;
  keepDeploys(repo: string, answer: "yes" | "no"): void;
  /** D1222: "ask me first" stands for this task, or for everything. */
  asksFirst(taskId?: string): StandingView | undefined;
  /** D1120: the kept words for this Auto, and for one repository of it. */
  readyGoes(keepId: string): StandingView[];
  /** 收回 / Take back, by id. */
  /** at: when the words that take it back were said; a tap is now. */
  revoke(id: string, at?: string): boolean;
  /** D1282: this step was taken back here after these words were said: they let it go no more, in any wording or part. */
  takenBack(action: StandingAction, at: StepAt, saidAt: string): boolean;
  /** The first use of this permission: true once (the one line in the conversation), then false. */
  firstUse(id: string): boolean;
  /** D596: true the first time this key is asked on this home, then false (kept in the file). */
  once(key: string): boolean;
  onChange(fn: () => void): () => void;
  /** Ongoing (D413): a grant was kept: post what waits inside it now. */
  onGrant(fn: (s: StandingView) => void): () => void;
}

export type Heard = { kind: "kept"; standing: StandingView } | { kind: "revoked"; text: string };

interface File {
  items: StandingView[];
  /** Saying keys heard → what came of them (a record; D413's said:<seq> keys from before D495 stay). */
  heard: Record<string, Heard>;
  /** D1282: what they took back: the step, where, when. */
  back?: ({ action: StandingAction; at: string; said?: string } & Reach)[];
  /** D1282: rows that held several sayings under the newest words were split into one each. */
  split?: true;
  /** D596: one-time notes already given (key → ISO time). */
  told?: Record<string, string>;
  /** D1227: repository → whether a merge there deploys anything. */
  deploys?: Record<string, "yes" | "no">;
}

/** Everything a step does: opening a pull request pushes its branch too (D596). */
export const effectsOf = (a: StandingAction): StandingAction[] => [a, ...(STANDING_COVERS[a] ?? [])];
/** How wide a reach is, from one task to everywhere. */
const width = (r: Reach): number => (r.taskId ? 0 : r.keepId ? 1 : r.orgs?.length ? (r.orgs.every((x) => x.includes("/")) ? 2 : 3) : 4);
/** D1282: whether a kept permission reaches no further than another of the same step and task. */
const within = (x: Pick<StandingView, "action" | "taskId" | "keepId" | "orgs">, y: Pick<StandingView, "action" | "taskId" | "keepId" | "orgs">) =>
  x.action === y.action && x.taskId === y.taskId && x.keepId === y.keepId && (!y.orgs?.length || (!!x.orgs?.length && x.orgs.every((o) => y.orgs!.includes(o) || y.orgs!.includes(o.split("/")[0]!))));
const newId = () => `st_${randomBytes(5).toString("hex")}`;

/**
 * D1282: before it, one row per step held every place ever said for it under the newest words. Split into what each
 * saying added, by the record of each (`heard`), and what a tap added, by its card. Never wider than the row was;
 * a saying that added no place isn't given one, and a place nobody can account for asks again.
 */
export function splitSayings(x: StandingView, sayings: readonly StandingView[], taps: readonly StandingView[], inLog: (text: string) => boolean): StandingView[] {
  if (x.by === "tap" || x.conn || x.card || x.taskId || x.keepId || x.action === "ask_first" || !sayings.length) return [x];
  const held = (o: string) => !x.orgs?.length || x.orgs.includes(o);
  const out: StandingView[] = [];
  let had = new Set<string>(taps.filter((t) => t.createdAt < sayings[0]!.createdAt).flatMap((t) => t.orgs ?? []));
  let all = false;
  let unsure = false;
  for (const s of sayings) {
    // Said on a routine's round and lifted to its work since (D931): what places it had then isn't on record, so a
    // later saying gets only those it names.
    if (s.taskId) {
      unsure = true;
      continue;
    }
    const orgs = s.orgs ?? [];
    const added = orgs.filter((o) => !had.has(o) && held(o) && (!unsure || bareWords(s.text).includes(o.split("/")[0]!)));
    if (!orgs.length && !all && !x.orgs?.length) out.push({ ...s, orgs: undefined });
    else if (added.length) out.push({ ...s, orgs: added });
    if (!orgs.length) all = true;
    had = new Set([...had, ...orgs]);
  }
  const tapped = taps.flatMap((t) => ((orgs) => (orgs.length ? [{ ...t, orgs }] : []))((t.orgs ?? []).filter((o) => x.orgs?.includes(o))));
  if (out.length + tapped.length === 1 && within(x, out[0] ?? tapped[0]!)) return [x];
  if (!out.length && !tapped.length) return [x];
  const found = out.filter((s) => inLog(s.text));
  const kept = [...(found.length || tapped.length ? found : out), ...tapped];
  return kept.map((s, i) => ({ ...JSON.parse(JSON.stringify(s)), id: i === kept.length - 1 ? x.id : newId(), ...(x.usedAt ? { usedAt: x.usedAt } : {}) }));
}

/** D1227: finishing pull requests names where, whole owners or repositories, and the card whose Go kept it; anything else is not one. */
const goodFinish = (x: Pick<StandingView, "action" | "orgs" | "taskId" | "card">) => x.action !== "pr_finish" || (!!x.card && !x.taskId && !!x.orgs?.length && x.orgs.every((r) => /^[\w.-]+(\/[\w.-]+)?$/.test(r)));

/** D1120: a kept pr_ready names one Auto and whole repositories; anything wider is not one. */
const goodReady = (x: StandingView) => x.action === "pr_ready" && typeof x.keepId === "string" && !!x.keepId && !x.taskId && Array.isArray(x.orgs) && x.orgs.length > 0 && x.orgs.every((r) => /^[\w.-]+\/[\w.-]+$/.test(r));

export function openStanding(o: {
  log?: LogStore;
  dataDir: string;
  now?: () => Date;
  lang?: () => LangTag | undefined;
  /** D1282: reads whether a permission's words mean it. Absent (the store alone, in a test): every one is taken as it stands. */
  fits?: (s: StandingView) => Promise<RowRead>;
  /** D1282: the owner and repository a task works in. */
  whereOf?: (taskId: string) => { owner?: string; repo?: string };
  reviewOrgs?: () => string[];
  /** D499: a task still open (a permission kept for one task ends with it). */
  alive?: (taskId: string) => boolean;
  /** D596: the GitHub owners the person's tasks work in now: where a pr_open go holds when none were named. */
  taskOwners?: () => string[];
  /** The Auto (or routine) whose round this task is: what was said for all its rounds holds in each. */
  autoOf?: (taskId: string) => string | undefined;
  /** The Auto this task is a round of: said there, a take-back is for all its rounds. A task it only looks after is not one. */
  roundOf?: (taskId: string) => string | undefined;
}): StandingStore {
  const now = o.now ?? (() => new Date());
  const path = join(o.dataDir, STANDING_FILE);
  let st: File = { items: [], heard: {} };
  if (existsSync(path)) {
    try {
      const raw = JSON.parse(readFileSync(path, "utf8"));
      st = {
        items: Array.isArray(raw?.items)
          ? raw.items.filter((x: StandingView) => x && typeof x.id === "string" && (STANDING_ACTIONS.includes(x.action) || goodReady(x)) && goodFinish(x) && typeof x.text === "string" && (x.action !== "connection_write" || (typeof x.conn?.connectionId === "string" && typeof x.conn?.action === "string")))
          : [],
        heard: raw?.heard && typeof raw.heard === "object" ? raw.heard : {},
        ...(Array.isArray(raw?.back) ? { back: raw.back.filter((b: { action?: unknown; at?: unknown } | null) => typeof b?.action === "string" && typeof b.at === "string") } : {}),
        ...(raw?.split === true ? { split: true as const } : {}),
        ...(raw?.told && typeof raw.told === "object" ? { told: raw.told } : {}),
        ...(raw?.deploys && typeof raw.deploys === "object" ? { deploys: raw.deploys } : {}),
      };
    } catch (err) {
      console.warn(`[standing] ${path} is unreadable; starting with none:`, (err as Error).message);
    }
  }
  const subs = new Set<() => void>();
  const grants = new Set<(s: StandingView) => void>();
  const save = () => {
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(st, null, 2) + "\n", { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, path);
  };
  const finishes = (repo: string) => st.items.some((s) => s.action === "pr_finish" && (s.orgs!.includes(repo) || s.orgs!.includes(ownerOf(repo))));
  const changed = () => {
    if (st.deploys) st.deploys = Object.fromEntries(Object.entries(st.deploys).filter(([repo]) => finishes(repo)));
    try {
      save();
    } catch (err) {
      console.warn("[standing] couldn't save:", (err as Error).message);
    }
    for (const fn of subs) fn();
  };
  const inOrgs = (orgs: string[], w: { owner?: string; repo?: string }) => orgs.some((x) => (x.includes("/") ? x === w.repo?.toLowerCase() : x === w.owner?.toLowerCase()));
  const pointOf = (at: StepAt): Point => (typeof at === "string" ? { owner: ownerOf(at), repo: at.split("#")[0]! } : "keepRepo" in at ? { owner: ownerOf(at.keepRepo), repo: at.keepRepo } : "connectionId" in at ? { conn: at } : at);
  /** D1301: what they let go of a write its service says nothing about is those calls in that account; a take-back that names none of it ends both kinds. */
  const sameWrite = (r: KeptWrite, at: WriteAt | KeptWrite, back?: true): boolean => {
    if (r.connectionId !== at.connectionId || r.action !== at.action) return false;
    if (!r.unsaid) return (back || !at.unsaid) && (!r.account || r.account === at.account);
    const u = at.unsaid;
    if (!u) return false;
    if (u === true) return sameConn(r as ConnBound, at as ConnBound);
    return !!u.shape && !!r.who && r.who === u.who && !!r.form && r.form === u.form && !!r.shapes?.some((s) => sameCall(s, u.shape!));
  };
  const reaches = (r: Reach, at: Point, back?: true): boolean => {
    if (r.conn || at.conn) return !!r.conn && !!at.conn && sameWrite(r.conn, at.conn, back);
    if ((r.taskId && r.taskId !== at.taskId) || (r.keepId && r.keepId !== (at.keepId ?? (at.taskId ? o.autoOf?.(at.taskId) : undefined)))) return false;
    return !r.orgs?.length || inOrgs(r.orgs, at);
  };
  type Back = NonNullable<File["back"]>[number];
  /** A take-back is newer than these words. Said in one message, the narrower one stands; the very words that take it back keep nothing. */
  const after = (b: Back, s: StandingView) => b.at > s.createdAt || (b.at === s.createdAt && (width(s) >= width(b) || s.text === b.said));
  const does = (s: StandingView, b: Back) => effectsOf(s.action).includes(b.action);
  const placeOf = ({ taskId, orgs, keepId, conn }: Reach): Reach => ({ taskId, orgs, keepId, conn });
  /** The places it holds in, each as wide as it is said. */
  const spots = (s: StandingView): Point[] => ((more) => (s.taskId ? [{ taskId: s.taskId, ...o.whereOf?.(s.taskId), ...more }] : s.orgs?.length ? s.orgs.map((x) => ({ owner: ownerOf(x), ...(x.includes("/") ? { repo: x } : {}), ...more })) : [more]))({ keepId: s.keepId, conn: s.conn });
  /** Taken back wherever it would hold: it lets nothing go. */
  const over = (s: StandingView) => !!st.back?.some((b) => does(s, b) && after(b, s) && spots(s).every((at) => reaches(b, at, true)));
  /** D1282: taken back, with the time and the place of the words that did. What is left that lets nothing go is gone. The last few hundred are plenty. */
  const end = (b: Back): StandingView[] => {
    // "Ask me first" is no permission: its end is just that, and the same words may start it again.
    if (b.action !== "ask_first") st.back = [...(st.back ?? []), b].slice(-500);
    const gone = st.items.filter(b.action === "ask_first" ? (x) => x.action === b.action && (!b.taskId || x.taskId === b.taskId) : over);
    st.items = st.items.filter((x) => !gone.includes(x));
    return gone;
  };
  if (!st.split) {
    st.split = true;
    const taps = () => (o.log ? tapsIn(o.log, o.lang?.()) : new Map<string, StandingView[]>());
    let tapped: Map<string, StandingView[]> | undefined;
    let words: string[] | undefined;
    const inLog = (text: string) => (words ??= o.log ? personWords(o.log) : []).some((w) => w.includes(bareWords(text)));
    const before = st.items;
    st.items = before.flatMap((x) => {
      const sayings = Object.values(st.heard).flatMap((h) => (h?.kind === "kept" && h.standing?.id === x.id ? [h.standing] : [])).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      if (!sayings.length) return [x];
      return splitSayings(x, sayings, (tapped ??= taps()).get(x.id) ?? [], inLog);
    });
    if (before.some((x, i) => st.items[i] !== x) || before.length !== st.items.length) {
      console.log(`[standing] ${before.length} kept permission(s) are now ${st.items.length}: each saying with its own places`);
      try {
        copyFileSync(path, `${path}.before-split`);
        chmodSync(`${path}.before-split`, 0o600);
        save();
      } catch (err) {
        console.warn("[standing] couldn't save:", (err as Error).message);
      }
    }
  }
  const ownerOf = (ref: string) => ref.split("/")[0]!.toLowerCase();
  /** D499: a permission kept for one task holds while that task is open. */
  // "Ask me first" ends only when they take it back (D1222): their work goes on after a task says it is done.
  const live = (s: StandingView) => !s.taskId || s.action === "ask_first" || !o.alive || o.alive(s.taskId);

  const asksFirst = (taskId?: string) => {
    // Said in one of an Auto's rounds, it is about every round of it, and outlives that one.
    const auto = taskId ? o.autoOf?.(taskId) : undefined;
    return st.items.find((s) => s.action === "ask_first" && (!s.taskId || s.taskId === taskId || (!!auto && o.autoOf?.(s.taskId) === auto)));
  };
  /** The one line said at a step's first use was said already: another saying of the same step doesn't say it again. */
  const usedBefore = (action: StandingAction, taskId?: string) => ((x) => (x?.usedAt ? { usedAt: x.usedAt } : {}))(st.items.find((x) => x.action === action && x.taskId === taskId && x.usedAt));
  /** Words of theirs that were never read: kept before D1282. A tap, a card's Go and "ask me first" need no reading. */
  const unread = (s: StandingView) => !!o.fits && s.read === undefined && s.by !== "tap" && !s.card && s.action !== "ask_first";
  const usable = (s: StandingView) => !unread(s) && s.read !== false;
  /** Every permission that is for this one effect there and wasn't taken back since, the nearest first. */
  const matching = (effect: StandingAction, at: StepAt): StandingView[] => {
    const ready = typeof at === "object" && "keepRepo" in at;
    return st.items
      .filter((s) => effectsOf(s.action).includes(effect) && live(s) && (ready ? goodReady(s) : s.action !== "pr_ready"))
      .filter((s) => ((p) => reaches(s, p) && !st.back?.some((b) => b.action === effect && reaches(b, p, true) && after(b, s)))(ready ? { ...pointOf(at), keepId: s.keepId! } : pointOf(at)))
      .sort((a, b) => width(a) - width(b) || Number(a.action !== effect) - Number(b.action !== effect));
  };
  /** The one that lets this step go there: every effect of it is let go. */
  const going = (action: StandingAction, at: StepAt): StandingView | undefined => ((each) => (each.every(Boolean) ? each[0] : undefined))(effectsOf(action).map((e) => matching(e, at).find(usable)));
  const reading = new Map<string, Promise<void>>();
  let busy = 0;
  const waiting: (() => void)[] = [];
  const read = (s: StandingView) => {
    const have = reading.get(s.id);
    if (have) return have;
    const p = (async () => {
      while (busy >= 2) await new Promise<void>((r) => waiting.push(r));
      busy++;
      try {
        const r = await o.fits!(s);
        // Taken back or said anew while it was read: nothing to note.
        if (r === "unread" || !st.items.includes(s)) return;
        const less = typeof r === "object" ? r : undefined;
        // Words that reach less far make the permission what they say, once.
        st.items = st.items.map((x) => (x === s ? { ...s, ...less, read: r === "fits" || !!less } : x));
        if (r === "nobody") st.told = { ...st.told, [`doubt:${s.id}`]: now().toISOString() }; // not their words: never said back as theirs
        changed();
      } catch (err) {
        console.warn(`[standing] ${s.id} couldn't be read: ${(err as Error).message}`);
      } finally {
        busy--;
        reading.delete(s.id);
        waiting.shift()?.();
      }
    })();
    reading.set(s.id, p);
    return p;
  };
  const store: StandingStore = {
    list: () => st.items.filter(live),
    async settled(action, at, until) {
      const goes = () => !!going(action, at);
      const rows = [...new Set(effectsOf(action).flatMap((e) => ((m) => (m.some(usable) ? [] : m.filter(unread)))(matching(e, at))))];
      if (goes() || !rows.length) return;
      const wait = Math.min(READ_WAIT_MS, (until ?? Infinity) - Date.now());
      if (wait <= 0) return void rows.forEach((s) => void read(s));
      await new Promise<void>((done) => {
        const t = setTimeout(done, wait);
        let left = rows.length;
        for (const s of rows) void read(s).then(() => (--left === 0 || goes()) && (clearTimeout(t), done()));
      });
    },
    holds(s, ask) {
      if (ask && unread(s)) void read(s);
      return usable(s);
    },
    maybe: (action, at) => effectsOf(action).every((e) => matching(e, at).some((s) => s.read !== false)),
    doubt(action, at) {
      const s = matching(action, at).find((x) => x.read === false && !st.told?.[`doubt:${x.id}`]);
      if (!s) return "";
      store.once(`doubt:${s.id}`);
      return DOUBT[(o.lang?.() ?? "zh").startsWith("zh") ? "zh" : "en"].replace("{said}", () => s.text);
    },
    asksFirst,
    allows: (action, ref) => (asksFirst() ? undefined : going(action, ref)),
    covers: (action, at) => (asksFirst(at.taskId) ? undefined : going(action, at)),
    coversWrite: (connectionId, action, account, fit) => (asksFirst(fit?.taskId) ? undefined : going("connection_write", { connectionId, action, ...(account ? { account } : {}), ...(fit?.unsaid ? { unsaid: fit.unsaid } : {}) })),
    tapWrite(conn, at, label) {
      if (!conn.connectionId || !conn.action) return undefined;
      if (conn.unsaid && !(conn.at && conn.who && conn.form && conn.shapes?.length)) return undefined;
      const had = st.items.find((x) => x.action === "connection_write" && x.conn && sameConn(x.conn, conn));
      const may = had && usable(had) && !over(had);
      if (may && !conn.unsaid) return had;
      if (may) {
        // Another way of writing there, seen on its own card: one permission, not a second line in Settings.
        const before = had.conn!.form === conn.form ? (had.conn!.shapes ?? []) : [];
        had.conn = { ...conn, shapes: [...new Set([...before, ...conn.shapes!])].slice(-SHAPES_MAX) };
        changed();
        return had;
      }
      // Their tap is the strongest word there is: whatever was read of older words, it keeps this.
      st.items = st.items.filter((x) => x !== had);
      const kept: StandingView = { id: `st_${randomBytes(5).toString("hex")}`, action: "connection_write", conn: { ...conn }, text: label.slice(0, 80), createdAt: at, by: "tap" };
      st.items = [...st.items, kept];
      changed();
      return kept;
    },
    tap(action, where, at, label, opts) {
      if (!STANDING_ACTIONS.includes(action) || action === "connection_write" || action === "pr_finish" || action === "ask_first") return undefined;
      const orgs = [...new Set(where.map((x) => x.toLowerCase()).filter(Boolean))];
      if (!orgs.length) return undefined; // a tap holds where the card acted, never everywhere
      const kept: StandingView = { id: newId(), action, orgs, text: label.slice(0, 80), createdAt: at, by: "tap", ...usedBefore(action) };
      const had = st.items.find((x) => within(kept, x) && usable(x) && (!opts?.at || matching(action, opts.at).includes(x)));
      if (had) return had; // one that lets nothing go is no answer to a tap (D1282)
      st.items = [...st.items.filter((x) => !(x.by === "tap" && within(x, kept))), kept];
      changed();
      if (!opts?.quiet) for (const fn of grants) fn(kept);
      return kept;
    },
    hear(key, s, at, seq) {
      if (st.heard[key]) return undefined;
      if (!STANDING_ACTIONS.includes(s.action)) return undefined;
      if (s.kind === "grant" && s.action === "pr_finish") return undefined; // only its own card's Go (keepFinish)
      if (s.kind === "revoke") {
        // Said in a round of an Auto, it is for every round of it, whatever the permission was kept for; said to one task it looks after, for that one.
        const auto = s.taskId && !s.conn && s.action !== "ask_first" ? o.roundOf?.(s.taskId) : undefined;
        const gone = end({ action: s.action, at, said: s.quote, ...(auto ? { keepId: auto } : placeOf(s)) });
        st.heard[key] = { kind: "revoked", text: gone[0]?.text ?? s.quote };
        changed();
        return { revoked: gone, ...(auto ? { auto } : {}) };
      }
      // D774 (#353): a connection write: one go per connection, action and account; taken back by the same bound.
      if (s.action === "connection_write") {
        if (!s.conn?.connectionId || !s.conn.action) return undefined;
        if (s.conn.unsaid) return undefined; // D1301: only their tap on its card (tapWrite)
        const conn = s.conn;
        const had = st.items.find((x) => x.action === "connection_write" && x.conn && sameConn(x.conn, conn));
        const kept: StandingView = {
          id: had?.id ?? `st_${randomBytes(5).toString("hex")}`,
          action: "connection_write",
          // Said again: their newest words; an Undo they named before stays unless they named another.
          conn: { ...conn, ...(conn.inverse ? {} : had?.conn?.inverse ? { inverse: had.conn.inverse } : {}) },
          text: s.quote,
          read: true,
          createdAt: at,
          ...(seq !== undefined ? { seq } : {}),
          ...(had?.usedAt ? { usedAt: had.usedAt } : {}),
        };
        if (over(kept)) return undefined;
        st.items = [...st.items.filter((x) => x.id !== kept.id), kept];
        st.heard[key] = { kind: "kept", standing: kept };
        changed();
        for (const fn of grants) fn(kept);
        return { kept };
      }
      // Bounded by the orgs named, else by where the review routine looks now (a later org asks first).
      // Said again (D1282): its own permission, its own places and time. Before, one row took every place under the
      // newest words: words about one owner stood beside another they never named.
      // D415: a comment on issues names its owners or holds wherever the person's issues are.
      // D499: one kept for a task is its own (the task bounds it; owners don't apply).
      // D596: a pr_open go names owners or repos, else holds where the person's tasks work now.
      const fallback = s.action === "pr_review" ? (o.reviewOrgs?.() ?? []) : s.action === "pr_open" ? (o.taskOwners?.() ?? []) : [];
      const orgs = s.taskId || s.keepId ? [] : (s.orgs ?? fallback.map((x) => x.toLowerCase()));
      const bound = [...new Set(orgs)];
      const fresh: StandingView = {
        id: newId(),
        action: s.action,
        ...(bound.length ? { orgs: bound } : {}),
        ...(s.taskId ? { taskId: s.taskId, ...(s.taskTitle ? { taskTitle: s.taskTitle.slice(0, 80) } : {}) } : {}),
        ...(s.keepId ? { keepId: s.keepId, keepTitle: (s.keepTitle ?? "").slice(0, 80) } : {}),
        text: s.quote,
        read: true,
        createdAt: at,
        ...(seq !== undefined ? { seq } : {}),
        ...usedBefore(s.action, s.taskId),
      };
      if (over(fresh)) return undefined;
      const covered = st.items.filter((x) => within(x, fresh));
      const kept = covered[0] ? { ...fresh, id: covered[0].id } : fresh;
      st.items = [...st.items.filter((x) => !covered.includes(x)), kept];
      st.heard[key] = { kind: "kept", standing: kept };
      changed();
      for (const fn of grants) fn(kept);
      return { kept };
    },
    keepReady(a) {
      const kept: StandingView = { id: newId(), action: "pr_ready", keepId: a.keepId, keepTitle: a.keepTitle.slice(0, 80), orgs: [...new Set(a.repos.map((r) => r.toLowerCase()))], text: a.quote, read: true, createdAt: a.at, ...(a.seq !== undefined ? { seq: a.seq } : {}) };
      if (!goodReady(kept) || over(kept)) return undefined;
      st.items = [...st.items.filter((x) => !within(x, kept)), kept];
      changed();
      return kept;
    },
    keepFinish(a) {
      const key = `card:${a.card}`;
      if (st.heard[key]) return undefined; // kept already, and perhaps taken back since
      const kept: StandingView = { id: `st_${randomBytes(5).toString("hex")}`, action: "pr_finish", orgs: [...new Set(a.orgs.map((x) => x.toLowerCase()))], text: a.quote, createdAt: a.at, card: a.card, ...(a.seq !== undefined ? { seq: a.seq } : {}) };
      if (!goodFinish(kept)) return undefined;
      // Each keeps its own words; one that reaches no further than this card is replaced by it.
      const within = (x: StandingView) => x.action === "pr_finish" && x.orgs!.every((o) => kept.orgs!.includes(o));
      st.items = [...st.items.filter((x) => !within(x)), kept];
      st.heard[key] = { kind: "kept", standing: kept };
      changed();
      for (const fn of grants) fn(kept);
      return kept;
    },
    deploys: (repo) => st.deploys?.[repo.toLowerCase()],
    keepDeploys(repo, answer) {
      st.deploys = { ...st.deploys, [repo.toLowerCase()]: answer };
      changed();
    },
    readyGoes: (keepId) => (asksFirst() ? [] : st.items).filter((x) => goodReady(x) && x.keepId === keepId && store.holds(x, true)),
    revoke(id, at) {
      const gone = st.items.find((x) => x.id === id);
      if (!gone) return false;
      st.items = st.items.filter((x) => x !== gone);
      end({ action: gone.action, at: at ?? now().toISOString(), ...placeOf(gone) });
      changed();
      return true;
    },
    takenBack: (action, at, saidAt) => !!st.back?.some((b) => effectsOf(action).includes(b.action) && b.at >= saidAt && reaches(b, pointOf(at), true)),
    once(key) {
      if (st.told?.[key]) return false;
      st.told = { ...st.told, [key]: now().toISOString() };
      changed();
      return true;
    },
    firstUse(id) {
      const s = st.items.find((x) => x.id === id);
      if (!s || s.usedAt) return false;
      s.usedAt = now().toISOString();
      changed();
      return true;
    },
    onChange(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    onGrant(fn) {
      grants.add(fn);
      return () => grants.delete(fn);
    },
  };
  return store;
}
