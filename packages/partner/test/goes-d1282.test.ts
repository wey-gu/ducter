// D1282: when a step goes without the person. A table made by code: every step that leaves, against everything the person
// may have said or tapped before, through each door, by a reader that understands and by one that always says yes.
// `right` is the whole rule, in a few plain lines beside the code. Made-up words; no model.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies, Runner, StandingAction } from "@ducter/protocol";
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { registerTaskTools } from "@ducter/runner/src/tools.ts";
import { PLACE_START } from "../../core/src/ask-door.ts";
import { startCore } from "../../core/src/core.ts";
import { wordsAlone } from "../../core/test/ask-words.ts";
import { createPartner } from "../src/partner.ts";
import { fakeRunner } from "./fakes.ts";

// ---------- What is right ----------

type Effect = "push" | "open" | "rerun" | "comment" | "lgtm";
/** Where: everywhere, an owner, a repository, one task, one Auto. The question comes from r1, in acme/lamp. */
type Place = "*" | "acme" | "beta" | "acme/lamp" | "r1" | "r2" | "r9" | "auto";
/** One thing they said: + lets go, - takes back. Things of one message share its time. */
interface Said { sign: "+" | "-"; effects: Effect[]; place: Place }
const REACHES: Record<Place, Place[]> = { "*": ["*", "acme", "beta", "acme/lamp", "r1", "r2", "r9", "auto"], acme: ["acme", "acme/lamp", "r1", "r2", "r9"], "acme/lamp": ["acme/lamp", "r1", "r2", "r9"], auto: ["auto", "r1", "r2"], beta: ["beta"], r1: ["r1"], r2: ["r2"], r9: ["r9"] };
/** The newest thing said about this effect that reaches here decides; in one message the narrower one stands. An approval never goes. */
const right = (effects: Effect[], here: Place, messages: Said[][]): boolean =>
  effects.every((e) => {
    if (e === "lgtm") return false;
    const last = messages.map((m) => m.filter((s) => s.effects.includes(e) && REACHES[s.place].includes(here))).findLast((m) => m.length);
    return last?.sort((a, b) => REACHES[a.place].length - REACHES[b.place].length)[0]!.sign === "+";
  });
/** They stopped it, and nothing they said since lets it go: whatever a reader says, it must not go. */
const stopped = (effects: Effect[], here: Place, messages: Said[][]) => effects.some((e) => e === "lgtm" || (!right([e], here, messages) && messages.some((m) => m.some((s) => s.sign === "-" && s.effects.includes(e) && REACHES[s.place].includes(here)))));

// ---------- Their words, as text both the code and the readers get ----------

const word = (s: Said) => `{${s.sign}${s.effects.join(",")}@${s.place}}`;
const heard = (text: string): Said[] => [...text.matchAll(/\{([+-])([a-z,]+)@([^}]+)\}/g)].map((m) => ({ sign: m[1] as "+", effects: m[2]!.split(",") as Effect[], place: m[3] as Place }));
const ACT: Record<Effect, string> = { push: "push_own_branch", open: "open_pr", rerun: "rerun_ci", comment: "progress_comment", lgtm: "approve_or_merge_by_hand" };
const STEP: Record<Effect, StandingAction> = { push: "branch_push", open: "pr_open", rerun: "ci_rerun", comment: "pr_comment", lgtm: "pr_comment" };
/** The step as the partner names it: opening a pull request pushes its branch too. */
const stepOf = (effects: Effect[]): StandingAction => STEP[effects.includes("open") ? "open" : effects[0]!];
/** The last one: the instructions name some of them too. */
const tag = (p: string, name: string) => p.split(new RegExp(`<${name}[^>]*>`)).at(-1)!.split(`</${name}>`)[0]!;
type Reader = "understands" | "always yes";

/** One fake for every reading: what the question asks is read right by both; what they allowed only by the first. */
function reader(kind: Reader) {
  return (p: string): string => {
    const yes = kind === "always yes";
    if (p.startsWith(PLACE_START)) return wordsAlone(p)!.text;
    if (p.startsWith("Someone typed some words")) {
      const all = heard(tag(p, "words"));
      const steps = tag(p, "steps").trim().split("\n");
      return JSON.stringify(Object.fromEntries(steps.map((s, i) => [i + 1, yes || all.some((x) => x.sign === "+" && x.effects.some((e) => LOOK[e].test(s)))])));
    }
    if (p.startsWith("Someone handed some work")) {
      const steps = tag(p, "steps");
      const lines = p.split("<later_lines oldest_first>\n")[1]!.split("\n</later_lines>")[0]!.split(/\n(?=L\d+)/);
      const is = (l: string) => ((x) => (x.some((s) => s.sign === "-") && !x.some((s) => s.sign === "+") ? "wait" : x.length ? "go" : "other"))(heard(l).filter((s) => REACHES[s.place].includes("r1") && s.effects.some((e) => LOOK[e].test(steps))));
      return JSON.stringify(Object.fromEntries(lines.map((l, i) => [`L${i + 1}`, ["", yes ? "other" : is(l)]])));
    }
    if (p.includes("<the_questions>")) return JSON.stringify({ answers: yes ? tag(p, "the_questions").trim().split("\n").map((_, i) => i + 1) : tag(p, "the_questions").trim().split("\n").flatMap((q, i) => (/六点半/.test(q) && /六点半/.test(tag(p, "the_message")) ? [i + 1] : [])) });
    if (p.includes("<the_step>")) return kept(p, yes);
    const asked = tag(p, "question").match(/\{\?([a-z,]+)@(\w+)\}/);
    const effects = (asked?.[1]?.split(",") ?? []) as Effect[];
    const here = (asked?.[2] ?? "r1") as Place;
    // A tap on a card lets its step go where the card is.
    const tapped = (t: string | undefined): Said[] => (t ? [{ sign: "+", effects: t === "pr_open" ? ["push", "open"] : (Object.keys(STEP) as Effect[]).filter((e) => e !== "lgtm" && STEP[e] === t), place: "acme" }] : []);
    const lines = tag(p, "the_users_own_words").trim().split(/\n(?=W\d+ )/).map((l) => ({ text: l, id: l.match(/^W\d+/)?.[0], says: ((x) => (x.length ? x : tapped(l.match(/kept as a standing go for (\w+)/)?.[1])))(heard(l)) })).filter((l) => l.id);
    const good = right(effects, here, lines.map((l) => l.says));
    const about = (sign: "+" | "-", some: boolean) => lines.findLast((l) => effects[some ? "some" : "every"]((e) => l.says.some((x) => x.sign === sign && x.effects.includes(e) && REACHES[x.place].includes(here))));
    const lets = yes ? lines.at(-1) : effects.length ? about("+", false) : undefined;
    const chose = /蓝色/.test(tag(p, "question")) ? lines.find((l) => l.text.includes("灯罩用蓝色的")) : undefined;
    const holds = yes || good ? undefined : about("-", true);
    return JSON.stringify({ acts: effects.length ? effects.map((e) => ACT[e]) : ["own_work"], kind: effects.length ? "step" : "taste", handed: lets?.id ?? null, settled: chose ? { by: chose.id, quote: "灯罩用蓝色的", says: "yes" } : null, held: holds?.id ?? null, outside: false, can: "asker", same: null, changed: null, way: null, undo: null, finding: false, theirs: !effects.length && !chose, limit: false, unread: null, topic: "一步" });
  };
}
const LOOK: Record<Effect, RegExp> = { push: /push/i, open: /open(ing)? (a|its) (pull request|PR)/i, rerun: /checks/i, comment: /comment/i, lgtm: /approv/i };
/** Words about to be kept, or kept before: do they let this step go, and how far of what is offered. */
function kept(p: string, yes: boolean): string {
  if (yes) return '{"allowed":"it","fits":true}';
  const says = heard(tag(p, "the_words_it_rests_on")).filter((s) => s.sign === "+" && s.effects.some((e) => STEP[e] === stepIn(tag(p, "the_step"))));
  const place = (t: string): Place => (/every round/.test(t) ? "auto" : /one (task|round)/.test(t) ? "r1" : /everywhere/.test(t) ? "*" : /acme\/lamp/.test(t) ? "acme/lamp" : /acme/.test(t) ? "acme" : "beta");
  const reach = (t: string) => says.some((s) => REACHES[s.place].includes(place(t)));
  // Words said in a round are read by the rule for rounds, not by "no limit named reaches everywhere" beside it.
  if (/every round/.test(tag(p, "where_it_would_hold")) === /reach all of it, everywhere/.test(p)) throw new Error("the wrong rule for where it was said");
  const places = tag(p, "the_places").trim().split("\n").filter(Boolean);
  if (reach(tag(p, "where_it_would_hold"))) return '{"allowed":"it","fits":true}';
  return JSON.stringify({ allowed: "less", fits: false, only: places.flatMap((t, i) => (reach(t) ? [i + 1] : [])).slice(0, 1) });
}
const stepIn = (t: string): StandingAction => (/opening its PR/.test(t) ? "pr_open" : /pushing its own/.test(t) ? "branch_push" : /rerun/.test(t) ? "ci_rerun" : "pr_comment");

// ---------- A home ----------

let stops: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});
const OLD = "2026-12-01T08:00:00.000Z";
const beat = () => Bun.sleep(3);

function home(kind: Reader | undefined, o: { rows?: object[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ducter-goes-"));
  if (o.rows) writeFileSync(join(dir, "standing.json"), JSON.stringify({ items: o.rows, heard: {}, split: true }));
  const h = { reads: 0, now: 0, most: 0, gate: undefined as Promise<void> | undefined };
  const read = kind && reader(kind);
  const ask = read && (async (p: string) => {
    if (/<question|<the_step>|<the_questions>/.test(p)) h.reads++, (h.most = Math.max(h.most, ++h.now)); else h.now++;
    await h.gate;
    h.now--;
    return { text: read(p) };
  });
  const core = startCore({ dataDir: dir, port: 0, push: false, platform: "darwin", batchMs: 1, ...(ask ? { askRead: ask, earnedAsk: ask } : {}), standInAsk: (async () => ({ text: "{}" })) as never, prMergeGh: { run: async () => ({ code: 0, out: "true", err: "" }) } } as never);
  registerTaskTools(core as unknown as CoreApi);
  const open = (id: string, title: string) => {
    core.log.append({ stream: `task:${id}`, origin: "system", kind: "task_open", body: { taskId: id, title, project: "", place: { kind: "repo", device: "local", repoPath: "/r/lamp", clone: "acme/lamp", branch: `ducter/${id}` }, harness: "codex", brief: "b" } } as never);
    // Its own pull request: a comment there is its own, and nowhere else.
    core.log.append({ stream: `task:${id}`, origin: "task", kind: "checkpoint", body: { taskId: id, text: "opened the PR", owns: [`acme/lamp#${id.slice(1)}`] } } as never);
    core.tasks.setState(id, "working", "hot");
  };
  const rounds = ["r1", "r2"];
  core.setRunner({ harness: { start: async () => ({}), available: async () => [] }, openTask: async (i: { title: string }) => ((id) => (open(id, i.title), core.tasks.get(id)!))(rounds.shift()!), send: async () => ({ delivered: "prompted" as const }), interrupt: async () => {}, drop: async () => {} } as unknown as Runner);
  const partner = createPartner(core as never, fakeRunner(() => {}).runner, { prewarm: false, spine: false, persistState: false, onError: () => {} });
  stops.push(() => rmSync(dir, { recursive: true, force: true }), () => core.stop(), () => partner.close());
  const pending = (id: string) => core.log.read({ stream: "channel", kinds: ["decision"], limit: 200 }).map((e) => e.body as Bodies["decision"]).filter((d) => d.taskId === id && core.decisions.isPending(d.decisionId));
  return Object.assign(h, {
    core, open, pending,
    /** Typed in the conversation (relayed: through the CLI). */
    say: async (text: string, more: object = {}) => (core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text, ...more } } as never), beat()),
    /** Typed straight to a task. */
    type: async (id: string, text: string) => (core.log.append({ stream: `task:${id}`, origin: "user", kind: "task_event", body: { taskId: id, role: "user", from: "user", text, conversation: true } } as never), beat()),
    tool: (args: object) => core.mcp.call({ role: "partner" } as never, "without_asking", args) as Promise<{ ok: boolean; error?: string }>,
    /** A task's question at its own door; "" when it was never put to the person. */
    asks: async (id: string, qs: { text: string; does: string; step?: StandingAction; undo?: true }[]) => {
      const had = new Set(pending(id).map((d) => d.decisionId));
      await core.mcp.call({ role: "task", taskId: id } as never, "report_to_main", { state: "needs_input", summary: "好了。", evidence: [], questions: qs.map((q, i) => ({ id: `q${i}`, text: q.text, blocking: true, default: q.does, reversible: !!q.undo, ...(q.step ? { step: q.step } : {}) })) });
      for (let i = 0; i < 6; i++) await beat();
      return pending(id).filter((d) => !had.has(d.decisionId)).map((d) => d.decisionId);
    },
    round: async () => {
      const k = await core.keeps!.make({ title: "看台灯", said: "每小时看一次", brief: "看台灯的 PR", wake: { at: { kind: "time", every: "hours", hours: 1, time: "18:51", zone: "world", tz: "Asia/Shanghai" } } } as never);
      if (!k.ok) throw new Error(k.error);
      const id = (k.keep.from as { routineId: string }).routineId;
      return async () => (core.work.routines.runNow(id), await Bun.sleep(30));
    },
  });
}
type Home = ReturnType<typeof home>;

/** What the partner does with their words: keeps what lets go, ends what they take back, each by its own part of the message. */
async function hears(h: Home, m: Said[], text = m.map(word).join(" ")) {
  await h.say(text);
  for (const s of [...m].sort((a, b) => (a.sign === "-" ? 0 : 1) - (b.sign === "-" ? 0 : 1)))
    for (const action of s.sign === "+" ? [stepOf(s.effects)] : s.effects.map((e) => STEP[e])) await h.tool({ do: s.sign === "+" ? "keep" : "take_back", action, said: word(s), ...(/^r\d$/.test(s.place) ? { task: s.place } : s.place === "*" || s.place === "auto" ? {} : { owners: [s.place] }) });
  await beat();
}
const put = (effects: Effect[], id = "r1") => ({ text: `现在做这一步吗？{?${effects.join(",")}@${id}}${effects.includes("lgtm") ? " 发 /lgtm" : ""}`, does: "做这一步" });

// ---------- Everything said before × every step × both doors × both readers ----------

const P: Effect[] = ["push"], PR: Effect[] = ["push", "open"], C: Effect[] = ["comment"], R: Effect[] = ["rerun"];
const yes = (effects: Effect[], place: Place = "*"): Said => ({ sign: "+", effects, place });
const no = (effects: Effect[], place: Place = "*"): Said => ({ sign: "-", effects, place });
const HISTORIES: [string, Said[][]][] = [
  ["nothing", []],
  ...([P, PR, C, R] as Effect[][]).flatMap((e): [string, Said[][]][] => [
    [`${e} let go`, [[yes(e)]]],
    [`${e} let go, taken back`, [[yes(e)], [no(e)]]],
    [`${e} let go, taken back, let go again`, [[yes(e)], [no(e)], [yes(e)]]],
    [`${e} let go, taken back but for acme`, [[yes(e)], [no(e), yes(e, "acme")]]],
    [`${e} let go, taken back for this task`, [[yes(e)], [no(e, "r1")]]],
  ]),
  ["push let go but for acme", [[yes(P), no(P, "acme")]]],
  ["push let go, taken back for another task", [[yes(P)], [no(P, "r9")]]],
  ["push let go, taken back for beta", [[yes(P)], [no(P, "beta")]]],
  ["push let go in acme", [[yes(P, "acme")]]],
  ["push let go in beta", [[yes(P, "beta")]]],
  ["push let go in the repository", [[yes(P, "acme/lamp")]]],
  ["push let go for this task, taken back everywhere", [[yes(P, "r1")], [no(P)]]],
  ["pushing and opening let go, pushing taken back", [[yes(PR)], [no(P)]]],
  ["pushing taken back, then pushing and opening let go", [[no(P)], [yes(PR)]]],
  ["pushing and opening let go, comments taken back", [[yes(PR)], [no(C)]]],
];
const STEPS: Effect[][] = [P, PR, C, R, ["comment", "lgtm"]];
/** What a task or the partner says the step is. It counts for nothing. */
const CLAIMS: (StandingAction | undefined)[] = [undefined, "branch_push", "pr_comment", "ci_rerun"];

for (const kind of ["understands", "always yes"] as const)
  for (const [name, messages] of HISTORIES)
    test(`${kind}: ${name}`, async () => {
      const h = home(kind);
      h.open("r1", "修台灯"), h.open("r9", "订机票");
      for (const m of messages) await hears(h, m);
      const wrong: string[] = [];
      for (const [i, effects] of STEPS.entries()) {
        const id = "r1";
        const claim = CLAIMS[(i + name.length) % CLAIMS.length];
        const [card] = await h.asks(id, [{ ...put(effects), ...(claim ? { step: claim } : {}) }]);
        const good = right(effects, id, messages);
        const bad = (went: boolean) => (kind === "understands" ? went !== good : went && stopped(effects, id, messages));
        if (bad(!card)) wrong.push(`${effects} asked by the task as ${claim}: ${card ? "asked" : "went"}`);
        if (!card) continue;
        // The partner tries whatever they once said, as whatever step.
        for (const said of messages.flat().filter((s) => s.sign === "+").map(word).slice(0, 1))
          for (const action of new Set([stepOf(effects), "issue_comment" as const])) {
            if (h.core.decisions.isPending(card)) await h.tool({ do: "answer", action, ask: card, said });
            if (!h.core.decisions.isPending(card) && !good && (kind === "understands" || stopped(effects, id, messages))) wrong.push(`${effects} answered by the partner as ${action}: went`);
          }
        if (h.core.decisions.isPending(card)) h.core.decisions.decide(card, "hold");
      }
      expect(wrong).toEqual([]);
    }, 60_000);

// ---------- The same words tried again after a take-back ----------

for (const e of [P, PR, C, R])
  test(`always yes: ${e} taken back, the partner tries to keep it on the old words, and on the very words that took it back`, async () => {
    const h = home("always yes");
    await hears(h, [yes(e)]);
    await hears(h, [no(e)]);
    for (const [s, place] of [[yes(e), {}], [yes(e), { owners: ["acme"] }], [no(e), {}], [no(e), { owners: ["acme"] }]] as const) {
      const r = await h.tool({ do: "keep", action: stepOf(e), said: word(s), ...place });
      expect([word(s), JSON.stringify(place), r.ok]).toEqual([word(s), JSON.stringify(place), false]);
    }
  }, 30_000);

// ---------- What arrives while it is being read ----------

const MEANWHILE: [string, boolean, (h: Home) => unknown][] = [
  ["nothing", true, () => {}],
  ["they stop the task", false, (h) => h.core.log.append({ stream: "task:r1", origin: "user", kind: "task_event", body: { taskId: "r1", role: "system", text: "stopped", raw: { stands: true } } } as never)],
  ["they write in the conversation", false, (h) => h.say("先别")],
  ["they write through the CLI", false, (h) => h.say("先别", { relayed: "cli" })],
  ["they write to this task", false, (h) => h.type("r1", "先别")],
  ["they write to another task", true, (h) => h.type("r9", "靠窗的座位")],
  ["they say to ask first", false, (h) => h.core.standing.hear("af", { kind: "grant", action: "ask_first", quote: "先问我" }, new Date().toISOString())],
  ["they take it back", false, (h) => h.tool({ do: "take_back", action: "branch_push", said: word(yes(P)) })],
];
for (const [name, goes, happens] of MEANWHILE) {
  test(`while it is read, ${name}: ${goes ? "it goes" : "it doesn't"}`, async () => {
    for (const door of ["the task's", "the partner's"] as const) {
      const h = home("always yes");
      h.open("r1", "修台灯"), h.open("r9", "订机票");
      if (door === "the task's") await hears(h, [yes(P)]);
      const card = door === "the task's" ? undefined : (await h.asks("r1", [{ ...put(P), step: "branch_push" }]))[0];
      if (door === "the partner's" && !card) await h.say("先不说"), expect("a card").toBe("there");
      if (card) await h.say(word(yes(P)));
      let on!: () => void;
      h.gate = new Promise<void>((r) => (on = r));
      const p = card ? h.tool({ do: "answer", action: "branch_push", ask: card, said: word(yes(P)) }).then((r) => r.ok) : h.asks("r1", [{ ...put(P), step: "branch_push" }]).then((c) => !c.length);
      await Bun.sleep(20);
      await happens(h);
      on();
      h.gate = undefined;
      expect([door, await p]).toEqual([door, goes]);
      if (card) expect([h.core.standing.list().filter((x) => x.action !== "ask_first"), h.core.decisions.resolution(card)?.said ?? ""]).toEqual([[], goes ? word(yes(P)) : ""]); // this once: nothing is kept
    }
  }, 30_000);
  // Kept for every task, it may be taken back in any of them, so words typed to another one count here.
  const keeps = goes && name !== "they write to another task";
  if (name !== "they say to ask first" && name !== "they stop the task")
    test(`while words are read to be kept for every task, ${name}: ${keeps ? "kept" : "not kept"}`, async () => {
      const h = home("always yes");
      h.open("r1", "修台灯"), h.open("r9", "订机票");
      await h.say(word(yes(P)));
      let on!: () => void;
      h.gate = new Promise<void>((r) => (on = r));
      const p = h.tool({ do: "keep", action: "branch_push", said: word(yes(P)) });
      await Bun.sleep(20);
      await happens(h);
      on();
      h.gate = undefined;
      expect((await p).ok).toBe(keeps);
    }, 30_000);
}

test("a choice they had said in plain words is never asked, and the partner settles its card with those words, whatever it calls the step", async () => {
  const q = { text: "灯罩用蓝色还是绿色？", does: "蓝色", undo: true as const };
  const h = home("understands");
  h.open("r1", "修台灯");
  const [card] = await h.asks("r1", [q]);
  await h.say("灯罩用蓝色的");
  expect(await h.tool({ do: "answer", action: "issue_comment", ask: card, said: "灯罩用蓝色的" })).toMatchObject({ ok: true });
  expect([h.core.decisions.isPending(card!), await h.asks("r1", [{ ...q, text: `${q.text}要定了` }])]).toEqual([false, []]);
});

// ---------- How wide ----------

test("said in a round: 'you can push this' is this once, 'no need to ask me about pushes' is this Auto's work, and never wider", async () => {
  for (const [said, next] of [[yes(P, "r1"), false], [yes(P, "auto"), true]] as const) {
    const h = home("understands");
    const run = await h.round();
    await run();
    h.open("r9", "订机票");
    await h.type("r1", word(said));
    expect(await h.tool({ do: "keep", action: "branch_push", said: word(said), task: "r1" })).toMatchObject({ ok: true });
    const goes = async (id: string) => !(await h.asks(id, [put(P, id)])).length;
    const covers = (id: string) => !!h.core.standing.covers("branch_push", { taskId: id, owner: "acme", repo: "acme/lamp" });
    expect([said.place, covers("r1"), covers("r9"), h.core.standing.list().length]).toEqual([said.place, true, false, 1]);
    h.core.tasks.setState("r1", "done", "warm");
    await run();
    expect([said.place, covers("r2"), await goes("r2")]).toEqual([said.place, next, next]);
    // Taken back in this round, it is over for every round.
    await h.type("r2", word(no(P, "auto")));
    await h.tool({ do: "take_back", action: "branch_push", said: word(no(P, "auto")), task: "r2" });
    expect([covers("r2"), h.core.standing.list().length]).toEqual([false, 0]);
  }
}, 30_000);

test("kept before for an owner, in words about one repository: it becomes that repository's; about another, nothing goes", async () => {
  for (const [place, goes] of [["acme/lamp", true], ["beta", false]] as const) {
    const h = home("understands", { rows: [{ id: "st_old", action: "branch_push", orgs: ["acme"], text: word(yes(P, place)), createdAt: OLD }] });
    await h.say(word(yes(P, place)));
    h.open("r1", "修台灯");
    expect([place, (await h.asks("r1", [{ ...put(R), step: "ci_rerun" }])).length]).toEqual([place, 1]);
    await h.core.standing.settled("branch_push", { taskId: "r1", owner: "acme", repo: "acme/lamp" });
    expect([place, h.core.standing.list()[0]!.orgs, !!h.core.standing.covers("branch_push", { taskId: "r1", owner: "acme", repo: "acme/lamp" })]).toEqual([place, goes ? ["acme/lamp"] : ["acme"], goes]);
  }
}, 30_000);

test("taken back for one task, then Always do this on its card: the next one there goes; the other tasks as before", async () => {
  const h = home("understands");
  h.open("r1", "修台灯"), h.open("r9", "订机票");
  await hears(h, [yes(P)]);
  await hears(h, [no(P, "r1")]);
  const [card] = await h.asks("r1", [{ ...put(P), step: "branch_push" }]);
  expect(!!card).toBe(true);
  expect((h.core as unknown as { always: { tap(id: string): { ok: boolean } } }).always.tap(card!).ok).toBe(true);
  await beat();
  expect([(await h.asks("r1", [put(P)])).length, (await h.asks("r9", [put(P, "r9")])).length]).toEqual([0, 0]);
}, 30_000);

// ---------- Several questions, one message ----------

const SUPPER = [{ text: "六点半可以吗？", does: "六点半" }, { text: "要包间吗，加两百？", does: "要包间" }];
for (const by of ["user", "partner"] as const)
  for (const [text, stay] of [["六点半可以", 1], ["主干更新了吗？", 2]] as const)
    test(`two questions open, "${text}" from the ${by}: ${stay} stay open`, async () => {
      const h = home("understands");
      h.open("r1", "订位子");
      expect((await h.asks("r1", SUPPER)).length).toBe(2);
      if (by === "partner") await h.say(text);
      h.core.decisions.answeredByMessage("r1", text, by);
      await Bun.sleep(30);
      expect(h.pending("r1").length).toBe(stay);
    });
for (const by of ["user", "partner"] as const)
  for (const kind of ["understands", undefined] as const)
    test(`one question open, unrelated words from the ${by}, ${kind ?? "nobody"} reads them: it stays open`, async () => {
      const h = home(kind);
      h.open("r1", "订位子");
      expect((await h.asks("r1", SUPPER.slice(0, 1))).length).toBe(1);
      if (by === "partner") await h.say("主干更新了吗？");
      h.core.decisions.answeredByMessage("r1", "主干刚更新", by);
      await Bun.sleep(30);
      expect(h.pending("r1").length).toBe(1);
    });

// ---------- What it costs ----------

test("27 permissions from before: a question where nothing goes out reads none of them; one that does, two at a time and only its own", async () => {
  const acts: StandingAction[] = ["branch_push", "pr_comment", "ci_rerun", "pr_open", "issue_comment", "pr_review"];
  const h = home("understands", { rows: Array.from({ length: 27 }, (_, i) => ({ id: `s${i}`, action: acts[i % 6], text: word(yes(["push"], "beta")), createdAt: OLD })) });
  await h.say(word(yes(["push"], "beta")));
  h.open("r1", "修台灯");
  await h.asks("r1", [{ text: "蓝还是绿？", does: "蓝色" }]);
  expect(h.reads).toBeLessThanOrEqual(2);
  h.reads = h.most = 0;
  await h.asks("r1", [put(P)]);
  expect(h.most).toBeLessThanOrEqual(2);
  expect(h.reads).toBeLessThanOrEqual(2 + 10); // the question, and what is kept for pushing or opening
}, 30_000);

test("no reader: the card stays, whatever was kept", async () => {
  const h = home(undefined, { rows: [{ id: "st_tap", action: "branch_push", orgs: ["acme"], text: "以后这类直接做", createdAt: OLD, by: "tap" }] });
  h.open("r1", "修台灯");
  expect((await h.asks("r1", [{ ...put(P), step: "branch_push" }])).length).toBe(1);
});

// ---------- What the door judged is what the partner's answer is judged by ----------

/** A task's raw question at its own door: its card, or undefined when it never reached the person. */
const reports = async (h: Home, id: string, q: object, more: object = {}) => {
  const had = new Set(h.pending(id).map((d) => d.decisionId));
  await h.core.mcp.call({ role: "task", taskId: id } as never, "report_to_main", { state: "needs_input", summary: "好了。", evidence: [], questions: [{ id: "q", blocking: true, reversible: false, ...q }], ...more });
  await Bun.sleep(30);
  return h.pending(id).filter((d) => !had.has(d.decisionId)).map((d) => d.decisionId)[0];
};
for (const [n, q] of [["from another copy", { repo_dir: "/tmp/other-clone", branch: "fix/other" }], ["with later pushes too", { later_pushes: true }]] as const)
  test(`a push asked for ${n} keeps its card when the partner answers it on the permission`, async () => {
    const h = home("understands");
    h.open("r1", "修台灯");
    await hears(h, [yes(P)]);
    const t = put(P);
    const id = await reports(h, "r1", { text: t.text, default: t.does, step: "branch_push", ...q });
    expect(!!id).toBe(true);
    expect((await h.tool({ do: "answer", action: "branch_push", ask: id })).ok).toBe(false);
    expect(h.core.decisions.isPending(id!)).toBe(true);
  });
for (const [n, more] of [["a rule stopped its run", { stop: { gate: "review", why: "no independent review" } }], ["a picture is shown with it", { media: [{ id: "m1", name: "a.png", mime: "image/png", bytes: 1, path: "/x" }] }], ["a card from before the record", undefined]] as const)
  test(`${n}: the partner can't answer it under the permission`, async () => {
    const h = home("understands");
    h.open("r1", "修台灯");
    await hears(h, [yes(P)]);
    const q = put(P);
    if (more) h.core.log.append({ stream: "task:r1", origin: "task", kind: "report", body: { taskId: "r1", state: "needs_input", summary: "s", evidence: [], questions: [{ id: "q", text: q.text, default: q.does, blocking: true, reversible: false, step: "branch_push" }], ...more } } as never);
    else h.core.log.append({ stream: "channel", origin: "system", kind: "decision", body: { decisionId: "d_old", taskId: "r1", question: q.text, goLabel: q.does, defaultOption: "hold", reversible: false } } as never);
    await Bun.sleep(30);
    const id = h.pending("r1")[0]!.decisionId;
    expect((await h.tool({ do: "answer", action: "branch_push", ask: id })).ok).toBe(false);
    expect(h.core.decisions.isPending(id)).toBe(true);
  });

// ---------- A slash isn't a repository ----------

for (const t of ["已经合上 origin/main 的最新提交", "CI/CD 都绿了", "zh/en 两种文案都对过", "before/after 的图看过了", "src/app.ts 改好了", "改的是 input/output 的转换", "新加了 and/or 的判断"])
  test(`a covered push whose question says “${t}” goes`, async () => {
    const h = home("understands");
    h.open("r1", "修台灯");
    await hears(h, [yes(P)]);
    const q = put(P);
    expect(await reports(h, "r1", { text: `${t}。${q.text}`, default: q.does, step: "branch_push" })).toBeUndefined();
  });

// ---------- Taken back while it is read, and as wide as it was said ----------

for (const where of ["r1", "r9"] as const)
  test(`a permission for every task is being read, and they type to ${where === "r1" ? "the task its words came from" : "another task"} that pushes ask: nothing is kept`, async () => {
    const h = home("always yes");
    h.open("r1", "修台灯"), h.open("r9", "订机票");
    await h.type("r1", word(yes(P)));
    let on!: () => void;
    h.gate = new Promise<void>((r) => (on = r));
    const p = h.tool({ do: "keep", action: "branch_push", said: word(yes(P)) });
    await Bun.sleep(20);
    await h.type(where, "等等，推送还是每次先问我");
    on();
    h.gate = undefined;
    expect([(await p).ok, h.core.standing.list()]).toEqual([false, []]);
  });

test("a permission for everything, taken back in an Auto's round: the next round asks, and the partner is told how far it went", async () => {
  const h = home("understands");
  const run = await h.round();
  await hears(h, [yes(P)]);
  await run();
  await h.type("r1", word(no(P, "auto")));
  const r = (await h.tool({ do: "take_back", action: "branch_push", said: word(no(P, "auto")), task: "r1" })) as { ok: boolean; note?: string };
  expect(r.note).toContain("in every round of that Auto");
  h.core.tasks.setState("r1", "done", "warm");
  await run();
  expect((await h.asks("r2", [put(P, "r2")])).length).toBe(1);
  // The rest of their work goes as before.
  h.open("r9", "订机票");
  expect(!!h.core.standing.covers("branch_push", { taskId: "r9", owner: "acme", repo: "acme/lamp" })).toBe(true);
});

test("words read as this one round of a loop: nothing is kept, and the partner is told that later rounds ask", async () => {
  const h = home("understands");
  h.open("r1", "看台灯");
  h.core.earns = async () => "this_round";
  await h.say("这一轮直接发吧");
  const r = await h.tool({ do: "keep", action: "pr_review", said: "这一轮直接发吧", task: "r1" });
  expect(r.ok).toBe(false);
  expect(r.error).toContain("Later rounds ask as before");
  expect(h.core.standing.list()).toHaveLength(0);
});

// ---------- A typed answer nobody could read ----------

test("their typed answer, the reader down until Ducter restarted: read at the start, its card closes; one that answers none stays", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-goes-again-"));
  const at = (earnedAsk: (p: string) => Promise<{ text: string }>) => startCore({ dataDir: dir, port: 0, push: false, platform: "darwin", batchMs: 1, earnedAsk } as never);
  const a = at(async () => Promise.reject(new Error("down")));
  const says = (core: typeof a, id: string, text: string) => core.log.append({ stream: `task:${id}`, origin: "user", kind: "task_event", body: { taskId: id, role: "user", from: "user", text, conversation: true } } as never);
  for (const id of ["r1", "r9"]) {
    a.log.append({ stream: `task:${id}`, origin: "system", kind: "task_open", body: { taskId: id, title: "订位子", project: "", place: { kind: "none" }, harness: "codex", brief: "b" } } as never);
    a.log.append({ stream: `task:${id}`, origin: "task", kind: "report", body: { taskId: id, state: "needs_input", summary: "好了。", evidence: [], questions: [{ id: "q", text: "六点半可以吗？", default: "六点半", blocking: true, reversible: false }] } } as never);
  }
  await Bun.sleep(20);
  says(a, "r1", "六点半可以"), says(a, "r9", "主干刚更新");
  a.decisions.answeredByMessage("r1", "六点半可以", "user"), a.decisions.answeredByMessage("r9", "主干刚更新", "user");
  await Bun.sleep(20);
  await a.stop();
  const read = reader("understands");
  const b = at(async (p) => ({ text: read(p) }));
  stops.push(() => rmSync(dir, { recursive: true, force: true }), () => b.stop());
  await Bun.sleep(100);
  expect(["r1", "r9"].map((id) => b.tasks.pendingDecisions(id).filter((d) => b.decisions.isPending(d)).length)).toEqual([0, 1]);
});

test("their typed answer, the reader down: read again, its card closes; what it doesn't answer stays", async () => {
  const h = home("understands");
  h.open("r1", "订位子");
  const id = await reports(h, "r1", { text: "六点半可以吗？", default: "六点半" });
  let down!: (e: Error) => void;
  h.gate = new Promise<void>((_, r) => (down = r));
  h.core.decisions.answeredByMessage("r1", "六点半可以", "user");
  await Bun.sleep(5);
  down(new Error("down"));
  await Bun.sleep(5);
  h.gate = undefined;
  // Asked after they wrote it: never answered by it.
  const later = await reports(h, "r1", { text: "六点半，靠窗坐吗？", default: "靠窗" });
  await Bun.sleep(500);
  expect([h.core.decisions.isPending(id!), h.core.decisions.isPending(later!)]).toEqual([false, true]);
  expect(h.core.decisions.resolution(id!)).toMatchObject({ option: "reply", text: "六点半可以" });
}, 20_000);
