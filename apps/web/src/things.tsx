// D1263 (design/tasks-page.md): the Tasks page by the things the person asked for. One thing is drawn once, by what it
// asks of them: a raised card asks, a row on the sheet moves or has stopped, a line on the paper waits, a ticked line got
// done. The only headings are the person's own groups, what is under none, and what got done today. What a thing is and
// how it stands is core's (`OnHand.things`, D1259); where it stands on the page is things-view.ts. A home that doesn't
// know things keeps the rows of tasks (onhand.tsx).
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { plainWords, type TaskGroupView, type EvidenceRef, type ThingAsk, type ThingView } from "@ducter/protocol";
import { nameWidth, shortTitle } from "@ducter/protocol/src/names.ts";
import { useResting } from "./alive.tsx";
import { A } from "./app.ts";
import { useSwipeAway, type Finished } from "./away.tsx";
import { Btn, Chev, Facts, IconBtn, TaskLink } from "./controls.tsx";
import { BesideGlyph, openAlone, openGroup, sideBySide } from "./desk.tsx";
import { autoAskLead, K, openKeep } from "./keep.tsx";
import { thingsWide } from "./wide.ts";
import { splitOutcome, stamp } from "./format.ts";
import { markdown } from "./markdown.ts";
import { MediaBlock } from "./media.tsx";
import { storyFold, storyItems, type StoryItem } from "./story.ts";
import { goWords, taskInTurn, taskSlots, waitingSends, YouWords } from "./transcript.tsx";
import { waitCaption, waitLine } from "./work.tsx";
import { AskActs, AskReply, CALL_LIVE, Carded, finishedOf, FIND_FROM, FindGlyph, FoldLine, GroupCard, groupsOn, L, moodOf, narrowedTo, NeedCard, NeedRow, needsLoose, openFind, OtherAskRow, OwnAskRow, PastLinks, pickClick, replying, rowFix, soon, TodoGroup, TodoPart, waitsForYou, type Room } from "./onhand.tsx";
import { ensureSteps } from "./onhand-brief.tsx";
import { ArrangeMenu, arrangeShown, filterCount } from "./onhand-list.tsx";
import { PartnerMark } from "./partners.tsx";
import { CallRow } from "./phone.tsx";
import { ThingMark } from "./row.tsx";
import { partnerHere, rowSays, signOf } from "./row-says.ts";
import { statusOf } from "./seen.ts";
import { sidebarView } from "./sidebar.tsx";
import { attention, finished, reportOf, type DecisionState, type Task } from "./store.ts";
import { asksStill, holdJoins, thingBlocks, type Block, type Placed, type Row, type Weight } from "./things-view.ts";
import { Avatar, DecisionCard, placeItems, ProofLine } from "./views.tsx";

const t = (key: string, ...args: unknown[]) => A.L.t(key, ...args);
const n1 = (key: string, n: number) => t(n === 1 ? `${key}.one` : key, n);

/** Whether the page stands by things: a home that knows them, and nothing narrowing or arranging it another way. */
export const thingsShown = (lens: string, room: Room, find = L.find): boolean =>
  (room === "phone" || (room === "side" && thingsWide())) && !!A.S.onHand?.things && L.by === "state" && !L.compact && !find.trim() && !lens && !L.group && filterCount(L.tfilter, L.source) === 0;

/** The phone's page stands by things now. */
export const thingsHere = (): boolean => thingsShown(narrowedTo(), "phone");

/** The thing a task belongs to, when the home says so. */
export const thingOf = (taskId: string): ThingView | undefined => A.S.onHand?.things?.list.find((x) => x.tasks.includes(taskId) || x.main === taskId);

const taskOf = (id: string | undefined) => (id ? A.S.tasks.get(id) : undefined);
const nameOf = (x: ThingView) => shortTitle(x.name) || t("task.unknown");

/** The most columns of a question a card shows whole. */
const ASK_MAX = 160;

/** An open question of it that is still open here: the stream may be ahead of the snapshot. */
function stillAsks(a: ThingAsk): boolean {
  if (a.decisionId && A.S.decisions.get(a.decisionId)?.resolved) return false;
  const task = taskOf(a.taskId);
  return !task || waitsForYou(task) || asksStill(a, attention(task));
}
const asksOf = (x: ThingView): ThingAsk[] => (x.state === "needs_you" ? (x.asks ?? []).filter(stillAsks) : []);

/** The question by itself, never cut: the short one taken from its own words, or its words when they are short. */
function askWhole(a: ThingAsk, d: DecisionState | undefined): string {
  // A wait of a task's own is said as what they can do; the press only opens it.
  if (a.act && !a.decisionId) return t("things.act", a.act);
  const q = plainWords(d?.said || (d && !autoAskLead(d) && !d.cal ? d.question : "")).trim();
  if (a.short && !barely(a.short, q)) return a.short;
  return q && !q.includes("\n") && nameWidth(q) <= ASK_MAX ? q : "";
}
/** Taking a word or two out of a question makes it no shorter to read, only less of a question. */
const barely = (short: string, whole: string) => !!whole && nameWidth(whole) <= ASK_MAX && nameWidth(short) > nameWidth(whole) * 0.75;
/** The short question of an ask on this page, when its words begin with something else. */
export const askShort = (d: DecisionState): string => ((s) => (s && !barely(s, plainWords(d.said || d.question).trim()) ? s : ""))(d.taskId ? thingOf(d.taskId)?.asks?.find((a) => a.decisionId === d.decisionId)?.short : "");

/** Something to decide; a task that only stopped, or didn't work out, asks for a tap and not for an answer. */
const isQuestion = (a: ThingAsk) => ((x) => !x || (attention(x) !== "failed" && x.card?.truth?.needs !== "stopped"))(taskOf(a.taskId));

function weigh(x: ThingView): Weight {
  if (x.state === "needs_you") {
    const asks = asksOf(x);
    return !asks.length ? "moving" : asks.some(isQuestion) ? "needs" : "stuck";
  }
  if (x.state === "failed") return "stuck";
  if (x.state === "working") return "moving";
  if (x.state === "done") return "done";
  return "waiting";
}

const isPinned = (x: ThingView) => sidebarView().pins.some((p) => (p.kind === "task" && (p.id === x.main || x.tasks.includes(p.id))) || (p.kind === "keep" && p.id === x.auto));

/** The task whose words it says now: the one that asks, or is at work, or waits; its main one first. */
function frontOf(x: ThingView, w: Weight): Task | undefined {
  const main = taskOf(x.main);
  const tasks = x.tasks.map((id) => A.S.tasks.get(id)).filter((y): y is Task => !!y);
  if (w === "needs" || (w === "stuck" && x.asks?.length)) return taskOf((asksOf(x).find(isQuestion) ?? asksOf(x)[0])?.taskId);
  if (w === "moving") return x.now?.length && !x.now.includes(x.main ?? "") ? taskOf(x.now.at(-1)) : (main ?? tasks.at(-1));
  if (w === "waiting") return main && !["done", "failed"].includes(signOf(main)) ? main : (tasks.find((y) => ["waiting", "rounds", "stopped"].includes(signOf(y))) ?? main);
  return main ?? tasks.at(-1);
}

/** A link in a task's own words is its words: a line has no room for an address. */
const plain = (s: string) => s.replace(/\[([^\]]+)\]\([^)\s]*\)?/g, "$1");
const says = (x: Task) => ((s) => ({ ...s, sentence: plain(s.sentence) }))(rowSays(x, { room: "phone" }));

/** What a waiting one waits for, in one short line: as core says it, and never a report's sentence in its place. Words
 *  too long for the line stay in the opened thing. */
function waitSays(x: ThingView): string {
  const w = x.wait;
  if (x.left) return t("subject.left");
  if (w?.aside) return t("things.wait.aside");
  if (w?.line) return w.line;
  // A wait that was set in few words says what has to come true ("the home page is live"); core's own name a thing.
  if (w?.what) return x.tasks.some((id) => taskOf(id)?.card?.truth?.wait?.says === w.what) ? waitLine(w.what) : t("things.wait.for", w.what);
  if (w?.at) return t("things.wait.at", soon(w.at));
  if (w?.long) return t("things.wait.some");
  if (x.failing?.length) return failSays(x);
  if (x.via) return t("things.via", x.via.name);
  if (x.checking) return t("things.checking");
  return t(x.state === "stopped" ? "things.stopped" : w ? "things.wait.none" : "things.wait.some");
}

/** Failed checks, with what happens next (D1260), in the words every list has for them. */
const failSays = (x: ThingView): string => t(`onhand.prs.failing.${x.failing!.some((f) => f.on) ? "on" : (x.failing!.find((f) => f.next)?.next ?? "none")}`);

/** Its one sentence, never empty for one that moves. */
export function thingSays(x: ThingView, w = weigh(x), now = Date.now()): string {
  const front = frontOf(x, w);
  if (w === "waiting") return waitSays(x);
  if (w === "moving") {
    // Being fixed is said only while a task is on it; one at work on something else says that.
    if (x.failing?.some((f) => f.on)) return failSays(x);
    if (x.workDone) return t(x.checking ? "things.checking" : "things.rest");
    // What it does now, as core says it in one short phrase; else the state alone, never a report's front half.
    if (x.doing) return x.doing;
    if (front && signOf(front) === "working") return t("things.busy");
    return (x.via ? t("things.via", x.via.name) : t(now - Date.parse(x.askedAt) < 10 * 60_000 ? "things.new" : "things.quiet"));
  }
  const came = front ? says(front).sentence : "";
  // Done is one line: its report when that is short, never the front half of a longer one ("fixed, but not tried yet").
  return w === "done" && nameWidth(came) > DONE_MAX ? t("things.done") : came;
}
/** The most columns of what a finished one came to, beside its name. */
const DONE_MAX = 28;

// ---------- the page ----------

/** Where each thing stood when the page was opened, what each was at the last look, and the waits opened. */
const placed: Placed = new Map();
/** What each was when last drawn, for one that joins another while they look. */
const drawn = new Map<string, ThingView>();
/** Two quiet minutes: long enough that no row moves under a reader. */
const SETTLE_MS = 120_000;
const afresh = () => (placed.clear(), was.clear(), drawn.clear());
const was = new Map<string, Weight>();
const madeAt = new Map<string, number>();
const opened = new Set<string>();
let earlierOn = false;

/** The partner over the page: how the whole stands in one sentence, and one quieter line under it. Its numbers are
 *  core's, things and never tasks. */
export function ThingsHead({ room }: { room: Room }) {
  const { counts: n, back } = A.S.onHand!.things!;
  const mood = moodOf([n.needs_you + n.failed, n.working, n.waiting, n.done_today]);
  const say = n.needs_you ? n1("things.say.needs", n.needs_you) : n.failed ? n1("things.say.failed", n.failed) : t(`things.say.${n.working ? "working" : n.waiting ? "waiting" : n.done_today ? "done" : "idle"}`);
  const since = back ? [back.done.length ? t("things.back.done", back.done.length) : "", back.failed?.length ? t("things.back.failed", back.failed.length) : "", back.told?.line ?? ""].filter(Boolean) : [];
  const now = [n.needs_you && n.failed && t("things.sub.failed", n.failed), n.working && t("things.sub.working", n.working), n.waiting && t("things.sub.waiting", n.waiting), n.done_today && t("things.sub.done", n.done_today)].filter((s): s is string => !!s);
  const side = room === "side";
  const talking = side && A.route.name === "conv";
  // Beside what is open, the partner is the door to the conversation, and its own field stays in sight (0 of 8 pressed
  // the face alone to talk to it, 24 of 24 found the field).
  const talk = () => (A.go({ name: "conv" }), setTimeout(() => A.command("composer"), 60)); // once the conversation stands
  return (
    <div class={`oh-head m-${mood}${talking ? " on" : ""}`}>
      {side ? (
        <button type="button" class="oh-face" aria-label={t("nav.conversation")} aria-current={talking ? "page" : undefined} onClick={() => A.go({ name: "conv" })}>
          <Avatar size={56} state={mood} who={A.speakerFor().name} wear={A.shownWear()} />
        </button>
      ) : (
        <span class="oh-face">
          <Avatar size={64} state={mood} who={A.speakerFor().name} wear={A.shownWear()} />
        </span>
      )}
      <div class="oh-words">
        <p class="oh-say" aria-live="polite">
          {say}
        </p>
        {since.length ? <p class="oh-sub">{since.join(A.L.style.spaced ? " " : "")}</p> : now.length > 0 && <p class="oh-sub"><Facts items={now} /></p>}
      </div>
      {side && !talking && (
        <button type="button" class="tw-talk" onClick={talk}>
          {t("composer.placeholder.short", A.speakerFor().name)}
        </button>
      )}
    </div>
  );
}

/** The bar holds Find and one ⋯ here: the places are in it, with how the page is arranged. */
export const thingsBar = (): boolean => thingsShown(narrowedTo(), "phone", "");

/** The bar's Find, once there is enough to look through, and ⋯ (by project, Compact, filter, views; the other places). */
export function ThingsTools({ side }: { /** Beside what is open (D1263): Find stands by itself there and the places are in the bar. */ side?: boolean }) {
  if (!side && !thingsBar()) return null;
  const tasks = A.S.board().lanes.slice(0, 4).flat();
  return (
    <>
      {!side && tasks.length >= FIND_FROM && (
        <IconBtn cls="find-open" label={t("onhand.find.placeholder")} onClick={openFind}>
          <FindGlyph />
        </IconBtn>
      )}
      <ArrangeMenu dots {...(side ? {} : { places: placeItems() })} arrange={arrangeShown()} tasks={tasks} filter={L.tfilter} source={L.source} onFilter={(f) => ((L.tfilter = f), A.changed())} onSource={(x) => ((L.source = x), A.changed())} />
    </>
  );
}

/** The door to a thing: its main task's page, or its Auto's. */
export function openThing(x: ThingView, room: Room) {
  if (x.auto) return openKeep(x.auto);
  const id = x.main ?? x.tasks[0];
  if (!id) return;
  L.focus = id;
  openAlone();
  A.go({ name: "task", id, full: room !== "phone" });
}
/** It is what stands beside the list, or a part of it does. */
const isOpen = (x: ThingView) => (A.route.name === "task" ? x.tasks.includes(A.route.id) || x.main === A.route.id : A.route.name === "onhand" && !!x.auto && x.auto === K.open);
const ThingLink = ({ x, room, cls, children }: { x: ThingView; room: Room; cls: string; children: ComponentChildren }) => {
  const id = x.main ?? x.tasks[0] ?? "";
  return (
    <TaskLink class={cls} id={id} current={room === "side" && isOpen(x)} full={room !== "phone"} {...(x.auto ? { href: `#keep=${encodeURIComponent(x.auto)}` } : {})} onPick={(e) => pickClick(e, id, room)} onOpen={() => openThing(x, room)}>
      {children}
    </TaskLink>
  );
};

/** A small pin: it leads its place in the list. */
const Pin = () => (
  <span class="th-pin">
    <span class="sr">{t("things.pinned")}</span>
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="currentColor">
      <path d="M10 1.5 14.5 6l-1 1-.8-.2-2.6 2.6.1 2.700-1.100 1.100L6 10.100l-3.600 3.600-.7-.7L5.300 9.400 2.200 6.300l1.100-1.100 2.700.1L8.600 2.700 8.500 2z" />
    </svg>
  </span>
);

/** Whose it is, when it isn't the partner the person is with. */
const other = (x: ThingView) => (A.manyPartners() && x.persona !== partnerHere() ? x.persona : undefined);

const STATE: Record<Weight, string> = { needs: "lane.needs_you", stuck: "things.st.stuck", moving: "lane.working", waiting: "lane.waiting", done: "lane.done" };

/** A finished one leaves by a swipe, as a task's row does (D454): with every task of it, once none is open. */
function finOf(x: ThingView, w: Weight): Finished | undefined {
  if (x.auto || (w !== "done" && x.state !== "failed")) return undefined;
  const all = x.tasks.map((id) => taskOf(id)).map((y) => y && finishedOf(y));
  return all.length && all.every(Boolean) ? { name: nameOf(x), taskIds: x.tasks, failedIds: all.flatMap((f) => f!.failedIds), openId: x.main ?? x.tasks[0] } : undefined;
}

/** A line on the paper. What gets done on the sheet stays the row it was: nothing under it moves. */
const onPaper = (r: Row) => (r.at === "waiting" || r.at === "done") && (r.now === "waiting" || r.now === "done");

/** One thing, by its weight now, in the place it had when the page was opened. */
function Thing({ r, room }: { r: Row; room: Room }) {
  const { thing: x, now: w } = r;
  const rest = useResting();
  const ref = useRef<HTMLDivElement>(null);
  useSwipeAway(ref, finOf(x, w));
  const front = frontOf(x, w);
  const working = w === "moving";
  // What it is on comes from the steps of the task at work: ask once for them.
  useEffect(() => void (working && front && ensureSteps(front)), [front?.id, working, A.S.welcomed]);
  // It finished while they looked: its mark presses in once, where it stands.
  if (w === "done" && was.has(x.id) && was.get(x.id) !== "done") madeAt.set(x.id, Date.now());
  was.set(x.id, w);
  const made = Date.now() - (madeAt.get(x.id) ?? 0) < 900;
  const name = nameOf(x);
  const asks = asksOf(x);
  const has = [...x.tasks, ...asks.map((y) => y.decisionId)].filter(Boolean).join(" ");
  const ask = asks.find(isQuestion) ?? asks[0];
  const said = front ? says(front) : undefined;
  if (w === "needs" && ask) {
    const d: DecisionState | undefined = ask.decisionId ? A.S.decisions.get(ask.decisionId) : undefined;
    const item = front ? undefined : A.S.onHand?.truth?.needsYou.find((y) => (ask.decisionId ? y.decisionId === ask.decisionId : !!x.auto && y.keepId === x.auto));
    const go = () => (ask.taskId && !x.auto ? A.go({ name: "task", id: ask.taskId, full: room === "full" }) : openThing(x, room));
    const fix = front && !d ? rowFix(front, "needs", name, room) : { d, acts: <AskActs d={d} yes={ask.yes ?? ""} about={name} onOpen={go} />, hov: false };
    const whole = askWhole(ask, d);
    // Beside the list the question is answered where it opens: the row says it, and only that it waits once it is open.
    const beside = room === "side";
    const q = (beside && isOpen(x) && t("things.asks.here")) || whole || said?.sentence || (d ? autoAskLead(d) || d.question : "") || item?.waitsFor || item?.line || t("needs.ask.generic");
    return (
      <NeedCard
        id={x.id}
        has={has}
        name={name}
        persona={other(x)}
        ask={q}
        whole={!!whole}
        d={beside ? undefined : fix.d}
        acts={beside ? undefined : fix.acts ?? <AskActs about={name} onOpen={() => openThing(x, room)} />}
        more={asks.length > 1 ? t("things.asks.more", asks.length - 1) : undefined}
        link={(cls, inner) => (
          <ThingLink x={x} room={room} cls={cls}>
            {inner}
          </ThingLink>
        )}
      />
    );
  }
  const mark = <ThingMark k={x.state === "done" ? "done" : w} auto={!!x.auto} rest={rest} made={made} />;
  const say = thingSays(x, w);
  const head = (
    <>
      <span class="sr">{t(STATE[w])}</span>
      <span class="th-n">
        {name}
        {r.pinned && <Pin />}
        <PartnerMark persona={other(x)} />
      </span>
    </>
  );
  if (onPaper(r))
    return (
      <div ref={ref} class={`thing-line k-${w}${made ? " made" : ""}`} data-row={x.id} data-has={has}>
        <ThingLink x={x} room={room} cls="tl-main">
          {mark}
          <span class="tl-tx">
            {head}
            {say && <span class={`tl-w${front && statusOf(front.id, attention(front), front.card?.updatedAt) === "new" && w === "done" ? " new" : ""}`}>{say}</span>}
          </span>
        </ThingLink>
      </div>
    );
  const fix = w === "stuck" && front ? rowFix(front, signOf(front), name, room) : undefined;
  return (
    <div ref={ref} class={`thing-item k-${w}`} data-row={x.id} data-has={has}>
      <ThingLink x={x} room={room} cls="ti-main">
        {mark}
        <span class="ti-tx">
          <span class="ti-1">
            {head}
            {said?.time && <span class="tm">{said.time}</span>}
          </span>
          {say && (
            <span key={working ? say : ""} class={`ti-say${A.S.onHand?.things?.back?.changed?.includes(x.id) ? " new" : ""}${working ? " now" : ""}`}>
              {say}
            </span>
          )}
        </span>
      </ThingLink>
      {replying(fix?.d) ? <AskReply d={fix.d} about={name} /> : fix?.acts && <span class="ti-acts">{fix.acts}</span>}
    </div>
  );
}

/** A wait of no task (a reminder, something watched for): a line like any other that waits. One that looks by itself can be ended here. */
function LooseLine({ w }: { w: ReturnType<typeof A.S.armedWaiters>[number] }) {
  const live = !!(w.check || w.event);
  return (
    <div class="thing-line k-waiting">
      <div class="tl-main still">
        <ThingMark k="waiting" />
        <span class="tl-tx">
          <span class="sr">{t("lane.waiting")}</span>
          <span class="th-n">{live ? waitLine(w.reason) : w.reason}</span>
          {waitCaption(w) && <span class="tl-w">{waitCaption(w)}</span>}
        </span>
        {live && <Btn kind="text" size="sm" label={t("wait.cancel")} about={w.reason} onClick={() => A.waiterAction(w.waiterId, "cancel")} />}
      </div>
    </div>
  );
}

/** The things under one heading, on what each stands on: cards, the sheet, the paper. */
function Things({ b, room, after }: { b: Block; room: Room; after?: ComponentChildren }) {
  const on = (r: Row) => (r.now === "needs" ? "card" : onPaper(r) ? "paper" : r.at === "waiting" || r.at === "done" ? "lone" : "sheet");
  const runs: { on: string; rows: Row[] }[] = [];
  for (const r of [...b.rows, ...(opened.has(b.key) ? b.folded : [])]) {
    const k = on(r);
    const last = runs.at(-1);
    if (last && last.on === k && (k === "sheet" || k === "paper")) last.rows.push(r);
    else runs.push({ on: k, rows: [r] });
  }
  const one = (r: Row) => <Thing key={r.thing.id} r={r} room={room} />;
  return (
    <>
      {runs.map((run) =>
        run.on === "card" ? (
          one(run.rows[0]!)
        ) : (
          <div key={run.rows[0]!.thing.id} class={run.on === "paper" ? "th-paper" : "th-sheet"}>
            {run.rows.map(one)}
          </div>
        ),
      )}
      {b.folded.length > 0 && <FoldLine words={opened.has(b.key) ? t("things.waits.less") : t(b.key === "done" ? "things.done.more" : "things.waits.more", b.folded.length)} open={opened.has(b.key)} onToggle={() => (opened.has(b.key) ? opened.delete(b.key) : opened.add(b.key), A.changed())} />}
      {after}
    </>
  );
}

/** beside: things of it the person put side by side, one press on its heading's button. */
const Head = ({ name, own, beside, children }: { name?: string; own?: boolean; beside?: TaskGroupView; children: ComponentChildren }) => (
  <section class="th-sec" aria-label={name}>
    {name && <h2 class={own ? "own" : undefined}>{name}</h2>}
    {beside && (
      <IconBtn cls="th-beside" label={t("things.beside", name)} tip={t("desk.beside")} onClick={() => openGroup(beside)}>
        <BesideGlyph />
      </IconBtn>
    )}
    {children}
  </section>
);

/** Says to the home that the page is in front of the person, and when it left. */
function useLook() {
  useEffect(() => {
    if (!A.S.welcomed) return;
    let on = false;
    const say = (v: boolean) => {
      if (v === on) return;
      on = v;
      A.send({ t: "things_look", on: v });
    };
    const see = () => {
      const seen = document.visibilityState === "visible" && document.hasFocus();
      if (!seen && document.visibilityState === "hidden") afresh(); // seen again, it stands by what is true then
      say(seen);
    };
    see();
    document.addEventListener("visibilitychange", see);
    addEventListener("focus", see);
    addEventListener("blur", see);
    return () => {
      document.removeEventListener("visibilitychange", see);
      removeEventListener("focus", see);
      removeEventListener("blur", see);
      say(false);
    };
  }, [A.S.welcomed]);
}

/**
 * The page under the partner's sentence. own, others, needs: what asks and is no thing's (the partner's own question,
 * another partner's), each a card like the rest.
 */
export function ThingsBoard({ room, own, others, needs, goAll }: { room: Room; own: ReturnType<typeof needsLoose>["partnerDs"]; others: ReturnType<typeof needsLoose>["otherAs"]; needs: ReturnType<typeof needsLoose>["looseNeeds"]; goAll?: ComponentChildren }) {
  useLook();
  // Opened anew (not back from a thing), it stands by what is true now.
  useState(() => void (A.onhandTop || afresh()));
  const [, tick] = useState(0);
  // Beside what is open the list never leaves, so it settles once nobody has pointed or typed for a while.
  useEffect(() => {
    if (room !== "side") return;
    let last = Date.now();
    const moved = () => void (last = Date.now());
    const h = setInterval(() => Date.now() - last > SETTLE_MS && (moved(), afresh(), tick((n) => n + 1)), 30_000);
    for (const k of ["pointermove", "keydown", "wheel"]) addEventListener(k, moved, { passive: true });
    return () => {
      clearInterval(h);
      for (const k of ["pointermove", "keydown", "wheel"]) removeEventListener(k, moved);
    };
  }, [room]);
  // The press of a finished mark ends by itself.
  useLayoutEffect(() => {
    if (![...madeAt.values()].some((at) => Date.now() - at < 900)) return;
    const h = setTimeout(() => tick((n) => n + 1), 950);
    return () => clearTimeout(h);
  });
  const all = holdJoins(A.S.onHand!.things!.list, drawn, (id) => ((y) => !y || signOf(y) === "done")(taskOf(id))).filter((x) => x.tasks.every((id) => !A.S.awayNow.has(id)) || !x.tasks.length);
  // A hand-over, and a line that stopped with more behind it, are their own card: a plan to look at, the ways on.
  const cards = (A.S.onHand?.groups?.length ? groupsOn("") : []).filter((b) => b.g.hand || b.stopped);
  const inCard = new Set(cards.flatMap((b) => [...b.ids]));
  const list = all.filter((x) => !x.tasks.some((id) => inCard.has(id)));
  const earlier = list.filter((x) => x.state === "done" && !x.doneToday && !isPinned(x));
  const groups = (A.S.onHand?.groups ?? []).filter((g) => !A.S.awayNow.has(g.id));
  const blocks = thingBlocks({ things: list.filter((x) => !earlier.includes(x)), groups, pinned: isPinned, weigh, placed });
  const subjects = blocks.some((b) => b.group);
  const top = blocks.find((b) => b.key === "needs");
  const rest = blocks.find((b) => b.key === "rest");
  const done = blocks.find((b) => b.key === "done");
  // An Auto's question is on its own card, which is a thing.
  const asked = new Set(list.flatMap((x) => (x.asks ?? []).flatMap((a) => (a.decisionId ? [a.decisionId] : []))));
  const autos = new Set(list.filter((x) => x.auto && x.state === "needs_you").map((x) => x.auto));
  const mine = own.filter((d) => !asked.has(d.decisionId) && !(d.keep && autos.has(d.keep.id)));
  const loose = needs.filter((it) => !autos.has(it.keepId ?? it.keepOf));
  const calls = A.S.onHand?.calls ?? [];
  const asking = calls.filter((c) => c.state === "question");
  const live = calls.filter((c) => c.state !== "question" && CALL_LIVE.includes(c.state));
  const waits = A.S.armedWaiters().filter((w) => !w.taskId);
  const topCards = cards.filter((b) => b.lane === 0);
  const restCards = cards.filter((b) => b.lane > 0 && b.lane < 3);
  const doneCards = cards.filter((b) => b.lane > 2);
  L.order = blocks.flatMap((b) => [...b.rows, ...(opened.has(b.key) ? b.folded : [])]).flatMap((r) => r.thing.main ?? r.thing.tasks[0] ?? []);
  return (
    <Carded.Provider value={true}>
      {(top || mine.length + others.length + loose.length + asking.length + topCards.length > 0) && (
        <Head>
          {mine.map((d) => (
            <OwnAskRow key={d.decisionId} d={d} />
          ))}
          {others.map((a) => (
            <OtherAskRow key={a.decisionId} a={a} />
          ))}
          {loose.map((it) => (
            <NeedRow key={it.key} it={it} />
          ))}
          {asking.map((c) => (
            <CallRow key={c.callId} c={c} />
          ))}
          {topCards.map((b) => (
            <GroupCard key={b.g.id} b={b} room={room} />
          ))}
          {top && <Things b={top} room={room} />}
          {goAll && <p class="th-all">{goAll}</p>}
        </Head>
      )}
      {blocks
        .filter((b) => b.group)
        .map((b) => {
          const held = b.group!.members.filter((m) => "key" in m).length;
          return (
            <Head key={b.key} name={b.group!.name} own beside={room === "side" && sideBySide(b.group!) ? b.group : undefined}>
              <Things b={b} room={room} after={held > 0 && <p class="th-queued">{t("things.queued", held)}</p>} />
            </Head>
          );
        })}
      {(rest || live.length + waits.length + restCards.length > 0) && (
        <Head name={subjects ? t("things.other") : undefined}>
          {restCards.map((b) => (
            <GroupCard key={b.g.id} b={b} room={room} />
          ))}
          {live.map((c) => (
            <CallRow key={c.callId} c={c} />
          ))}
          {rest && <Things b={rest} room={room} />}
          {waits.map((w) => (
            <LooseLine key={w.waiterId} w={w} />
          ))}
        </Head>
      )}
      {(done || doneCards.length + earlier.length > 0) && (
        <Head name={done || doneCards.length ? t("lane.done") : undefined}>
          {doneCards.map((b) => (
            <GroupCard key={b.g.id} b={b} room={room} />
          ))}
          {done && <Things b={done} room={room} />}
          {earlier.length > 0 && <FoldLine words={t("onhand.done.yesterday", earlier.length)} open={earlierOn} onToggle={() => ((earlierOn = !earlierOn), A.changed())} />}
          {earlierOn && earlier.length > 0 && (
            <div class="th-paper">
              {earlier.map((thing) => (
                <Thing key={thing.id} r={{ thing, now: "done", at: "done", pinned: false }} room={room} />
              ))}
            </div>
          )}
        </Head>
      )}
      <Carded.Provider value={false}>
        <TodoPart room={room} filtered={false} />
        <TodoGroup lens="" />
      </Carded.Provider>
      {room !== "side" && <PastLinks />}
    </Carded.Provider>
  );
}

// ---------- an opened thing ----------

const mainOf = (x: ThingView) => (x.auto ? undefined : x.main);

/** What the box on a thing's page is about: its name, on its own page only. */
export const aboutThing = (taskId: string): string => ((x) => (x && mainOf(x) === taskId ? nameOf(x) : ""))(thingOf(taskId));

/** Its work is done, and it is still being checked. */
export const thingChecked = (taskId: string): boolean => ((x) => !!x?.checking && mainOf(x) === taskId)(thingOf(taskId));

/** On a part's page: whose it is, one press back. An Auto's says so itself. */
export function ThingOf({ task }: { task: Task }) {
  const x = thingOf(task.id);
  if (!x || x.auto || !x.main || x.main === task.id) return null;
  return (
    <button type="button" class="thing-of" onClick={() => openThing(x, "phone")}>
      <span>{t("things.part.of", nameOf(x))}</span>
      <Chev />
    </button>
  );
}

/**
 * What the opened page says besides its own task (§4c): a question of a part, answered here; its parts as sentences,
 * each a press from its own page, never as rows with marks, which readers took for more things under way.
 */
export function ThingParts({ task }: { task: Task }) {
  const x = thingOf(task.id);
  const main = x && mainOf(x);
  if (!x || task.id !== main) return null;
  const parts = x.tasks.filter((id) => id !== main).flatMap((id) => A.S.tasks.get(id) ?? []);
  if (!parts.length) return null;
  const asks = asksOf(x).flatMap((a) => (a.taskId && a.taskId !== main ? (taskOf(a.taskId) ?? []) : []));
  const check = (y: Task) => (y.card?.role?.as === "review" || y.card?.role?.as === "test") && !y.card.role.read;
  const said = (y: Task) => {
    const s = says(y);
    const name = shortTitle(s.whole) || s.title;
    return s.sentence ? t("things.part", name, s.sentence) : name;
  };
  const list = (key: string, ys: Task[]) =>
    ys.length > 0 && (
      <section class="thing-parts">
        <h2>{t(key)}</h2>
        {ys.map((y) => (
          <TaskLink key={y.id} class="tp" id={y.id} onOpen={() => A.go({ name: "task", id: y.id })}>
            <span>{said(y)}</span>
            <Chev />
          </TaskLink>
        ))}
      </section>
    );
  const quiet = parts.filter((y) => !asks.includes(y));
  const w = weigh(x);
  return (
    <>
      {((x.workDone && !x.checking) || x.failing?.some((f) => f.on)) && w === "moving" ? <p class="thing-now">{thingSays(x, w)}</p> : null}
      <Carded.Provider value={true}>
        {asks.map((y) => {
const a = asksOf(x).find((z) => z.taskId === y.id)!;
          const d = a.decisionId ? A.S.decisions.get(a.decisionId) : undefined;
          const name = says(y).title;
          const whole = askWhole(a, d);
          const acts = d ? <AskActs d={d} yes={a.yes ?? ""} about={name} onOpen={() => A.go({ name: "task", id: y.id })} /> : rowFix(y, signOf(y), name, "phone").acts;
          return <NeedCard key={y.id} id={y.id} name={shortTitle(says(y).whole)} ask={whole || says(y).sentence || t("needs.ask.generic")} whole={!!whole} d={d} acts={acts} link={(cls, inner) => <TaskLink class={cls} id={y.id} onOpen={() => A.go({ name: "task", id: y.id })}>{inner}</TaskLink>} />;
        })}
      </Carded.Provider>
      {list("things.checked", quiet.filter(check))}
      {list("things.also", quiet.filter((y) => !check(y)))}
    </>
  );
}

/** Its question, at the top of its page: the question by itself, its answers, then the agent's full words. */
export const ThingQuestion = ({ d }: { d: DecisionState }) => (
  <div class="thing-ask">
    <Carded.Provider value={true}>
      <DecisionCard d={d} taskId={d.taskId} inTask />
    </Carded.Provider>
  </div>
);

/** An opened thing's page says where it stands in one sentence, under its name. */
export function thingNow(task: Task): string {
  const x = thingOf(task.id);
  if (!x || mainOf(x) !== task.id) return "";
  const w = weigh(x);
  if (w === "done") return ""; // the outcome, said whole under its name
  if (w === "needs") {
    const r = reportOf(task);
    return r ? splitOutcome(plain(r.summary))[0] : "";
  }
  return thingSays(x, w);
}

/** A page that stands by the thing it is of: the phone's one column, on a home that knows things. */
export const pageOfThing = (taskId: string): boolean => ((x) => !!x && mainOf(x) === taskId)(thingOf(taskId));
/** A review or a test of another's work: what to do with the work is on that one's page. */
export const partOfThing = (task: Task): boolean => ((x) => !!x?.main && x.main !== task.id && !x.auto && !!task.card?.role && !task.card.role.read && task.card.role.as !== "round")(thingOf(task.id));

const wholeStory = new Set<string>();
/** The things whose every step is open, this session. */
export const stepsOpen = new Set<string>();

/** Long words show their beginning, and open where they stand. */
function Words({ children, said }: { children: ComponentChildren; said?: boolean }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const x = el.current;
    if (!x || open) return;
    const read = () => setCut(x.scrollHeight > x.clientHeight + 2);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(x);
    return () => ro.disconnect();
  }, [open]);
  return (
    <div class={said ? "tx you" : "st-came"} dir="auto">
      <div ref={el} class={`st-w${open ? "" : " cut"}`}>{children}</div>
      {(cut || open) && <button type="button" class="qlink" aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? "task.asked.less" : "task.asked.more")}</button>}
    </div>
  );
}

/** What they said and what came of each, with its files; every step of the work is one press under it. */
export function ThingStory({ task, says: head, steps }: { task: Task; says: string; steps: ComponentChildren }) {
  const seqs = new Map(task.events.map((e) => [e.seq, e] as const));
  const over = finished(task);
  const items = storyItems(taskSlots(task), { ...(over || head ? { seq: lastReportSeq(task) } : {}), says: head, live: taskInTurn(task) });
  const { first, hidden, rest } = storyFold(items, wholeStory.has(task.id));
  const open = stepsOpen.has(task.id);
  const time = (i: StoryItem) => stamp(A.L, seqs.get(i.seq)?.ts ?? i.at);
  const one = (i: StoryItem) => {
    if (i.k === "go")
      return (
        <li key={i.seq} class="st go">
          <p>{goWords({ k: "go", seq: i.seq, label: i.text, text: "" })}</p>
          <time>{time(i)}</time>
        </li>
      );
    const evs = i.report ? ((seqs.get(i.seq)?.body as { evidence?: EvidenceRef[] } | undefined)?.evidence ?? []).filter((e) => ["url", "file", "diff"].includes(e.kind)) : [];
    return (
      <li key={i.seq} class={`st ${i.k}`}>
        {i.text.trim() && <Words said={i.k === "said"}>{i.k === "said" ? <YouWords text={i.text} /> : <div class="md" dangerouslySetInnerHTML={{ __html: markdown(i.text, undefined, true) }} />}</Words>}
        {i.media?.length ? <MediaBlock media={i.media} side={i.k === "said" ? "user" : "task"} ctx={{ kind: "task", taskId: task.id }} /> : null}
        {evs.length > 0 && <ProofLine task={task} evs={evs} max={3} />}
        <time>{time(i)}</time>
      </li>
    );
  };
  if (!task.historyLoaded && !task.events.length && !task.index) return <div class="small">{t("task.loading")}</div>;
  return (
    <>
      <section class="thing-story" aria-label={t("things.story")}>
        {(items.length > 0 || task.sends.some((s) => !s.seq)) && (
          <ol>
            {first.map(one)}
            {hidden > 0 && (
              <li key="more" class="st more">
                <FoldLine words={t("things.story.more", hidden)} open={false} onToggle={() => (wholeStory.add(task.id), A.changed())} />
              </li>
            )}
            {rest.map(one)}
            {waitingSends(task).map((x) => (
              <li key={x.key} class="st said">{x}</li>
            ))}
          </ol>
        )}
      </section>
      <div class="thing-steps">
        <FoldLine words={t(open ? "things.steps.less" : "things.steps")} open={open} onToggle={() => (open ? stepsOpen.delete(task.id) : stepsOpen.add(task.id), A.changed())} />
      </div>
      {open && steps}
    </>
  );
}

const lastReportSeq = (task: Task): number | undefined => {
  if (task.index?.lastReport) return task.index.lastReport;
  for (let i = task.events.length - 1; i >= 0; i--) if (task.events[i]!.kind === "report") return task.events[i]!.seq;
  return undefined;
};
