// D540: hel's 2026-11-24 review loop and PR #551, replayed with fakes (a fake gh, a fake clock, a
// stub runner; no model, no network). The person had said reviews go without asking; the partner
// "arranged" a round for #551 by writing the Keep's goal, which no round reads; the round found
// nothing to change in #551, and review_report had no way to post a review without line comments;
// asked again, the task drafted a file and handed it to "Ducter" in a progress report, which nobody
// acts on. Now: the one-off ask and the standing permission both reach the round's wake, a review
// with only its conclusion posts at once, and nothing waits for the next round.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Runner, TaskCard } from "@ducter/protocol";
import { FakeClock } from "../src/clock.ts";
import { startCore, type Core } from "../src/core.ts";
import { heldAtDoor, type TurnCause } from "@ducter/protocol/src/turn-door.ts";
import { wordsAlone } from "./ask-words.ts";
import { SINCE_START } from "../src/ask-gate.ts";
import type { StandingSaying } from "../src/standing.ts";
import { goesBrief } from "../../runner/src/brief.ts";
import { fakeGh, type FakeIssue } from "./fake-gh-issues.ts";
import { tempDir, tick } from "./helpers.ts";

const MIN = 60_000;
const NOW = Date.parse("2026-11-24T09:03:00Z");
const BRIEF = "你能帮我准备好能 review nowledge-co 这个 org 下的 repo at 我们和 request 我们为了 code review 请求么，然后请你按照 nowledge-co/mem 里 review skill 的方式仔细进行 review。你大概每 45 分钟查看一轮就好，每一轮仔细 review，结束之前，要再看一次有没有新的请求";
const SAID = "我说了很多遍了， review 评审直接发，别问我确认";
const STEER = "这一轮优先直接评审 https://github.com/nowledge-co/nowledge-labs-website/pull/551 的最新改动，核对已有评审避免重复，直接在 PR 上提交评审";
const HEAD = "b4bb87552193a1c0ffee0000000000000000abcd";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});
const flush = async () => {
  for (let i = 0; i < 30; i++) await tick();
};
const pr = (repo: string, number: number, title: string): FakeIssue => ({ repo, number, title, pr: true, assigned: false, review: true, author: "mei-chen", updated: new Date(NOW - number).toISOString(), diff: "diff --git a/x b/x\n+x\n" });

function boot(earnedAsk?: (p: string) => Promise<{ text: string }>) {
  const t = tempDir();
  const clock = new FakeClock(NOW);
  const gh = fakeGh([pr("nowledge-co/nowledge-labs-website", 551, "fix(labs): restore Inception heading hierarchy in all locales"), pr("nowledge-co/mem", 11041, "fix(codex): sync new messages after history conflicts"), pr("acme/site", 7, "Pricing page")], { login: "wey-gu" });
  const core: Core = startCore({ ...(earnedAsk ? { earnedAsk } : {}), dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5, clock, defaultDelayMs: 60_000, askRead: async (p: string) => (seen.push(p), mid.does?.(), mid.down ? { text: "sorry" } : (rounded(p) ?? { text: "{}" })), taskSources: { ghRun: (async (args: string[], o: never) => (mid.slow && args.some((a) => a.endsWith("/reviews")) && (await Bun.sleep(mid.slow)), gh.run(args, o))) as typeof gh.run, ghEnv: {}, home: join(t.dir, "home"), pollMs: 3_600_000, boundMs: 0, quietMs: 0, today: () => "2026-11-24", now: () => clock.now() } });
  stops.push(t.cleanup, () => core.stop());
  core.settings.set({ language: "zh" });
  core.setPartner({ onTrigger: () => {} });
  const woke: { taskId: string; text: string }[] = [];
  const runner = {
    harness: {
      start: async () => {
        throw new Error("no model in this test");
      },
      available: async () => [],
    },
    async openTask(): Promise<TaskCard> {
      throw new Error("no");
    },
    send: async (taskId: string, text: string) => {
      woke.push({ taskId, text });
      core.tasks.setState(taskId, "working", "hot");
      return { delivered: "prompted" as const };
    },
    atDoor: (id: string, cause: TurnCause) => heldAtDoor(cause, { part: core.stoppedByThem(id) }),
    interrupt: async () => {},
    drop: async () => {},
  };
  core.setRunner(runner as unknown as Runner);
  return { core, clock, gh, woke, ts: core.taskSources };
}
type Boot = ReturnType<typeof boot>;

const grant: StandingSaying = { kind: "grant", action: "pr_review", orgs: ["nowledge-co"], quote: SAID };
const partner = (b: Boot, tool: string, args: unknown) => b.core.mcp.call({ role: "partner" } as never, tool, args) as Promise<Record<string, unknown>>;
const report = (b: Boot, args: unknown) => b.core.mcp.call({ role: "task", taskId: "swj3zc4w" } as never, "review_report", args) as Promise<string>;
const cards = (b: Boot) => b.core.log.read({ stream: "channel", kinds: ["decision"], limit: 100 }).map((e) => e.body as Bodies["decision"]).filter((d) => d.src?.kind === "reviews");
const writes = (b: Boot) => b.core.log.read({ stream: "channel", kinds: ["source_write"], limit: 100 }).map((e) => e.body as Bodies["source_write"]).filter((w) => w.state !== "sending");

/** The loop as hel had it: the review task in rounds, resting on its 45-minute timer. */
async function rounds(b: Boot, kept = true) {
  await b.ts.add("github");
  await b.ts.look();
  b.core.log.append({ stream: "task:swj3zc4w", origin: "partner", kind: "task_open", body: { taskId: "swj3zc4w", title: "持续评审 nowledge-co 的 PR", project: "", place: { kind: "none", device: "local" }, harness: "codex", brief: BRIEF, needs: { reviews: true } } });
  b.core.tasks.setState("swj3zc4w", "working", "hot");
  if (kept) b.core.standing.hear("tool:30746", grant, new Date(NOW).toISOString(), 30746);
  await b.core.mcp.call({ role: "task", taskId: "swj3zc4w" } as never, "wait_for", { reason: "45 分钟后复查 nowledge-co 评审请求", afterMinutes: 45 });
  b.core.tasks.setState("swj3zc4w", "blocked", "warm");
  await flush();
  b.core.keeps.sync();
}

test("hel's #551: the one-off ask and the standing permission both reach the round; a review with nothing to change posts at once, no card, never the next round", async () => {
  const b = boot();
  await rounds(b);
  // Round 301 had listed #551 with no review of its own (nothing to change, so nothing could post).
  await report(b, { prs: [{ ref: "nowledge-co/nowledge-labs-website#551", head: HEAD, ci: "pending", changed: false, gist: "三语标题层级" }] });
  expect(b.gh.reviews).toEqual([]);

  // 17:47 local: 「请 review 的 loop 直接 review …/pull/551 吧」: the partner steers the next round, now.
  const r = await partner(b, "keep_change", { id: "swj3zc4w", also: STEER, once: true, action: "look_now" });
  expect(r).toMatchObject({ ok: true, roundAsk: STEER, starts: "now", nextRound: "kept: that round's wake carries it first" });
  // Never its goal: the Keep's end stays as it was.
  const k = b.core.keeps.get(b.core.keeps.ofTask("swj3zc4w")!.id)!;
  expect(k.until).toBeUndefined();
  expect(k.next?.text).toBe(STEER);

  b.clock.advance(2_000);
  await flush();
  expect(b.woke).toHaveLength(1);
  const wake = b.woke[0]!.text;
  expect(wake).toContain("这是循环里的一轮");
  // The steer, first thing in its own line, in the person's words.
  // D593: inside the Keep's own words, as this round's only.
  expect(wake).toContain(`这一轮对方交代先做（只限这一轮）：「${STEER}」`);
  // The standing permission as a fact, with where, their words and the one means.
  expect(wake).toContain("对方说过 PR 评审不用问、直接发（nowledge-co 下的 PR");
  expect(wake).toContain(SAID);
  expect(wake).toContain("review_report");
  expect(wake).toContain("不要自己跑 gh pr review");
  // Taken: the Keep doesn't carry it any more.
  expect(b.core.keeps.get(k.keepId)!.next).toBeUndefined();

  // The round reviews #551 (same head, nothing to change): its conclusion alone is the review.
  const out = await report(b, {
    prs: [
      { ref: "nowledge-co/nowledge-labs-website#551", head: HEAD, ci: "pending", changed: true, body: "Reviewed b4bb875: H2 goes from 14 px to 20 px in the shared template and H3 stays at 16 px; the browser assertions cover en, zh and ja. Nothing blocking. Please attach the candidate screenshots and the Chromium and Firefox runs." },
      { ref: "nowledge-co/mem#11041", head: "4aa1e8eaf457", ci: "failing", changed: false },
    ],
  });
  expect(out).toContain("1 review went to GitHub without asking");
  expect(b.gh.reviews).toHaveLength(1);
  expect(b.gh.reviews[0]).toMatchObject({ repo: "nowledge-co/nowledge-labs-website", number: 551, event: "COMMENT", comments: [] });
  expect(b.gh.reviews[0]!.body).toContain("Nothing blocking");
  // Posted under their words, through the one audited write; no card, nothing parked for a round.
  expect(writes(b).filter((w) => w.op === "review")).toMatchObject([{ by: "rule", state: "done", said: SAID }]);
  expect(cards(b)).toEqual([]);

  // Asked again between rounds, at the same head: posted once, never twice.
  await report(b, { prs: [{ ref: "nowledge-co/nowledge-labs-website#551", head: HEAD, changed: true, body: "Same review." }] });
  expect(b.gh.reviews).toHaveLength(1);

  // The next round's wake: the one-off ask is gone, the standing permission is said again.
  await b.core.mcp.call({ role: "task", taskId: "swj3zc4w" } as never, "wait_for", { reason: "45 分钟后复查 nowledge-co 评审请求", afterMinutes: 45 });
  b.core.tasks.setState("swj3zc4w", "blocked", "warm");
  await flush();
  b.clock.advance(46 * MIN);
  await flush();
  const next = b.woke.at(-1)!.text;
  expect(b.woke.length).toBeGreaterThanOrEqual(2);
  expect(next).not.toContain(STEER);
  expect(next).toContain("对方说过 PR 评审不用问");
});

test("a one-off ask while a round is under way reaches it now; a review outside the permission is on a card at once", async () => {
  const b = boot();
  await rounds(b);
  b.clock.advance(46 * MIN);
  await flush();
  expect(b.woke).toHaveLength(1);
  expect(b.core.tasks.get("swj3zc4w")!.attention).toBe("working");
  const r = await partner(b, "keep_change", { id: "swj3zc4w", also: STEER, once: true });
  expect(r).toMatchObject({ ok: true, nextRound: "told: the round under way has it now" });
  expect(b.woke.at(-1)!.text).toContain(`对方刚交代，这一轮先做：「${STEER}」`);
  expect(b.core.keeps.get(b.core.keeps.ofTask("swj3zc4w")!.id)!.next).toBeUndefined();

  // Another org isn't inside what they said: one card now, not a sentence in a report.
  await report(b, { prs: [{ ref: "acme/site#7", head: "d4e5f60", changed: true, body: "Looks right; one question on the price rounding." }] });
  expect(b.gh.reviews).toEqual([]);
  expect(cards(b)).toHaveLength(1);
  // What the card set off (Ongoing's refresh) settles inside this test, never in the next one.
  await flush();
  await new Promise((r) => setTimeout(r, 50));
});

test("the brief says it too: reviews go without asking, through review_report, at once", () => {
  const text = goesBrief([{ action: "pr_review", words: SAID, where: ["nowledge-co"] }]);
  expect(text).toContain("posting PR reviews in nowledge-co");
  expect(text).toContain(SAID);
  expect(text).toContain("review_report");
  expect(text).toContain("never run gh pr review yourself");
});

test("a review task's goes carry the review permission; any other task's don't", async () => {
  const b = boot();
  await rounds(b);
  expect(b.core.goesFor!("swj3zc4w").map((s) => s.action)).toContain("pr_review");
  b.core.log.append({ stream: "task:other", origin: "partner", kind: "task_open", body: { taskId: "other", title: "Fix the flaky test", project: "", place: { kind: "none", device: "local" }, harness: "codex", brief: "Fix the flaky auth test." } });
  expect(b.core.goesFor!("other").map((s) => s.action)).not.toContain("pr_review");
});

/** What the reader was asked, what happens while it reads, and whether it answers anything of use. */
const seen: string[] = [];
const mid: { does?: () => void; down?: boolean; /** ms GitHub takes to post one. */ slow?: number } = {};
afterEach(() => void ((seen.length = 0), delete mid.does, delete mid.down, delete mid.slow));
/** A reader that heeds the prompt's rounds: a line from an earlier one counts only when it names a pull request the step names. */
const rounded = (p: string) => {
  const read = wordsAlone(p, true, "先别发", "发吧");
  if (!read || !p.startsWith(SINCE_START)) return read;
  const step = p.split("<steps>")[1]!.split("</steps>")[0]!.split("(a line")[0]!;
  const lines = p.split("<later_lines oldest_first>\n")[1]!.split("\n</later_lines>")[0]!.split(/\n(?=L\d+)/);
  const j = JSON.parse(read.text) as Record<string, [string, string]>;
  lines.forEach((l, i) => {
    const named = l.match(/#\d+/g) ?? [];
    if (named.length ? !named.some((n) => step.includes(n)) : l.includes("(said in an earlier round)")) j[`L${i + 1}`]![1] = "other";
  });
  return { text: JSON.stringify(j) };
};
const REVIEWED = (ref: string, head = HEAD) => ({ ref, head, ci: "green", changed: true, body: "Reviewed. Nothing blocking." });
const types = (b: Boot, text: string) => b.core.log.append({ stream: "task:swj3zc4w", origin: "user", kind: "task_event", body: { taskId: "swj3zc4w", role: "user", from: "user", text, conversation: true } } as never);

test("D1282: what they said to the round, or a Stop, holds its reviews back though reviews go without asking; nothing said, they go", async () => {
  for (const [name, does, posted] of [
    ["nothing", () => {}, 2],
    ["something else", (b: Boot) => types(b, "CI 那个红的先看看"), 2],
    ["hold", (b: Boot) => types(b, "先别发，我看过再说"), 0],
    ["hold on one", (b: Boot) => types(b, "这个 #551 的评审先别发，我看过再说"), 1],
    ["stop", (b: Boot) => b.core.log.append({ stream: "task:swj3zc4w", origin: "user", kind: "task_event", body: { taskId: "swj3zc4w", role: "system", text: "stopped", raw: { stands: true } } } as never), 0],
  ] as const) {
    const b = boot();
    await rounds(b);
    b.clock.advance(1000);
    does(b);
    await report(b, { prs: [REVIEWED("nowledge-co/nowledge-labs-website#551"), REVIEWED("nowledge-co/mem#11041")] });
    await flush();
    expect([name, b.gh.reviews.length]).toEqual([name, posted]);
  }
});

test("D1282: a loop's rounds are one task: words about one round keep nothing, and the partner is told so; words for every round are kept", async () => {
  for (const [reads, ok, posted] of [['{"allowed":"review 551 directly","fits":false,"only":[1]}', false, 0], ['{"allowed":"reviews go directly","fits":true}', true, 1]] as const) {
    const b = boot(async () => ({ text: reads }));
    await rounds(b, false);
    const line = b.core.keeps.ofTask("swj3zc4w")!;
    expect(line.rounds).toBe("one task");
    const text = "请 review 的 loop 直接 review 551 吧";
    const e = b.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } } as never);
    const row = { action: "pr_review" as const, taskId: "swj3zc4w", taskTitle: "持续评审" };
    const read = await b.core.earns!({ said: text, persona: "default", row } as never);
    expect(read === "fits" || typeof read === "object").toBe(ok);
    if (!ok) expect(read).toBe("this_round");
    if (ok) b.core.standing.hear("k", { kind: "grant", action: "pr_review", quote: text, taskId: "swj3zc4w" }, e.ts, e.seq);
    b.clock.advance(50 * MIN);
    await flush();
    await report(b, { prs: [REVIEWED("nowledge-co/mem#11041")] });
    await flush();
    expect(b.gh.reviews).toHaveLength(posted);
  }
});

const A = "nowledge-co/nowledge-labs-website#551", B2 = "nowledge-co/mem#11041";
const posted = (b: Boot) => b.gh.reviews.map((r) => `#${r.number}`);
const openCards = (b: Boot) => cards(b).filter((c) => b.core.decisions.openIds().includes(c.decisionId));
const taps = async (b: Boot, option: "go" | "hold") => (b.clock.advance(1000), b.core.decisions.decide(openCards(b)[0]!.decisionId, option), await flush());
/** The loop rests, and its next round reports these. */
const next = async (b: Boot, ...prs: ReturnType<typeof REVIEWED>[]) => {
  await b.core.mcp.call({ role: "task", taskId: "swj3zc4w" } as never, "wait_for", { reason: "45 分钟后复查", afterMinutes: 45 });
  b.core.tasks.setState("swj3zc4w", "blocked", "warm");
  b.clock.advance(50 * MIN);
  await flush();
  await report(b, { prs });
  await flush();
};
const started = async (kept = true) => {
  const b = boot();
  await rounds(b, kept);
  b.clock.advance(1000);
  return b;
};
const allow = async (b: Boot) => {
  const e = b.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: SAID } } as never);
  b.core.standing.hear("tool:9", grant, e.ts, e.seq);
  await flush();
};

test("D1282: Not now on a round's review holds it at that commit: no later round, permission or card brings it back; a new commit does, and so do words that let it go", async () => {
  for (const how of ["reader down", "no permission yet"]) {
    const b = await started(how === "reader down");
    if (how === "reader down") types(b, "CI 那个红的先看看"), (mid.down = true);
    await report(b, { prs: [REVIEWED(A)] });
    await flush();
    expect([how, posted(b), openCards(b).length]).toEqual([how, [], 1]);
    await taps(b, "hold");
    mid.down = false;
    if (how !== "reader down") await allow(b);
    await next(b, REVIEWED(B2));
    expect([how, posted(b), openCards(b).length]).toEqual([how, ["#11041"], 0]);
  }
  const b = await started(false);
  await report(b, { prs: [REVIEWED(A)] });
  await taps(b, "hold");
  await allow(b);
  await next(b, REVIEWED(A, "c".repeat(40)));
  expect(posted(b)).toEqual(["#551"]);
  const w = await started(false);
  await report(w, { prs: [REVIEWED(A)] });
  await taps(w, "hold");
  await allow(w);
  w.clock.advance(1000);
  types(w, "#551 我看过了，发吧");
  await next(w, REVIEWED(B2));
  expect(posted(w).sort()).toEqual(["#11041", "#551"]);
});

test("D1282: their last word about a review decides: a Go on its card, or words after the hold, let its next commits go", async () => {
  const b = await started();
  types(b, "这个 #551 的评审先别发，我看过再说");
  await report(b, { prs: [REVIEWED(A)] });
  await flush();
  expect([posted(b), openCards(b).length]).toEqual([[], 1]);
  await taps(b, "go");
  await next(b, REVIEWED(A, "c".repeat(40)));
  expect([posted(b), openCards(b).length]).toEqual([["#551", "#551"], 0]);
  b.clock.advance(1000);
  types(b, "#551 先别发");
  await next(b, REVIEWED(A, "d".repeat(40)));
  expect([posted(b).length, openCards(b).length]).toEqual([2, 1]);
  const w = await started();
  types(w, "#551 先别发"), w.clock.advance(5000), types(w, "#551 我看过了，发吧");
  await report(w, { prs: [REVIEWED(A)] });
  await flush();
  expect(posted(w)).toEqual(["#551"]);
});

test("D1282: a comment let go elsewhere says nothing of a review they put off", async () => {
  const b = await started();
  types(b, "这个 #551 的评审先别发，我看过再说");
  b.clock.advance(1000);
  b.core.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id: "a1", taskId: "swj3zc4w", question: "在 #12 下回一句？", would: "go", why: "handed", acts: ["progress_comment"], ms: 1 } } as never);
  await report(b, { prs: [REVIEWED(A)] });
  await flush();
  expect(posted(b)).toEqual([]);
});

test("D1282: a hold typed in one round is for that round's reviews, or the pull request it names; a later round's go", async () => {
  const b = await started();
  await report(b, { prs: [REVIEWED(B2)] });
  await flush();
  b.clock.advance(1000);
  types(b, "先别发，我看过再说");
  await next(b, REVIEWED(A));
  expect([posted(b), openCards(b).length]).toEqual([["#11041"], 1]);
  await next(b, REVIEWED(B2, "c".repeat(40)));
  expect(posted(b)).toEqual(["#11041", "#11041"]);
  expect(openCards(b)[0]!.src!.items!.map((x) => x.item.ref)).toEqual([A]); // its own round's still waits
});

test("D1282: what they say meanwhile is read, not feared: thanks or another matter stops no review; a hold does", async () => {
  for (const [text, out] of [["谢谢", 2], ["先别发", 0]] as const) {
    const b = await started();
    types(b, "好的");
    let n = 0;
    mid.does = () => void (++n === 1 && types(b, text));
    await report(b, { prs: [REVIEWED(A), REVIEWED(B2)] });
    await flush();
    expect([text, posted(b).length]).toEqual([text, out]);
  }
});

test("D1282: a finished round's reviews go once reviews are let go; a stopped or dropped one's don't", async () => {
  for (const [end, out] of [["done", 1], ["dropped", 0], ["stop", 0]] as const) {
    const b = boot();
    await b.ts.add("github");
    await b.ts.look();
    b.core.log.append({ stream: "task:swj3zc4w", origin: "partner", kind: "task_open", body: { taskId: "swj3zc4w", title: "Review round", project: "", place: { kind: "none", device: "local" }, harness: "codex", brief: BRIEF, needs: { reviews: true } } });
    b.core.tasks.setState("swj3zc4w", "working", "hot");
    await report(b, { prs: [REVIEWED(A)] });
    await flush();
    if (end === "stop") b.core.log.append({ stream: "task:swj3zc4w", origin: "user", kind: "task_event", body: { taskId: "swj3zc4w", role: "system", text: "stopped", raw: { stands: true } } } as never);
    else b.core.tasks.setState("swj3zc4w", end, "parked");
    await flush();
    await allow(b);
    expect([end, posted(b).length]).toEqual([end, out]);
  }
});

const C = (x: string) => x.repeat(40);
test("D1282: Not now stands at every commit it was tapped on, in full or short, when it comes back to one; a commit sent once isn't sent again by its short name", async () => {
  const no = async (b: Boot, head: string) => {
    mid.down = true;
    await next(b, REVIEWED(A, head));
    await taps(b, "hold");
    mid.down = false;
  };
  const b = await started();
  types(b, "CI 那个红的先看看");
  await no(b, HEAD);
  await next(b, REVIEWED(A, HEAD.slice(0, 8)));
  expect(posted(b)).toEqual([]);
  await no(b, C("c"));
  await next(b, REVIEWED(A));
  expect(posted(b)).toEqual([]);
  await next(b, REVIEWED(A, C("d")));
  expect(posted(b)).toEqual(["#551"]);
  await next(b, REVIEWED(A, C("d").slice(0, 7)));
  expect(posted(b)).toEqual(["#551"]);
});

test("D1282: a Go on a review's card while the next round is being read posts it once, however slow GitHub is", async () => {
  const b = await started();
  types(b, "CI 那个红的先看看");
  mid.down = true;
  await report(b, { prs: [REVIEWED(A)] });
  await flush();
  const card = openCards(b)[0]!;
  mid.down = false;
  let n = 0;
  mid.slow = 60;
  mid.does = () => void (++n === 1 && (b.clock.advance(1000), b.core.decisions.decide(card.decisionId, "go")));
  await next(b, REVIEWED(A));
  await Bun.sleep(200);
  await flush();
  expect(n).toBeGreaterThan(0);
  expect(posted(b)).toEqual(["#551"]);
});

test("D1282: a review that was being posted when Ducter stopped isn't posted again by itself: its card says it may be there", async () => {
  const b = await started();
  const item = { source: b.ts.view().sources[0]!.id, kind: "github" as const, ref: A, label: "#551", title: "x" };
  b.core.log.append({ stream: "channel", origin: "system", kind: "source_write", body: { source: item.source, item, op: "review", state: "sending", callId: "sw_cut", by: "rule", taskId: "swj3zc4w", text: JSON.stringify({ at: HEAD.slice(0, 7), body: "Reviewed. Nothing blocking.", notes: [] }) } } as never);
  await report(b, { prs: [REVIEWED(A)] });
  await flush();
  expect(posted(b)).toEqual([]);
  expect(openCards(b)[0]!.question).toContain("可能有的已经发出去了");
  await taps(b, "go");
  expect(posted(b)).toEqual(["#551"]);
});

test("D1282: a Go still being posted at one commit doesn't swallow the next round's review, in the same words, at another", async () => {
  const b = await started();
  types(b, "CI 那个红的先看看");
  mid.down = true;
  await report(b, { prs: [REVIEWED(A)] });
  await flush();
  mid.down = false;
  mid.slow = 60;
  b.core.decisions.decide(openCards(b)[0]!.decisionId, "go");
  await next(b, REVIEWED(A, C("c")));
  await Bun.sleep(200);
  await flush();
  expect(posted(b)).toEqual(["#551", "#551"]);
});

const lines = (b: Boot) => b.core.log.read({ stream: "channel", kinds: ["ai_msg"], limit: 50 }).map((e) => (e.body as Bodies["ai_msg"]).text);
/** Answers the open card while the round that reports these is being read. */
const answers = async (b: Boot, option: "go" | "hold", ...prs: ReturnType<typeof REVIEWED>[]) => {
  const card = openCards(b)[0]!;
  let n = 0;
  mid.does = () => void (++n === 1 && ((mid.down = true), b.clock.advance(1000), b.core.decisions.decide(card.decisionId, option)));
  await next(b, ...prs);
  expect(n).toBeGreaterThan(0);
  delete mid.does;
};
test("D1323: a Go covers what its card showed: a review rewritten since isn't posted, it is said, and the new one is on a card of its own; the unchanged ones go", async () => {
  const b = await started();
  types(b, "CI 那个红的先看看");
  mid.down = true;
  await report(b, { prs: [REVIEWED(A), REVIEWED(B2)] });
  await flush();
  mid.down = false;
  await answers(b, "go", { ...REVIEWED(A), body: "Reviewed again. One problem." });
  expect(posted(b)).toEqual(["#11041"]);
  expect(lines(b).filter((t) => t.includes("labs-website#551") && t.includes("没有发") && !t.includes("#11041"))).toHaveLength(1);
  expect(b.woke.some((w) => w.text.includes("1 was rewritten after that card was made"))).toBe(true);
  expect(openCards(b).map((c) => c.src!.items!.map((x) => x.item.ref))).toEqual([[A]]);
  await taps(b, "go");
  expect(posted(b)).toEqual(["#11041", "#551"]);
  expect(b.gh.reviews.at(-1)!.body).toContain("Reviewed again.");
});

test("D1323: the same words at another commit are another review; a Not now is for the commit its card showed, not the newer one", async () => {
  for (const option of ["go", "hold"] as const) {
    const b = await started();
    types(b, "CI 那个红的先看看");
    mid.down = true;
    await report(b, { prs: [REVIEWED(A)] });
    await flush();
    mid.down = false;
    await answers(b, option, REVIEWED(A, C("c")));
    expect([option, posted(b), openCards(b).length]).toEqual([option, [], 1]);
    mid.down = false;
    await next(b, REVIEWED(A, C("c")));
    expect([option, posted(b)]).toEqual([option, ["#551"]]);
    if (option === "hold") await next(b, REVIEWED(A));
    expect([option, posted(b)]).toEqual([option, ["#551"]]);
  }
});

test("D1323: many later reviews don't make Ducter forget a Not now", async () => {
  const b = await started();
  types(b, "CI 那个红的先看看");
  mid.down = true;
  await report(b, { prs: [REVIEWED(A)] });
  await flush();
  await taps(b, "hold");
  mid.down = false;
  const many = Array.from({ length: 45 }, (_, i) => 20_000 + i);
  b.gh.issues.push(...many.map((n) => ({ state: "open" as const, ...pr("nowledge-co/mem", n, `Change ${n}`) }) as never));
  for (let i = 0; i < 45; i += 15) await next(b, ...many.slice(i, i + 15).map((n) => REVIEWED(`nowledge-co/mem#${n}`)));
  expect(posted(b)).toHaveLength(45);
  await next(b, REVIEWED(A));
  expect(posted(b)).not.toContain("#551");
});
