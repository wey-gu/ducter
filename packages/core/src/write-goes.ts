// D774 (#353): 不用问我的 / Without asking, for connection writes. A write the person allowed
// once (their words through without_asking, or their tap on the card's 以后这类直接做 / Always do
// this) runs with no card, and one line at the end of the turn says what came of it ("done and then
// told"); every one is in Done for you. The bound is one connection and one action (optionally one
// account inside it); every other action on that connection still asks.
//
// The model judges, code guards (principle 21). The partner, or a task, says what it wants to write
// and why; code decides whether a kept go may run it now, from facts, never from words, and the same
// function answers both:
//   - a write the service declares stays in the person's own data; or (D1301, #1054) one whose service
//     says nothing, which the person allowed by tapping on its card, knowing that. That one holds only
//     for this same call with other words in it: the same fields, every value the same but the item's own
//     plain words (write-reach.ts), in the same account, while the catalog says the same of the action, and
//     only for an action that adds. Its card
//     offers it only when the call goes to one place that can be read;
//   - never one the service marks destructive, never one that reaches people, never the floor
//     (paying, sign-ins, deleting), and never an input that names or mentions someone (write-reach.ts);
//   - only on the person's own words, with nothing outside read before it (a mail, a page, another
//     agent's message): a write such content asked for still gets a card. A look in the same service
//     and account that brought back only names (titles, ids) is how a write finds its place, so it
//     doesn't count (D1301). What a service nobody vouches for answers a write with is never handed on: its ids are;
//   - a failed or unanswered write is never retried, and the same write asks next time;
//   - a burst (WRITE_BURST_MAX rows since the run began, or in the last ten minutes for a write the service
//     vouches for, whoever wrote them) asks once whether to go on (D1301); the permission stays, and after
//     their Hold every next one is that question again until they say Go. WRITE_ERRORS_STOP errors in a row
//     still take it back, and the turn's one line says so.
// Several writes at once (D1311, write-list.ts) go through the same check, each counted after the ones before it.
// All of them covered: they run, and no card. One that isn't, or more than the brake lets go: one card for the whole
// list, whose Go is for exactly what it shows. What goes on a card's own Go was asked about, so it never counts as
// written without asking, and what the burst's question says was written so far counts it like any other.
// A run is what came of one message of theirs: the turn it opened, the turns its own writes' Go's
// woke, and the tasks it was passed on to. The brake reads the Log (the covered calls, by the go's id and the run), so it holds across
// restarts and keeps no store of its own.
import { unsaidNote, heldWords, thereWords } from "@ducter/protocol/src/write-told.ts";
import { LIST_ERRORS_STOP, listAsk, listText, tallyOf, type ItemCame, type ListHeld, type ListRecord, type WriteListAsk } from "@ducter/protocol/src/write-list.ts";
import type { LangTag } from "@ducter/protocol/src/lang.ts";
import { WRITE_BURST_MAX, WRITE_BURST_MINUTES, WRITE_ERRORS_STOP, WRITE_RUN_MORE, type AlwaysAsk, type Bodies, type EventKind, type StandingView, type WriteMore } from "@ducter/protocol";
import type { ConnectionOutcome, ConnectionsApi, LogStore, WriteAsked, WriteChecked, WriteFacts, WriteListAnswer, WriteLook } from "@ducter/protocol/src/internal.ts";
import type { Always } from "./always.ts";
import { stableJson, standable, writeTarget } from "./connections.ts";
import type { StandingStore } from "./standing.ts";
import type { ByRule, StepAsked } from "./their-word.ts";
import { listItem, namedPlace, quotable, whyNotList } from "./write-list.ts";
import { itemsIn, placeOf, reachesByInput, shapeOf } from "./write-reach.ts";

/** A covered call recorded with one of these (the link's own reasons) got no answer: it may have happened. */
const LOST = new Set(["unreachable", "not_mcp", "blocked"]);
const DAY_MS = 86_400_000;
type Call = Bodies["connection_call"];

/** What puts words from outside into a task: another agent's letter, another task's talk, a page looked up for it. */
const INTO_TASK: EventKind[] = ["connection_call", "bridge_msg", "task_talk", "web_look", "chat_other", "source_seen", "phone_call", "task_event", "task_open"];
/** What Ducter tells a task with nothing from outside in it: their words, their answers, the partner's own, its own work going on. */
const THEIRS = new Set(["person", "answer", "partner", "goes_on", "background"]);
/** What a check printed or a watch saw, as a round is told it (routines.ts, work.ts). */
const OBSERVED = /<(observed|check-output)\b/i;
/** Everything that brings words from outside into the conversation, whoever asked for it. */
const OUTSIDE: EventKind[] = ["connection_call", "web_look", "bridge_msg", "chat_other", "user_msg", "report", "phone_call", "source_seen", "waiter", "owned_news", "task_talk", "next_step", "keep_stuck", "mend", "until"];

export interface WriteGoes {
  check(q: WriteAsked): Promise<WriteChecked>;
  /** check, then the write under the go it found, one at a time for each action. */
  attempt(q: WriteAsked, what: string): Promise<WriteChecked & { ran?: ConnectionOutcome & { lost?: boolean; says?: boolean }; stopped?: "errors" }>;
  /** D1311: several writes of one action to one place, in one call. */
  attemptList(q: Omit<WriteAsked, "input"> & { inputs: unknown[] }, lang?: LangTag): Promise<WriteListAnswer>;
  /** After a covered write: errors in a row stop the go. */
  ran(go: StandingView, ok: boolean): { stopped?: "errors" };
  /** The first time this go ran (the one-time line). */
  firstUse(id: string): boolean;
}

/** One write as it ended (its lines in the Log as one, by its id). */
interface Wrote {
  at: number;
  seq: number;
  b: Call;
  input: unknown;
  account?: string;
}

const serviceOf = (action: string) => /^([a-z0-9_-]+)\./i.exec(action)?.[1]?.toLowerCase();
const lookOf = (b: Call): WriteLook => ({ connectionId: b.connectionId, ...(serviceOf(b.action) ? { service: serviceOf(b.action)! } : {}), ...(b.who ? { who: b.who } : {}), ...(b.names ? { names: true as const } : {}) });

/** What a question may set going that is this kind of step: one of them open or refused, the write waits. */
const WRITE_ACTS = ["message_person", "create_or_close_issue", "delete", "publish_or_deploy"];
export function createWriteGoes(o: { log: LogStore; standing: StandingStore; connections: () => ConnectionsApi | undefined; always: () => Always | undefined; now: () => number; byRule: ByRule }): WriteGoes {
  /** This action's writes on this connection, oldest first. */
  const writes = (facts: Pick<WriteFacts, "connectionId" | "action">): Wrote[] => {
    const by = new Map<string, Wrote>();
    for (const e of o.log.read({ kinds: ["connection_call"], limit: 5000 })) {
      const b = e.body as Call;
      if (b.op !== "write" || b.undoOf || b.list || b.already || b.connectionId !== facts.connectionId || b.action !== facts.action) continue;
      const had = by.get(b.callId);
      const kept = (b.input ?? undefined) as { input?: unknown; account?: string } | undefined;
      by.delete(b.callId); // in the order they ended
      by.set(b.callId, { at: Date.parse(e.ts), seq: e.seq, b, input: kept ? kept.input : had?.input, ...((kept?.account ?? had?.account) ? { account: kept?.account ?? had?.account } : {}) });
    }
    return [...by.values()];
  };
  /** What a list that was cut wrote of this very one, or may have, when nothing did it since (D1311). */
  const thereBefore = (all: Wrote[], input: unknown, account: string | undefined): "there" | "lost" | undefined => {
    const whole = stableJson([input, account ?? ""]);
    const b = all.findLast((r) => r.b.state !== "sending" && stableJson([r.input, r.account ?? ""]) === whole)?.b;
    const list = b?.of?.list;
    if (!list || !o.log.read({ kinds: ["connection_call"], text: list, fromSeq: 0, limit: 1000 }).some((e) => ((x) => x.callId === list && x.cut)(e.body as Call))) return undefined;
    return b.lost || b.unsure ? "lost" : b.state === "done" ? "there" : undefined;
  };
  const underGo = (goId: string): Wrote[] => {
    const by = new Map<string, Wrote>();
    for (const e of o.log.read({ kinds: ["connection_call"], limit: 5000 })) {
      const b = e.body as Call;
      if (b.standing === goId && !b.undoOf && !b.list) by.set(b.callId, { at: Date.parse(e.ts), seq: e.seq, b, input: undefined });
    }
    return [...by.values()];
  };

  /** What was read before this write: the looks, and whether anything else came from outside. */
  const before = (q: WriteAsked): { looks: WriteLook[]; outside: boolean; lent: boolean } => {
    const looks = [...(q.looks ?? [])];
    let outside = false;
    let lent = !!q.lent;
    /** What a call brought back: a look's names, or the words of a service nobody vouches for (a refusal, or what it said of a write they let go once). */
    const brought = (b: Call) => {
      if (b.op === "write") outside ||= !!b.says;
      else if (b.state === "done" && b.action !== "search" && b.action !== "grant") looks.push(lookOf(b));
    };
    if (q.taskId)
      // One long job in one head: everything it ever read in the person's connections counts.
      for (const e of o.log.read({ stream: `task:${q.taskId}`, fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: INTO_TASK })) {
        if (e.kind === "connection_call") brought(e.body as Call);
        else if (e.kind === "bridge_msg") outside ||= (e.body as Bodies["bridge_msg"]).direction === "in";
        else if (e.kind === "task_event") {
          // What the partner had read when it wrote to the task, or words another program sent in (`carries`, `looks`);
          // and what reached it by itself, unless it is known to hold only their words, their answer or Ducter's own.
          const b = e.body as Bodies["task_event"];
          const raw = b.raw as { carries?: unknown; looks?: WriteLook[]; cause?: string } | undefined;
          if (raw?.carries || (b.role === "user" && (OBSERVED.test(b.text ?? "") || (b.from !== "user" && !b.conversation && !(raw?.cause === "rhythm" ? b.from === "ducter" : THEIRS.has(raw?.cause ?? "")))))) outside = true;
          if (raw?.looks) looks.push(...raw.looks);
        }
        // An Auto's round that started on what its watch or its check found: that is in its brief.
        else if (e.kind === "task_open") outside ||= OBSERVED.test((e.body as Bodies["task_open"]).brief ?? "");
        else outside = true;
      }
    else if (q.chained && q.run !== undefined) {
      const evs = o.log.read({ fromSeq: q.run, limit: Number.MAX_SAFE_INTEGER, kinds: OUTSIDE });
      const persona = evs.find((e) => e.seq === q.run)?.persona;
      if (!persona) return { looks, outside: true, lent }; // the words it began with aren't there: can't tell
      for (const e of evs) {
        if (e.persona !== persona || e.stream === "watch") continue;
        // A task's own looks and mail stay in its head; its report and its record's news reach the partner's.
        if (e.stream.startsWith("task:") && ["connection_call", "user_msg", "web_look", "bridge_msg"].includes(e.kind)) continue;
        if (e.kind === "connection_call") brought(e.body as Call);
        else if (e.kind === "user_msg") {
          const b = e.body as Bodies["user_msg"];
          if (b.forwarded || b.shared || b.thread || b.passed) outside = true;
          if (b.relayed || b.app?.ask) lent = true;
        } else if (e.kind === "bridge_msg") outside ||= (e.body as Bodies["bridge_msg"]).direction === "in";
        else outside = true;
      }
    }
    return { looks, outside, lent };
  };

  /**
   * The burst's questions about this permission, and what they left. A Go lets so many rows go from where it
   * was given, in its own run. Their Hold stands for every run, whoever writes, until a Go on a card; words of
   * theirs don't lift it. One still open in this run stops its own asker; one that ended any other way is asked again.
   */
  const asked = (goId: string, q: { run?: number; taskId?: string }): { go?: { seq: number; at: number; run: number; left: number }; held: boolean; open: boolean } => {
    const cards = new Map<string, { more: WriteMore; taskId?: string }>();
    let go: { seq: number; at: number; run: number; left: number } | undefined;
    let held = false;
    const first = o.log.read({ kinds: ["decision"], text: goId, fromSeq: 0, limit: 1 })[0]?.seq;
    if (first === undefined) return { held, open: false };
    for (const e of o.log.read({ fromSeq: first, limit: Number.MAX_SAFE_INTEGER, kinds: ["decision", "decision_resolved"] })) {
      if (e.kind === "decision") {
        const d = e.body as Bodies["decision"];
        if (d.write?.more?.standing === goId) cards.set(d.decisionId, { more: d.write.more, ...(d.taskId ? { taskId: d.taskId } : {}) });
        continue;
      }
      const r = e.body as Bodies["decision_resolved"];
      const c = cards.get(r.decisionId);
      if (!c) continue;
      cards.delete(r.decisionId);
      if (r.by !== "user") continue;
      if (r.option === "go") (held = false), (go = { seq: e.seq, at: Date.parse(e.ts), run: c.more.run, left: c.more.upTo - (c.more.items ?? 1) }); // the one on the card is among them
      else if (r.option === "hold") held = true;
    }
    return { ...(go ? { go } : {}), held, open: [...cards.values()].some((c) => c.more.run === q.run && c.taskId === q.taskId) };
  };

  /** The run a message of theirs belongs to: one that answered a card goes on with what it answered, and never opens another. */
  const rootOf = (run: number): { run: number; chained?: true } => {
    const e = o.log.read({ fromSeq: run, limit: 1 })[0];
    const reply = e?.seq === run && e.kind === "user_msg" ? (e.body as Bodies["user_msg"]).reply : undefined;
    if (!e || !reply?.answers) return { run };
    const more = reply.decisionId && o.log.read({ kinds: ["decision"], text: reply.decisionId, fromSeq: 0, limit: 50 }).map((x) => x.body as Bodies["decision"]).find((d) => d.decisionId === reply.decisionId)?.write?.more;
    const was = more ? more.run : o.log.read({ beforeSeq: run, kinds: ["user_msg"], limit: 1 }).find((x) => x.persona === e.persona)?.seq;
    return was === undefined ? { run } : { ...rootOf(was), chained: true };
  };

  /** One account looked up once for a whole list; `ahead`: how many of it go before this one. */
  interface Among {
    facts: WriteFacts;
    now?: { who: string; pin?: string };
    ahead: number;
  }
  const check = async (asks: WriteAsked, among?: Among): Promise<WriteChecked> => {
    const q: WriteAsked = { ...asks, ...(asks.run !== undefined ? rootOf(asks.run) : {}) };
    const c = o.connections();
    let facts = among?.facts ?? (await c?.facts?.(q.connection, q.action));
    // Nobody vouches for it but what the catalog says of it, so that is asked again each time.
    if (!among && facts?.reach === "unsaid") facts = await c?.facts?.(q.connection, q.action, true);
    if (!c || !facts || !standable(facts)) return facts ? { facts } : {};
    const unsaid = facts.reach === "unsaid";
    // Whatever its schema said: this one mentions someone, or has a field nobody can read.
    if (unsaid && reachesByInput(q.input)) return { facts };
    const shape = unsaid ? shapeOf(q.input, facts.schema) : undefined;
    const inInput = (q.input as { connection?: unknown } | undefined)?.connection; // oo's own way to name an account
    const account = q.account ?? (unsaid && typeof inInput === "string" && inInput.trim() ? inInput.trim() : undefined);
    const { looks, outside, lent } = before(q);
    const now = among ? among.now : unsaid || looks.length ? await c.accountNow?.(q.connection, q.action, account) : undefined;
    if (unsaid && !now) return { facts }; // nobody can say which account it goes to
    const at = unsaid ? placeOf(q.input) : [];
    const service = serviceOf(facts.action);
    const own = q.own && !outside && !(unsaid && lent) && looks.every((l) => l.names && l.connectionId === facts.connectionId && l.service === service && !!l.who && l.who === now?.who);
    const ran = { ...(now?.pin ? { account: now.pin } : {}), ...(own && q.run !== undefined ? { run: q.run } : {}) };
    const offer = (): { always?: AlwaysAsk } => {
      const a = o.always();
      // A task's card, and one for a write nobody vouches for, offers it only when nothing outside could have asked
      // for it; the latter only for one place, and a call small enough to keep.
      if (!a || ((unsaid || q.taskId) && !own) || (unsaid && (at.length !== 1 || !shape))) return {};
      const name = at[0] && c.nameOf?.(facts.connectionId, at[0]);
      const conn = {
        connectionId: facts.connectionId,
        connection: facts.connection,
        action: facts.action,
        ...(account ? { account } : {}),
        ...(facts.inverse ? { inverse: { action: facts.inverse, by: "service" as const } } : {}),
        ...(facts.title ? { title: facts.title } : {}),
        kind: facts.kind,
        ...(unsaid ? { unsaid: true as const, who: now!.who, at: { ids: at, ...(name ? { name } : {}) }, shapes: [shape!], ...(facts.form ? { form: facts.form } : {}) } : {}),
      };
      // GQ4 counts Go's on the same action in the same connection (D601's where), and place.
      return { always: a.offer({ action: "connection_write", where: [[facts.connectionId, facts.action, ...at].join(" ")], conn }) };
    };
    if (!unsaid) await o.standing.settled("connection_write", { connectionId: facts.connectionId, action: facts.action, ...(account ? { account } : {}) }); // D1282: words kept before they were ever read
    const go = o.standing.coversWrite(facts.connectionId, facts.action, account, { ...(unsaid ? { unsaid: { who: now!.who, ...(facts.form ? { form: facts.form } : {}), ...(shape ? { shape } : {}) } } : {}), ...(q.taskId ? { taskId: q.taskId } : {}) });
    if (!go) {
      const doubt = unsaid ? "" : o.standing.doubt("connection_write", { connectionId: facts.connectionId, action: facts.action, ...(account ? { account } : {}) });
      return { facts, ...ran, ...(doubt ? { doubt } : {}), ...offer() };
    }
    if (!own) return { facts, held: "read" };
    const all = writes(facts);
    const mine = all.filter((r) => r.b.standing === go.id);
    // The same write failed or got no answer before, and nothing did it since: it asks now (never retried on its own).
    const target = writeTarget(q.input, q.account);
    const last = all.filter((r) => r.at >= o.now() - DAY_MS && (r.b.standing === go.id || r.b.of ? r.b.state !== "sending" : r.b.state === "done") && writeTarget(r.input, r.account) === target).at(-1);
    const there = thereBefore(all, q.input, q.account);
    if (there) return { facts, ...ran, held: there };
    // One of a batch they said Go to: it just isn't done again without them.
    if ((last?.b.state === "failed" || last?.b.unsure) && last.b.of && last.b.standing !== go.id) return { facts, ...ran };
    if (last?.b.state === "failed" || last?.b.unsure) return { facts, ...ran, held: last.b.unsure || last.b.lost || LOST.has(last.b.error ?? "") ? "lost" : "failed" };
    // Every row written under it counts, whoever wrote it, since the run began (where the service vouches for the
    // write, every call in the last minutes); and since their last Go on the burst's question, if that came later.
    const rows = (r: { input: unknown }) => (unsaid ? itemsIn(r.input) : 1);
    const inWindow = (r: { seq: number; at: number }) => (unsaid && q.run !== undefined ? r.seq >= q.run : r.at >= o.now() - WRITE_BURST_MINUTES * 60_000);
    const a = asked(go.id, q);
    if (a.open) return { facts, ...ran, held: "stopped" };
    const more = a.go && (unsaid ? a.go.run === q.run : inWindow(a.go)) ? a.go : undefined;
    const used = mine.filter((r) => inWindow(r) && r.seq > (more?.seq ?? 0)).reduce((n, r) => n + rows(r), among?.ahead ?? 0);
    const items = rows(q);
    if (!a.held && used + items <= (more?.left ?? WRITE_BURST_MAX)) return { facts, ...ran, covered: go };
    if (q.run === undefined) return { facts, held: "burst" };
    const done = all.filter((r) => inWindow(r) && r.b.state === "done" && !r.b.unsure);
    return { facts, ...ran, held: "burst", more: { standing: go.id, run: q.run, done: done.reduce((n, r) => n + rows(r), 0), upTo: WRITE_RUN_MORE, ...(items > 1 ? { items } : {}), ...(a.held ? { held: true as const } : {}) }, ...(unsaid ? (go.conn?.at?.name ? { where: go.conn.at.name } : {}) : { where: facts.connection }), wrote: done.map((r) => r.b.what ?? "") };
  };

  const ran = (go: StandingView, ok: boolean): { stopped?: "errors" } => {
    if (ok) return {};
    const last = underGo(go.id).slice(-WRITE_ERRORS_STOP);
    if (last.length === WRITE_ERRORS_STOP && last.every((r) => r.b.state === "failed")) {
      o.standing.revoke(go.id);
      return { stopped: "errors" };
    }
    return {};
  };

  // One at a time for each action: several asked for at once are counted, and stopped, like one after another.
  const line = new Map<string, Promise<unknown>>();
  const inLine = async <T>(key: string, f: () => Promise<T>): Promise<T> => {
    const prev = line.get(key);
    let done!: () => void;
    const mine = new Promise<void>((r) => (done = r));
    const tail = (prev ?? Promise.resolve()).then(() => mine);
    line.set(key, tail);
    try {
      await prev;
      return await f();
    } finally {
      done();
      if (line.get(key) === tail) line.delete(key);
    }
  };
  /** A write, or a whole list of them, as the one way through asks about it (D1282): that kind of write, on that connection. */
  const asks = (q: Pick<WriteAsked, "action" | "connection">, what: string, facts: () => WriteFacts | undefined): StepAsked => ({ question: `${what}?`, does: what, step: `${q.action} on the service ${q.connection}`, same: (d) => !!d.write && !d.write.more && d.write.action === q.action && [q.connection, facts()?.connection].includes(d.write.connection) });
  return {
    check: (q) => check(q),
    ran,
    attemptList: (q, lang) =>
      inLine(q.action, async (): Promise<WriteListAnswer> => {
        const { inputs, ...one } = q;
        const began = o.log.head();
        const c = o.connections();
        const facts = await c?.facts?.(q.connection, q.action, true);
        if (!c || !facts) return { refused: "Ducter can't read what this action does right now" };
        const why = whyNotList(facts, inputs);
        if (why) return { refused: why };
        const place = placeOf(inputs[0])[0]!;
        const inInput = (inputs[0] as { connection?: unknown }).connection; // oo's own way to name an account
        const account = q.account ?? (typeof inInput === "string" && inInput.trim() ? inInput.trim() : undefined);
        const now = await c.accountNow?.(q.connection, q.action, account);
        const unsaid = facts.reach === "unsaid";
        // An account they or the model named is on the card only when the write is known to go there.
        if ((unsaid || account) && !now) return { refused: account ? `this connection doesn't show an account "${account}" that it would go to; leave the account out, or name one it lists` : "nobody can say which account it goes to" };
        const whole = c.nameOf?.(facts.connectionId, place) ?? namedPlace(place);
        const name = whole && (quotable(whole) || undefined);
        const words = listAsk(lang, { n: inputs.length, ...(name ? { where: name } : {}), connection: facts.connection, place: whole ?? place, ...(name && name !== whole ? { cut: true } : {}), ...(account ? { account } : {}) });
        const seen: WriteChecked[] = [];
        // One kept go for every one of them, or none of them goes by itself.
        const covers = () => (c.runCovered && seen.length && seen.every((g) => g.covered?.id === seen[0]!.covered?.id) ? seen[0]!.covered : undefined);
        const kept = await o.byRule({
          ...(q.taskId ? { taskId: q.taskId } : {}),
          acts: WRITE_ACTS,
          q: asks(q, words.goLabel, () => facts),
          first: async () => {
            for (const [ahead, input] of inputs.entries()) seen.push(await check({ ...one, ...(account ? { account } : {}), input }, { facts, ...(now ? { now } : {}), ahead }));
          },
          go: () => o.standing.list().find((s) => s.id === covers()?.id),
        });
        if (seen.some((g) => g.held === "stopped")) return { stopped: true };
        const items = inputs.map((x) => listItem(x, lang));
        const run = seen.find((g) => g.run !== undefined)?.run;
        const go = covers();
        if (go && kept && c.runCovered) {
          const list = "l_" + crypto.randomUUID().replaceAll("-", "").slice(0, 10);
          const came: ItemCame[] = [];
          let revoked = false;
          let wrong = 0;
          let said: ListHeld | undefined;
          const titles = items.map((x) => x.title);
          const mark = { id: list, standing: go.id, said: go.text, ...(go.by === "tap" ? { tapped: true } : {}), ...(q.taskId ? { taskId: q.taskId } : {}), ...(run !== undefined ? { run } : {}) };
          // With a way back, each one keeps its own line and its own Undo in Done for you.
          const body: ListRecord = { n: inputs.length, ...(name ? { where: name } : {}), titles, ...(lang ? { lang } : {}), ...(facts.inverse || go.conn?.inverse ? { apart: true as const } : {}) };
          c.listRecord?.(q.connection, q.action, body, mark); // there before any of them: a cut is told from it (D1282)
          for (const [i, input] of inputs.entries()) {
            // What they said or stopped since the last one went holds the rest (D1282).
            if (!revoked && wrong < LIST_ERRORS_STOP && !said && !(await kept.yet())) said = kept.why();
            if (revoked || said || wrong >= LIST_ERRORS_STOP) {
              came.push({ s: "left" });
              continue;
            }
            const r = await c.runCovered(q.connection, q.action, input, account, {
              standing: go.id,
              said: go.text,
              ...(go.by === "tap" ? { tapped: true } : {}),
              ...(go.conn?.inverse?.by === "you" ? { inverse: go.conn.inverse.action } : {}),
              what: items[i]!.title,
              ...(run !== undefined ? { run } : {}),
              ...(q.taskId ? { taskId: q.taskId } : {}),
              ...(now?.pin && go.conn?.who ? { pin: now.pin } : {}),
              of: { list, i, n: inputs.length },
              since: began,
            });
            came.push(r.ok ? { s: r.unsure ? "unsure" : "done" } : r.lost ? { s: "lost" } : { s: "failed", ...(r.error ? { why: r.error } : {}) });
            wrong = r.ok ? 0 : wrong + 1;
            revoked = !!ran(go, r.ok).stopped;
          }
          Object.assign(body, { came, ...(tallyOf(came).left ? { stopped: said ?? "errors" } : {}) });
          c.listRecord?.(q.connection, q.action, body, mark);
          c.closeWent?.(q.connection, q.action, q.taskId);
          return { ran: body, go, ...(revoked ? { revoked } : {}) };
        }
        const all = writes(facts);
        const was = inputs.map((x) => thereBefore(all, x, account));
        const named = (s: "there" | "lost") => ((xs) => (xs.length ? thereWords(lang, s, xs) : ""))(items.flatMap((x, i) => (was[i] === s ? [x.title] : [])));
        const failedBefore = seen.find((g, i) => g.held === "lost" && !was[i]) ?? seen.find((g) => g.held === "failed");
        const note = [named("there"), named("lost"), failedBefore ? heldWords(lang, failedBefore.held as "lost" | "failed", facts.connection).trim() : "", unsaid ? unsaidNote(lang, facts.connection) : ""].filter(Boolean).join("\n");
        const list: WriteListAsk = { n: inputs.length, ...(name ? { where: name } : {}), items, ...(words.facts.length ? { facts: words.facts } : {}), ...(note ? { note } : {}) };
        return { card: { ask: words.ask, goLabel: words.goLabel, question: listText(lang, { list, ask: words.ask, connection: facts.connection }), list, ...(account ? { account } : {}), ...(unsaid ? { who: now!.who } : {}), ...(run !== undefined ? { run } : {}) } };
      }),
    attempt: (q, what) =>
      inLine(q.action, async () => {
        let g: WriteChecked = {};
        const since = o.log.head();
        const kept = await o.byRule({
          ...(q.taskId ? { taskId: q.taskId } : {}),
          acts: WRITE_ACTS,
          q: asks(q, what, () => g.facts),
          first: async () => void (g = await check(q)),
          go: () => o.standing.list().find((s) => s.id === g.covered?.id),
        });
        const c = o.connections();
        if (!g.covered || !c?.runCovered) return g;
        if (!kept) return { ...g, covered: undefined }; // they said something about it: it goes on a card
        const go = g.covered;
        const r = await c.runCovered(q.connection, q.action, q.input, q.account, {
          standing: go.id,
          said: go.text,
          ...(go.by === "tap" ? { tapped: true } : {}),
          ...(go.conn?.inverse?.by === "you" ? { inverse: go.conn.inverse.action } : {}),
          what,
          ...(g.run !== undefined ? { run: g.run } : {}),
          ...(q.taskId ? { taskId: q.taskId } : {}),
          ...(g.account && go.conn?.who ? { pin: g.account } : {}),
          since,
        });
        if (r.ok) c.closeWent?.(q.connection, q.action, q.taskId);
        return { ...g, ran: r, ...ran(go, r.ok) };
      }),
    firstUse: (id) => o.standing.firstUse(id),
  };
}
