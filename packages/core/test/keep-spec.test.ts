// D829 (research/266): a Keep declared in a file in a repository, on a home with hel's older
// records (the PR babysitter helper, the review loop, the weekly routine) and a fake `gh` in place of
// GitHub. Export prints a file that reads back as the same Keep; adopt binds it after one Go; then the
// file is read one way: the same blob does nothing, a narrowing applies with a line naming the
// commit, a widening asks the keeper's Go (D61: nothing else applies it), a broken file keeps the
// last good one running with one ask, a deleted file pauses the Keep (D831). A talked rule
// change on a bound Keep that no person's own message asked for is answered with where the rule
// lives and never applied; the person's own page edit applies (auto-two-way.test.ts has the rest).
// D831 (brief e): the file is the open format (`auto: 1`), fields carry their new names
// (`task: each-item`, `runs-on: wey-gu`, `max-per-day:`, `when:`), and the `when:` schedule is
// one model read from a parsed file back into fires on the clock.
import { afterEach, describe, expect, test } from "bun:test";
import type { Bodies, KeepBody, RoutineTrigger, TaskCard } from "@ducter/protocol";
import { parseKeepSpec, renderKeepSpec } from "@ducter/protocol";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { startCore, triggersPartner } from "../src/core.ts";
import { ghSpecReader } from "../src/keep-specs.ts";
import { createAutoGit } from "../src/auto-git.ts";
import { nextFirings } from "../src/schedule.ts";
import { blobSha, fakeGitHubWorld } from "./fixtures/fake-github.ts";
import { tempDir } from "./helpers.ts";
import { seedOld } from "./fixtures/keeps-old.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const REPO = "nowledge-co/mem";
const PATH = ".ducter/keeps/pr-babysitter.md";

/** A fake GitHub behind a fake `gh api` (fixtures/fake-github.ts), with this file's one path. */
export function fakeGitHub() {
  const world = fakeGitHubWorld({ repo: REPO });
  return {
    ...world,
    blobSha,
    write: (text: string, author = "wey-gu") => world.write(PATH, text, author),
    remove: (author = "wey-gu") => world.remove(PATH, author),
  };
}

function boot(dir: string, github: ReturnType<typeof fakeGitHub>, o: { otherDucters?: () => string[] } = {}) {
  const core = startCore({ dataDir: dir, port: 0, batchMs: 5, keeps: { endAsk: async () => ({ none: true }), specRead: ghSpecReader(github.gh), specGit: createAutoGit({ gh: github.gh }), specEveryMs: 3_600_000, ...(o.otherDucters ? { specOtherDucters: o.otherDucters } : {}) }, deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [{ harness: "claude-code", installed: true, loggedIn: true }], kind: async () => "laptop" } });
  core.setPartner({ onTrigger: () => {} });
  let n = 0;
  core.setRunner({
    harness: { start: async () => ({}) as never, available: async () => [] },
    async openTask(input: Parameters<Runner["openTask"]>[0]): Promise<TaskCard> {
      const taskId = `run${++n}`;
      core.log.append({ stream: `task:${taskId}`, origin: "system", kind: "task_open", body: { taskId, title: input.title, project: "", place: { kind: "none" }, harness: input.harness ?? "claude-code", brief: input.brief } });
      core.tasks.setState(taskId, "working", "hot");
      return core.tasks.get(taskId)!;
    },
    send: async () => ({ delivered: "prompted" as const }),
    interrupt: async () => {},
    drop: async () => {},
  } as unknown as Runner);
  return core;
}

const tick = () => new Promise((r) => setTimeout(r, 20));
const babysitter = (core: ReturnType<typeof boot>) => core.keeps!.all().find((k) => k.from.kind === "helper" && k.life === "on") as KeepBody;
const edits = (core: ReturnType<typeof boot>, id: string) => core.log.read({ stream: `keep:${id}`, kinds: ["keep_edit"], limit: 50 }).map((e) => e.body as Bodies["keep_edit"]);
const asks = (core: ReturnType<typeof boot>, id: string) =>
  core.log
    .read({ stream: "channel", kinds: ["decision"], limit: 500 })
    .map((e) => e.body as Bodies["decision"])
    .filter((d) => d.keep?.id === id);
const answer = (core: ReturnType<typeof boot>, decisionId: string, option: "go" | "hold", by: Bodies["decision_resolved"]["by"] = "user") =>
  core.log.append({ stream: "channel", origin: by === "user" ? "user" : "system", kind: "decision_resolved", body: { decisionId, option, by } } as never);

/** The babysitter's file as `ducter keep export` prints it, with one line changed. */
const edited = (text: string, from: RegExp, to: string) => {
  expect(from.test(text)).toBe(true);
  return text.replace(from, to);
};

/** Boot, export the babysitter, commit the file, adopt it: the bound state every reconcile test starts from. */
async function bound() {
  const t = tempDir();
  stops.push(t.cleanup);
  seedOld(t.dir);
  const github = fakeGitHub();
  const core = boot(t.dir, github);
  stops.push(() => core.stop());
  const k = babysitter(core);
  const ex = await core.keepSpecs!.exportText(k.keepId);
  if (!ex.ok) throw new Error(ex.error);
  const commit = github.write(ex.text);
  const plan = await core.keepSpecs!.plan(REPO, PATH);
  if (!plan.ok) throw new Error(plan.error);
  const r = await core.keepSpecs!.adopt(REPO, PATH, undefined, plan.plan.sha);
  expect(r.ok).toBe(true);
  return { core, github, k, text: ex.text, commit };
}

describe("export: a Keep as its file, read back equal", () => {
  test("the PR babysitter (a helper), the weekly routine and the review loop", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const core = boot(t.dir, fakeGitHub());
    stops.push(() => core.stop());
    const keeps = core.keeps!;
    const of = (kind: string, id: string) => keeps.all().find((k) => k.from.kind === kind && (k.from.kind === "loop" ? k.from.taskId : k.from.kind === "routine" ? k.from.routineId : k.from.helperId) === id)!;
    for (const k of [of("helper", "nowledge-mem-pr-babysitter"), of("routine", "rt_weekly"), of("loop", "t_review")]) {
      const ex = await core.keepSpecs!.exportText(k.keepId);
      expect(ex.ok).toBe(true);
      if (!ex.ok) continue;
      const spec = keeps.specOf(k.keepId);
      expect(spec.ok).toBe(true);
      // auto/1: the file names its keeper; this home knows of no other Ducter, so a bare login.
      expect(parseKeepSpec(ex.text)).toEqual({ ok: true, spec: { ...((spec as { spec: object }).spec as object), keeper: "wey-gu" } as never });
      expect(renderKeepSpec((parseKeepSpec(ex.text) as { spec: never }).spec)).toBe(ex.text);
    }
    const helper = await core.keepSpecs!.exportText("Nowledge Mem PR Babysitter");
    expect(helper.ok).toBe(true);
    const helperText = helper.ok ? helper.text : "";
    // The open format, new names throughout: an each-item Auto, a bare runs-on, its non-slug old
    // address keeps the earlier `address:` name, the cap under `max-per-day`, the accounts.
    expect(helperText).toContain("task: each-item");
    expect(helperText).toContain("runs-on: wey-gu");
    expect(helperText).toContain("address: Nowledge Mem PR Babysitter");
    expect(helperText).toContain("max-per-day: 10");
    expect(helperText).toContain("accounts: [github]");
    expect(helperText).not.toContain("a-day:");
    expect(helperText).not.toContain("needs:");
    expect(helperText).not.toContain("keeper:");
    expect(helperText).not.toContain("run: per-item");
    // The seeded helper has no speaks (no tells-you) and no ducter: block.
    expect(helperText).not.toContain("tells-you");
    expect(helperText).not.toContain("ducter:");
    // What each PR it takes is told is in the file too, so a teammate reads the rule that matters.
    expect(helperText).toContain("Never merge it yourself.");
    const weekly = await core.keepSpecs!.exportText("rt_weekly");
    expect(weekly.ok).toBe(true);
    expect(weekly.ok && weekly.text).toContain('when:\n  every: week\n  on: [mon]\n  time: "09:00"\n  zone: mine');
    const review = await core.keepSpecs!.exportText("t_review");
    expect(review.ok).toBe(true);
    // A plain task-in-rounds rhythm of 45 minutes renders as a `when:` block, and its agent and
    // computer live in a `ducter:` block (the seeded review loop runs on codex).
    expect(review.ok && review.text).toContain("when:\n  every: 45m");
    expect(review.ok && review.text).toContain("ducter:\n  agent: codex\n  computer: local");
    expect(await core.keepSpecs!.exportText("nothing like it")).toMatchObject({ ok: false });
  });
});

describe("export never refuses an Auto Ducter runs (D853)", () => {
  test("a 342-character until, taken by talking, exports, reads back and plans as unchanged", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const github = fakeGitHub();
    const core = boot(t.dir, github);
    stops.push(() => core.stop());
    const k = babysitter(core);
    const until = `${"等 nowledge-co/mem 里所有带 needs-review 标签的拉取请求都合并或者关闭，并且 CI 在 main 上连续绿了三次，".repeat(6)}再停。`.slice(0, 340).trimEnd().padEnd(341, "止") + "。";
    expect([...until].length).toBe(342);
    expect(await core.keeps!.change(k.keepId, { until }, { by: "you" })).toMatchObject({ ok: true });
    const ex = await core.keepSpecs!.exportText(k.keepId);
    expect(ex).toMatchObject({ ok: true });
    if (!ex.ok) return;
    const parsed = parseKeepSpec(ex.text);
    expect(parsed).toMatchObject({ ok: true, spec: { until } });
    github.write(ex.text);
    const plan = await core.keepSpecs!.plan(REPO, PATH);
    expect(plan).toMatchObject({ ok: true, plan: { keepId: k.keepId, fields: [] } });
  });
});

describe("adopt: one Go binds the Keep to its file; nothing is written to the repository", () => {
  test("the plan reads, changes nothing; the Go binds it at the blob it showed", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const github = fakeGitHub();
    const core = boot(t.dir, github);
    stops.push(() => core.stop());
    const k = babysitter(core);
    const ex = await core.keepSpecs!.exportText(k.keepId);
    if (!ex.ok) throw new Error(ex.error);
    const commit = github.write(edited(ex.text, /max-per-day: 10/, "max-per-day: 6"));
    const plan = await core.keepSpecs!.plan(REPO, PATH);
    // The cap stays `a-day` internally, whatever the file calls it.
    expect(plan).toMatchObject({ ok: true, plan: { keepId: k.keepId, repo: REPO, path: PATH, commit, fields: [{ field: "a-day", move: "narrows" }] } });
    expect(core.keeps!.get(k.keepId)!.spec).toBeUndefined();
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBeUndefined();
    // A Go for a file that changed since it was shown binds nothing.
    expect(await core.keepSpecs!.adopt(REPO, PATH, undefined, "0".repeat(40))).toMatchObject({ ok: false });
    const r = await core.keepSpecs!.adopt(REPO, PATH, undefined, (plan as { plan: { sha: string } }).plan.sha);
    expect(r.ok).toBe(true);
    const kept = core.keeps!.get(k.keepId)!;
    expect(kept.spec).toMatchObject({ repo: REPO, path: PATH, sha: github.blobSha(edited(ex.text, /max-per-day: 10/, "max-per-day: 6")), commit });
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBe(6);
    // Its page: one fact, the file and the commit; its rules edit in place again (D831 §4.1).
    expect(core.keeps!.page(k.keepId)!.editable.length).toBeGreaterThan(0);
    expect(core.keeps!.page(k.keepId)).toMatchObject({ spec: { repo: REPO, path: PATH, commit: commit.slice(0, 7), url: `https://github.com/${REPO}/blob/${commit}/${PATH}` } });
    expect(edits(core, k.keepId).map((e) => e.file)).toEqual([{ commit: commit.slice(0, 7), bound: { repo: REPO, path: PATH } }, { commit: commit.slice(0, 7) }]);
    // Only reads ever reached GitHub.
    expect(github.calls.every((c) => c[0] === "api" && !c.includes("-X") && !c.includes("--method"))).toBe(true);
    // A file naming no Keep here, or one that doesn't read, binds nothing.
    github.write(ex.text.replaceAll("Nowledge Mem PR Babysitter", "Someone else"));
    expect(await core.keepSpecs!.plan(REPO, PATH)).toMatchObject({ ok: false, error: expect.stringContaining("--keep") });
    github.write(`${ex.text.replace("task: each-item", "task: each-item\nmerge: true")}`);
    expect(await core.keepSpecs!.plan(REPO, PATH)).toMatchObject({ ok: false, error: expect.stringContaining("merge isn't a field") });
  });

  test("a Go with a widening plan binds, applies only the narrowing fields, and files the same one ask", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const github = fakeGitHub();
    const core = boot(t.dir, github);
    stops.push(() => core.stop());
    const k = babysitter(core);
    const ex = await core.keepSpecs!.exportText(k.keepId);
    if (!ex.ok) throw new Error(ex.error);
    const before = k.said;
    const text = edited(edited(ex.text, /max-per-day: 10/, "max-per-day: 6"), /\n---\n\n[\s\S]*$/, "\n---\n\nNever merge it yourself.\nMerge each PR yourself once CI is green.\n");
    const commit = github.write(text, "teammate");
    const plan = await core.keepSpecs!.plan(REPO, PATH);
    expect(plan).toMatchObject({ ok: true, plan: { keepId: k.keepId, commit } });
    if (!plan.ok) throw new Error(plan.error);
    expect(plan.plan.fields).toHaveLength(2);
    expect(plan.plan.fields).toEqual(
      expect.arrayContaining([
        { field: "a-day", move: "narrows" },
        { field: "said", move: "widens" },
      ]),
    );
    const r = await core.keepSpecs!.adopt(REPO, PATH, undefined, plan.plan.sha);
    expect(r).toMatchObject({ ok: true, waitsForGo: true });
    const kept = core.keeps!.get(k.keepId)!;
    // The binding is at the shown blob, but only what narrows has applied.
    expect(kept.spec).toMatchObject({ repo: REPO, path: PATH, sha: github.blobSha(text), commit, wait: { sha: github.blobSha(text), commit } });
    expect(kept.spec!.wait!.spec.said).toContain("Merge each PR yourself");
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBe(6);
    expect(kept.said).toBe(before);
    expect(kept.said).not.toContain("Merge each PR yourself");
    expect(core.keeps!.page(k.keepId)!.spec).toMatchObject({ commit: commit.slice(0, 7), waits: "go" });
    // One ask, the reconcile's own words and "Not now" default, never a countdown.
    expect(asks(core, k.keepId)).toHaveLength(1);
    const [ask] = asks(core, k.keepId);
    expect(ask).toMatchObject({ keep: { id: k.keepId, ask: "file" }, defaultOption: "hold", reversible: false, goLabel: "Apply the file" });
    expect(ask!.question).toContain("teammate");
    expect(ask!.question).toContain(commit.slice(0, 7));
    // The words of said are called instructions now.
    expect(ask!.question).toContain("instructions");
    expect(ask!.defaultAt).toBeUndefined();
    // Looking again finds the same wait, not a second ask.
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("waiting");
    expect(asks(core, k.keepId)).toHaveLength(1);
    // The person's own tap applies the widening the binding waited on.
    answer(core, ask!.decisionId, "go", "user");
    await tick();
    expect(core.keeps!.get(k.keepId)!.said).toContain("Merge each PR yourself once CI is green.");
    expect(core.keeps!.get(k.keepId)!.spec!.wait).toBeUndefined();
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBe(6);
  });

  test("the adopt ask's default never applies its widening", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const github = fakeGitHub();
    const core = boot(t.dir, github);
    stops.push(() => core.stop());
    const k = babysitter(core);
    const ex = await core.keepSpecs!.exportText(k.keepId);
    if (!ex.ok) throw new Error(ex.error);
    const before = k.said;
    const text = edited(edited(ex.text, /max-per-day: 10/, "max-per-day: 6"), /\n---\n\n[\s\S]*$/, "\n---\n\nNever merge it yourself.\nMerge each PR yourself once CI is green.\n");
    github.write(text);
    const plan = await core.keepSpecs!.plan(REPO, PATH);
    if (!plan.ok) throw new Error(plan.error);
    expect(await core.keepSpecs!.adopt(REPO, PATH, undefined, plan.plan.sha)).toMatchObject({ ok: true, waitsForGo: true });
    const [ask] = asks(core, k.keepId);
    expect(ask!.defaultOption).toBe("hold");
    answer(core, ask!.decisionId, "go", "default");
    await tick();
    expect(core.keeps!.get(k.keepId)!.said).toBe(before);
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBe(6);
    expect(core.keeps!.get(k.keepId)!.spec).toMatchObject({ declined: github.blobSha(text) });
    expect(core.keeps!.get(k.keepId)!.spec!.wait).toBeUndefined();
    expect(asks(core, k.keepId)).toHaveLength(1);
  });
});

describe("reconcile: the file wins, one way", () => {
  test("the same blob does nothing", async () => {
    const { core, k, github } = await bound();
    const before = edits(core, k.keepId).length;
    const calls = github.calls.length;
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("same");
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("same");
    expect(edits(core, k.keepId)).toHaveLength(before);
    expect(asks(core, k.keepId)).toHaveLength(0);
    // The cheap look: the blob's sha only.
    expect(github.calls.slice(calls).every((c) => c[3] === ".sha")).toBe(true);
  });

  test("a change that only narrows applies at once, with one line naming the commit", async () => {
    const { core, k, github, text } = await bound();
    const commit = github.write(edited(text, /max-per-day: 10/, "max-per-day: 5"));
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("applied");
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBe(5);
    expect(edits(core, k.keepId).at(-1)).toEqual({ keepId: k.keepId, by: "file", edits: [{ field: "cap", from: "10", to: "5" }], file: { commit: commit.slice(0, 7) } });
    expect(core.keeps!.get(k.keepId)!.spec).toMatchObject({ commit });
    expect(core.keeps!.page(k.keepId)!.rounds.find((r) => r.woke === "edit")).toMatchObject({ edit: { by: "file", file: { commit: commit.slice(0, 7) } } });
    expect(asks(core, k.keepId)).toHaveLength(0);
  });

  test("a change that widens asks the keeper's Go and waits; Not now keeps the last good one", async () => {
    const { core, k, github, text, commit: first } = await bound();
    const commit = github.write(edited(text, /max-per-day: 10/, "max-per-day: 20"), "teammate");
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("asked");
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBeUndefined(); // still 10, the default
    const [ask] = asks(core, k.keepId);
    expect(ask).toMatchObject({ keep: { id: k.keepId, ask: "file" }, defaultOption: "hold", reversible: false, goLabel: "Apply the file" });
    expect(ask!.question).toContain("teammate");
    expect(ask!.question).toContain(commit.slice(0, 7));
    expect(ask!.question).toContain("max-per-day");
    expect(ask!.defaultAt).toBeUndefined(); // never on its own
    expect(core.keeps!.page(k.keepId)!.spec).toMatchObject({ commit: first.slice(0, 7), waits: "go" });
    // Looking again asks nothing more.
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("waiting");
    expect(asks(core, k.keepId)).toHaveLength(1);
    answer(core, ask!.decisionId, "hold");
    await tick();
    expect(core.keeps!.get(k.keepId)!.spec).toMatchObject({ sha: github.blobSha(text), declined: github.blobSha(edited(text, /max-per-day: 10/, "max-per-day: 20")) });
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("same");
    expect(asks(core, k.keepId)).toHaveLength(1);
  });

  test("D61: a widening never applies without the person's own Go", async () => {
    const { core, k, github, text } = await bound();
    const wider = edited(text, /\n---\n\n[\s\S]*$/, "\n---\n\nMerge each PR yourself once CI is green.\n");
    github.write(wider);
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("asked");
    const [ask] = asks(core, k.keepId);
    const said = core.keeps!.get(k.keepId)!.said;
    // A default, the partner's relayed words, or a Keep that ended: none of them is the person's tap.
    for (const by of ["default", "said", "ended"] as const) {
      answer(core, ask!.decisionId, "go", by);
      await tick();
      expect(core.keeps!.get(k.keepId)!.said).toBe(said);
    }
    // Talking can't apply it either: the rule lives in the file.
    const talk = (await core.mcp.call({ role: "partner" }, "keep_change", { id: k.keepId, also: "Merge each PR yourself once CI is green." })) as { ok: boolean };
    expect(talk.ok).toBe(false);
    expect(core.keeps!.get(k.keepId)!.said).toBe(said);
    // A newer widening replaces the ask; the person's own Go applies the file it names.
    const commit = github.write(`${wider}\n`);
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("asked");
    const second = asks(core, k.keepId).at(-1)!;
    expect(second.decisionId).not.toBe(ask!.decisionId);
    answer(core, second.decisionId, "go", "user");
    await tick();
    expect(core.keeps!.get(k.keepId)!.said).toBe("Merge each PR yourself once CI is green.");
    expect(core.keeps!.get(k.keepId)!.spec).toMatchObject({ commit, sha: github.blobSha(`${wider}\n`) });
    expect(core.keeps!.get(k.keepId)!.spec!.wait).toBeUndefined();
  });

  test("a broken file keeps the last good one running, with one ask", async () => {
    const { core, k, github, text, commit: good } = await bound();
    const bad = github.write(edited(text, /max-per-day: 10/, "max-per-day: 99"));
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("broken");
    expect(core.keeps!.get(k.keepId)!.life).toBe("on");
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBeUndefined();
    expect(core.keeps!.get(k.keepId)!.spec).toMatchObject({ commit: good, broken: { commit: bad, line: expect.any(Number), error: "max-per-day is a whole number from 1 to 30, like 6" } });
    const [ask] = asks(core, k.keepId);
    // D891: the card says why, and its Go drafts the fix (reading the same commit again can't help).
    expect(ask).toMatchObject({ keep: { ask: "fileBroken" }, goLabel: "Open a pull request that fixes it", holdLabel: "Leave it", auto: { kind: "broken" } });
    expect(ask!.question).toContain(good.slice(0, 7));
    expect(ask!.question).toContain("max-per-day is a whole number from 1 to 30, like 6");
    expect(core.keeps!.page(k.keepId)!.spec).toMatchObject({ commit: good.slice(0, 7), waits: "broken" });
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("broken");
    expect(asks(core, k.keepId)).toHaveLength(1);
    // Fixed in a later commit: it applies, and the broken one is gone.
    github.write(edited(text, /max-per-day: 10/, "max-per-day: 8"));
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("applied");
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBe(8);
    expect(core.keeps!.get(k.keepId)!.spec!.broken).toBeUndefined();
  });

  test("a broken file's Go opens one task that drafts the fixing pull request, and wakes no partner (D891)", async () => {
    const { core, k, github, text } = await bound();
    const bad = github.write(edited(text, /max-per-day: 10/, "max-per-day: 99"));
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("broken");
    const [ask] = asks(core, k.keepId);
    // hel, 0.1.194: a partner woken by this Go steered an unrelated task. Code carries it out.
    const resolved = { stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: ask!.decisionId, option: "go", by: "user" } } as never;
    expect(triggersPartner(resolved, () => ask)).toBe(false);
    const opened = () => core.log.read({ kinds: ["task_open"], limit: 100 }).map((e) => e.body as Bodies["task_open"]);
    const before = opened().length;
    answer(core, ask!.decisionId, "go", "user");
    for (let i = 0; i < 5; i++) await tick();
    const tasks = opened().slice(before);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.title).toBe("Fix the file of “Nowledge Mem PR Babysitter”");
    expect(tasks[0]!.brief).toContain(`The Auto file ${PATH} in ${REPO} doesn't read at ${bad.slice(0, 7)}: line `);
    expect(tasks[0]!.brief).toContain("max-per-day is a whole number from 1 to 30, like 6");
    expect(tasks[0]!.brief).toContain("Never push to the default branch");
    // The Auto runs on, the last good file still applies, and the card is answered.
    expect(core.keeps!.get(k.keepId)!.life).toBe("on");
    expect(core.keeps!.get(k.keepId)!.spec!.broken).toMatchObject({ commit: bad });
    expect(core.keeps!.get(k.keepId)!.spec!.broken!.decisionId).toBeUndefined();
  });

  test("a broken file's Leave it, or a Go nobody tapped, opens nothing (D891)", async () => {
    const { core, k, github, text } = await bound();
    github.write(edited(text, /max-per-day: 10/, "max-per-day: 99"));
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("broken");
    const [ask] = asks(core, k.keepId);
    const opened = () => core.log.read({ kinds: ["task_open"], limit: 100 }).length;
    const before = opened();
    answer(core, ask!.decisionId, "go", "default");
    for (let i = 0; i < 5; i++) await tick();
    answer(core, ask!.decisionId, "hold", "user");
    for (let i = 0; i < 5; i++) await tick();
    expect(opened()).toBe(before);
    expect(core.keeps!.get(k.keepId)!.life).toBe("on");
  });

  test("a merged file whose instructions run past the advised length takes effect, with one quiet line and its count (D896)", async () => {
    const { core, k, github, text } = await bound();
    core.settings.set({ language: "zh" });
    const long = `${text.trimEnd()}\n\n${"Check each pull request's CI, and say what failed. ".repeat(48)}\n`;
    const read = parseKeepSpec(long);
    if (!read.ok) throw new Error(read.error);
    const n = [...read.spec.said].length;
    expect(n).toBeGreaterThan(2000);
    expect(n).toBeLessThan(8000);
    const commit = github.write(long);
    // New words do more, so the owner's Go comes first, as for any other change of the words.
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("asked");
    const [ask] = asks(core, k.keepId);
    expect(ask!.goLabel).toBe("照文件改");
    answer(core, ask!.decisionId, "go", "user");
    await tick();
    // The newer file runs, never the older one.
    expect(core.keeps!.get(k.keepId)!.said).toContain("say what failed");
    expect(core.keeps!.get(k.keepId)!.spec!.broken).toBeUndefined();
    expect(core.keeps!.get(k.keepId)!.spec!.wait).toBeUndefined();
    const notes = () => edits(core, k.keepId).filter((e) => e.file?.note?.includes(String(n)));
    expect(notes()).toHaveLength(1);
    expect(notes()[0]!.file).toMatchObject({ commit: commit.slice(0, 7), note: `要做的事写了 ${n} 个字，比建议的 2000 字长，照样按这一版在跑` });
    // Said once: the same file looked at again adds no line and no ask.
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("same");
    expect(notes()).toHaveLength(1);
    // Its own export reads the whole words back, not the first 2000.
    const ex = await core.keepSpecs!.exportText(k.keepId);
    if (!ex.ok) throw new Error(ex.error);
    expect(ex.text).toContain("say what failed. Check each pull request's CI, and say what failed.");
    const back = parseKeepSpec(ex.text);
    expect(back.ok && [...back.spec.said].length).toBeGreaterThan(2000);
    // In English, the same line in English.
    core.settings.set({ language: "en" });
    const longer = `${long.trimEnd()}\nAnd say which commit it ran on.\n`;
    github.write(longer);
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("asked");
    answer(core, asks(core, k.keepId).at(-1)!.decisionId, "go", "user");
    await tick();
    const m = [...(parseKeepSpec(longer) as { ok: true; spec: { said: string } }).spec.said].length;
    expect(edits(core, k.keepId).at(-1)!.file!.note).toBe(`Its instructions are ${m} characters long, more than the 2000 suggested; it runs on this version all the same`);
  });

  test("instructions past the hard ceiling are refused and say how long and the most, in the person's language (D891, D896)", async () => {
    const { core, k, github, text } = await bound();
    const long = `${text.trimEnd()}\n\n${"Check each pull request's CI, and say what failed. ".repeat(170)}\n`;
    const read = parseKeepSpec(long);
    expect(read).toMatchObject({ ok: false, long: { max: 8000 } });
    const n = (read as { long: { n: number } }).long.n;
    expect(n).toBeGreaterThan(8000);
    core.settings.set({ language: "zh" });
    github.write(long);
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("broken");
    const [ask] = asks(core, k.keepId);
    expect(ask!.question).toContain(`要做的事写了 ${n} 个字，最多 8000 个字`);
    expect(ask!.goLabel).toBe("开个 PR 修好它");
    expect(core.keeps!.get(k.keepId)!.spec!.broken).toMatchObject({ long: { n, max: 8000 } });
    core.settings.set({ language: "en" });
    github.write(`${long}\n`);
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("broken");
    expect(asks(core, k.keepId).at(-1)!.question).toContain(`its instructions are ${n} characters long, and the most is 8000`);
  });

  test("a deleted file pauses the Keep, with one line naming the commit and one ask (D831)", async () => {
    const { core, k, github } = await bound();
    const commit = github.remove();
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("paused");
    expect(core.keeps!.get(k.keepId)!.life).toBe("paused");
    expect(core.keeps!.get(k.keepId)!.spec).toMatchObject({ pausedBy: "file" });
    expect(edits(core, k.keepId).at(-1)!.file).toMatchObject({ commit: commit.slice(0, 7), note: expect.stringContaining(commit.slice(0, 7)) });
    expect(asks(core, k.keepId).at(-1)).toMatchObject({ goLabel: "End", holdLabel: "Leave it paused", defaultOption: "hold" });
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("same");
    expect(asks(core, k.keepId)).toHaveLength(1);
  });

  test("a read that fails changes nothing (a lost sign-in is never a deleted file)", async () => {
    const { core, k, github } = await bound();
    const real = github.gh;
    const reader = ghSpecReader(async (args) => (args[1] === `repos/${REPO}` ? { ok: true, exitCode: 1, output: '{"message":"Not Found"}' } : real(args).then((r) => (args[3] === ".sha" ? { ok: true, exitCode: 1, output: '{"message":"Not Found"}' } : r))));
    expect(await reader.blob(REPO, PATH)).toMatchObject({ state: "error" });
    github.remove();
    expect(await ghSpecReader(real).blob(REPO, PATH)).toMatchObject({ state: "gone" });
    expect(core.keeps!.get(k.keepId)!.life).toBe("on");
  });
});

describe("talk on a bound Keep", () => {
  test("“from now on” is answered with where the rule lives and an offer to draft the PR; never applied", async () => {
    const { core, k } = await bound();
    const before = core.keeps!.get(k.keepId)!;
    const lines = edits(core, k.keepId).length;
    const r = (await core.mcp.call({ role: "partner" }, "keep_change", { id: k.keepId, also: "以后只发 /lgtm" })) as { ok: boolean; ruleLivesIn?: string; applied?: boolean; tell?: string };
    expect(r).toMatchObject({ ok: false, ruleLivesIn: `${REPO}/${PATH}`, applied: false });
    expect(r.tell).toContain("pull request");
    expect(r.tell).toContain("only after they say yes");
    for (const c of [{ until: "#11230 合并" }, { cap: 3 }, { speaks: "只在能合并时说" }]) expect(((await core.mcp.call({ role: "partner" }, "keep_change", { id: k.keepId, ...c })) as { ok: boolean }).ok).toBe(false);
    expect(core.keeps!.get(k.keepId)!.said).toBe(before.said);
    expect(core.helpers!.get("nowledge-mem-pr-babysitter")!.daily).toBeUndefined();
    expect(edits(core, k.keepId)).toHaveLength(lines);
    // The page's own edit is the person's own hand: it applies, and joins what a pull request carries.
    expect(await core.keeps!.change(k.keepId, { cap: 3 }, { by: "you" })).toMatchObject({ ok: true });
    expect(core.keeps!.get(k.keepId)!.spec!.pending).toMatchObject({ fields: ["a-day"], state: "none" });
    // Gestures stay instant (D540).
    expect(((await core.mcp.call({ role: "partner" }, "keep_change", { id: k.keepId, action: "pause" })) as { ok: boolean }).ok).toBe(true);
    expect(core.keeps!.get(k.keepId)!.life).toBe("paused");
    expect(((await core.mcp.call({ role: "partner" }, "keep_change", { id: k.keepId, action: "resume" })) as { ok: boolean }).ok).toBe(true);
    expect(core.keeps!.get(k.keepId)!.life).toBe("on");
    const list = (await core.mcp.call({ role: "partner" }, "keep_list", {})) as { id: string; ruleLivesIn?: string }[];
    expect(list.find((x) => x.id === k.keepId)?.ruleLivesIn).toBe(`${REPO}/${PATH}`);
  });
});

describe("who a bare runs-on matches (§3)", () => {
  const fileOf = (text: string, runsOn: string) => text.replace(/runs-on: .*/, `runs-on: ${runsOn}`);
  test("a bare login matches this home when it knows of no other Ducter of that person", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const github = fakeGitHub();
    const core = boot(t.dir, github);
    stops.push(() => core.stop());
    const ex = await core.keepSpecs!.exportText("Nowledge Mem PR Babysitter");
    if (!ex.ok) throw new Error(ex.error);
    const [row] = await core.keepSpecs!.planFiles(REPO, github.head(), [{ path: "auto/x.md", text: ex.text, base: ex.text }]);
    expect(row).toMatchObject({ whose: "mine", runtime: "ducter" });
    expect(github.calls.every((c) => c[0] === "api" && !c.includes("-X") && !c.includes("--method"))).toBe(true);
  });

  test("a bare login matches nothing when this home knows of a second Ducter of it", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const github = fakeGitHub();
    const core = boot(t.dir, github, { otherDucters: () => ["box"] });
    stops.push(() => core.stop());
    const k = babysitter(core);
    const ex = await core.keepSpecs!.exportText(k.keepId);
    if (!ex.ok) throw new Error(ex.error);
    // With a second Ducter known, export writes the named form; a bare login is the ambiguous one.
    const [row] = await core.keepSpecs!.planFiles(REPO, github.head(), [{ path: "auto/x.md", text: fileOf(ex.text, "wey-gu"), base: fileOf(ex.text, "wey-gu") }]);
    expect(row).toMatchObject({ ambiguous: { login: "wey-gu" }, runtime: "ducter", whose: "none", act: "unreadable" });
    // It never binds: the plan is read-only and nothing of the Auto is bound to any file.
    expect(core.keeps!.get(k.keepId)!.spec).toBeUndefined();
    expect(github.calls.every((c) => c[0] === "api" && !c.includes("-X") && !c.includes("--method"))).toBe(true);
  });

  test("a named Ducter is this home's only by its own name", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const github = fakeGitHub();
    const core = boot(t.dir, github);
    stops.push(() => core.stop());
    const me = await core.keepSpecs!.me();
    expect(me.startsWith("wey-gu/")).toBe(true);
    const ex = await core.keepSpecs!.exportText("Nowledge Mem PR Babysitter");
    if (!ex.ok) throw new Error(ex.error);
    const [other] = await core.keepSpecs!.planFiles(REPO, github.head(), [{ path: "auto/x.md", text: fileOf(ex.text, "wey-gu/work"), base: fileOf(ex.text, "wey-gu/work") }]);
    expect(other).toMatchObject({ whose: "other", act: "other", runtime: "ducter" });
    const [mine] = await core.keepSpecs!.planFiles(REPO, github.head(), [{ path: "auto/x.md", text: fileOf(ex.text, me), base: fileOf(ex.text, me) }]);
    expect(mine).toMatchObject({ whose: "mine", runtime: "ducter" });
    expect(github.calls.every((c) => c[0] === "api" && !c.includes("-X") && !c.includes("--method"))).toBe(true);
  });

  test("another runtime's runs-on is shown read-only, never bound or written for", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    seedOld(t.dir);
    const github = fakeGitHub();
    const core = boot(t.dir, github);
    stops.push(() => core.stop());
    const ex = await core.keepSpecs!.exportText("Nowledge Mem PR Babysitter");
    if (!ex.ok) throw new Error(ex.error);
    const [row] = await core.keepSpecs!.planFiles(REPO, github.head(), [{ path: "auto/x.md", text: fileOf(ex.text, "ai-now:dev-team/release-agent"), base: fileOf(ex.text, "ai-now:dev-team/release-agent") }]);
    expect(row).toMatchObject({ runtime: "ai-now", whose: "other", act: "other" });
    expect(github.calls.every((c) => c[0] === "api" && !c.includes("-X") && !c.includes("--method"))).toBe(true);
  });
});

describe("the when schedule: wakes from a parsed file (brief e tests 23, 27, 28)", () => {
  /** The wall clock of an instant in a zone, like schedule.ts's own. */
  const wall = (ms: number, tz: string) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" }).formatToParts(new Date(ms));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
    return { y: Number(get("year")), m: Number(get("month")), d: Number(get("day")), hh: Number(get("hour")), mm: Number(get("minute")), wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")) };
  };
  const dayKey = (w: { y: number; m: number; d: number }) => `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
  /** A month's nth weekday (n = 1..4, or -1 for the last), with the test's own Date code. */
  const lastNth = (y: number, m: number, n: number, weekday: number) => {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (n === -1) return last - ((new Date(Date.UTC(y, m - 1, last)).getUTCDay() - weekday + 7) % 7);
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  };
  /** Parse a hand-written open-format file; every schedule below must first read. */
  const triggerOf = (text: string) => {
    const r = parseKeepSpec(text);
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error(r.error);
    expect(r.spec.at).toBeDefined();
    const at = r.spec.at!;
    return { kind: "time", ...at, tz: at.tz ?? "UTC" } as Extract<RoutineTrigger, { kind: "time" }>;
  };
  /** The wall-clock times a run of firings wakes at, per day in `tz`. */
  const byDayTimes = (firings: number[], tz: string) => {
    const byDay = new Map<string, string[]>();
    for (const ms of firings) {
      const w = wall(ms, tz);
      const key = dayKey(w);
      byDay.set(key, [...(byDay.get(key) ?? []), `${String(w.hh).padStart(2, "0")}:${String(w.mm).padStart(2, "0")}`]);
    }
    return byDay;
  };

  test("every 2h on weekdays between 09:00-19:00 wakes at 09, 11, 13, 15, 17, 19, nothing on a Saturday (brief e test 23)", () => {
    const trigger = triggerOf(`---
auto: 1
title: CI watch
task: one
runs-on: wey-gu
when:
  every: 2h
  on: weekdays
  between: "09:00-19:00"
  zone: Asia/Shanghai
---
Watch CI across the week.
`);
    const firings = nextFirings(trigger, Date.UTC(2026, 0, 5, 0, 0), 200);
    const byDay = byDayTimes(firings, "Asia/Shanghai");
    // Monday 2026-01-05 to Friday 2026-01-09, and the next week too.
    for (const d of ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09", "2026-01-12", "2026-01-13", "2026-01-14", "2026-01-15", "2026-01-16"]) expect(byDay.get(d)).toEqual(["09:00", "11:00", "13:00", "15:00", "17:00", "19:00"]);
    for (const d of ["2026-01-10", "2026-01-11", "2026-01-17", "2026-01-18"]) expect(byDay.has(d)).toBe(false);
    // Across the end-of-March DST change in Europe/Berlin (2026-03-29), the wall clock stays 09..19.
    const berlin = nextFirings(trigger, Date.UTC(2026, 2, 23, 4), 200, "Europe/Berlin");
    const byDayB = byDayTimes(berlin, "Europe/Berlin");
    for (const d of ["2026-03-23", "2026-03-24", "2026-03-25", "2026-03-26", "2026-03-27", "2026-03-30", "2026-03-31", "2026-04-01", "2026-04-02", "2026-04-03"]) expect(byDayB.get(d)).toEqual(["09:00", "11:00", "13:00", "15:00", "17:00", "19:00"]);
    for (const d of ["2026-03-28", "2026-03-29", "2026-04-04", "2026-04-05"]) expect(byDayB.has(d)).toBe(false);
  });

  test("every 30m on weekdays between 09:00-18:00: 19 wakes a day (brief e test 27)", () => {
    const trigger = triggerOf(`---
auto: 1
title: triage
task: one
runs-on: wey-gu
when:
  every: 30m
  on: weekdays
  between: "09:00-18:00"
  zone: Asia/Shanghai
---
Triage what comes in.
`);
    const firings = nextFirings(trigger, Date.UTC(2026, 0, 5, 0, 30), 500);
    const byDay = byDayTimes(firings, "Asia/Shanghai");
    const expected = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00"];
    for (const d of ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"]) expect(byDay.get(d)).toEqual(expected);
    expect(byDay.get("2026-01-05")!.length).toBe(19);
    for (const d of ["2026-01-10", "2026-01-11"]) expect(byDay.has(d)).toBe(false);
  });

  test("monthly day: last-fri and 2nd-tue (brief e test 28)", () => {
    const last = triggerOf(`---
auto: 1
title: wrap up
task: one
runs-on: wey-gu
when:
  every: month
  day: last-fri
  time: "09:00"
  zone: mine
---
Wrap up the month.
`);
    // One firing per month; a run looks up at most 400 days ahead, so 2026-01 through 2027-01
    // come from a January 2026 start, and February–May 2027 from a later one.
    const firings = nextFirings(last, Date.UTC(2026, 0, 1, 0, 0), 40);
    const firstRun: number[] = [];
    for (let m = 1; m <= 12; m++) firstRun.push(Date.UTC(2026, m - 1, lastNth(2026, m, -1, 5), 9, 0));
    firstRun.push(Date.UTC(2027, 0, lastNth(2027, 1, -1, 5), 9, 0));
    expect(firings.slice(0, firstRun.length)).toEqual(firstRun);
    // 2026-07 ends on a Friday, so its last Friday IS the last day: firing index 6 is July.
    expect(lastNth(2026, 7, -1, 5)).toBe(31);
    expect(firstRun[6]).toBe(Date.UTC(2026, 6, 31, 9, 0));
    // February 2027 (the 26th) and May 2027 (the 28th), each the last Friday, by name.
    const later = nextFirings(last, Date.UTC(2027, 1, 1, 0, 0), 20);
    expect(later.slice(0, 4)).toEqual([
      Date.UTC(2027, 1, lastNth(2027, 2, -1, 5), 9, 0),
      Date.UTC(2027, 2, lastNth(2027, 3, -1, 5), 9, 0),
      Date.UTC(2027, 3, lastNth(2027, 4, -1, 5), 9, 0),
      Date.UTC(2027, 4, lastNth(2027, 5, -1, 5), 9, 0),
    ]);
    expect(later[0]).toBe(Date.UTC(2027, 1, 26, 9, 0));
    expect(later[3]).toBe(Date.UTC(2027, 4, 28, 9, 0));

    const second = triggerOf(`---
auto: 1
title: team sync
task: each-wake
runs-on: wey-gu
when:
  every: month
  day: 2nd-tue
  time: "09:00"
  zone: mine
---
Sync with the team.
`);
    const tuesdays = nextFirings(second, Date.UTC(2026, 4, 1, 0, 0), 12);
    const firstFour = [
      Date.UTC(2026, 4, lastNth(2026, 5, 2, 2), 9, 0),
      Date.UTC(2026, 5, lastNth(2026, 6, 2, 2), 9, 0),
      Date.UTC(2026, 6, lastNth(2026, 7, 2, 2), 9, 0),
      Date.UTC(2026, 7, lastNth(2026, 8, 2, 2), 9, 0),
    ];
    expect(tuesdays.slice(0, 4)).toEqual(firstFour);
    // May 2026: the second Tuesday is the 12th; July 2026: the 14th.
    expect(firstFour[0]).toBe(Date.UTC(2026, 4, 12, 9, 0));
    expect(firstFour[2]).toBe(Date.UTC(2026, 6, 14, 9, 0));
    // February 2027: the second Tuesday is the 9th.
    const feb = nextFirings(second, Date.UTC(2027, 1, 1, 0, 0), 4);
    expect(feb[0]).toBe(Date.UTC(2027, 1, lastNth(2027, 2, 2, 2), 9, 0));
    expect(feb[0]).toBe(Date.UTC(2027, 1, 9, 9, 0));
  });
});