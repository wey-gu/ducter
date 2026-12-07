// D899: a one-file Auto is read with the policy documents its header names, as a folder's binding's
// are (D864). A teammate's edit to such a document (flow's auto/mem-release.md names
// release/policy.md, which holds the release's two-human-OK rule) waits for the owner's Go and names
// the document; a reformat of the file itself asks nothing; a Mem Artifact or any other file in the
// repository is never read. GitHub is the fake behind a fake `gh`; the clock a FakeClock; GH_CONFIG_DIR
// is an empty directory, so the local gh login is never used.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bodies, KeepBody, TaskCard } from "@ducter/protocol";
import { parseKeepSpec, renderKeepSpec } from "@ducter/protocol";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";
import { createAutoGit } from "../src/auto-git.ts";
import { ghSpecReader } from "../src/keep-specs.ts";
import { fakeGitHubWorld } from "./fixtures/fake-github.ts";
import { tempDir } from "./helpers.ts";
import { seedOld } from "./fixtures/keeps-old.ts";

let ghDir: ReturnType<typeof tempDir> | undefined;
const ghBefore = process.env.GH_CONFIG_DIR;
beforeAll(() => {
  ghDir = tempDir();
  process.env.GH_CONFIG_DIR = ghDir.dir;
});
afterAll(() => {
  if (ghBefore === undefined) delete process.env.GH_CONFIG_DIR;
  else process.env.GH_CONFIG_DIR = ghBefore;
  ghDir?.cleanup();
});

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const REPO = "acme/autos";
const FILE = "auto/pr-babysitter.md";
const POLICY = "release/policy.md";
const START = Date.parse("2026-12-07T21:00:00Z");
const RULE = "# Release policy\n\nA release needs two humans' OK in the release thread before it is tagged.\n";

function boot(dir: string, github: ReturnType<typeof fakeGitHubWorld>, clock: FakeClock) {
  writeFileSync(join(dir, "device-name"), "hel");
  const gh = github.gh;
  const core = startCore({ dataDir: dir, port: 0, batchMs: 5, clock, keeps: { endAsk: async () => ({ none: true }), specRead: ghSpecReader(gh), specGit: createAutoGit({ gh, clock }), specEveryMs: 3_600_000 }, deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [{ harness: "claude-code", installed: true, loggedIn: true }], kind: async () => "laptop" } });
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
type C = ReturnType<typeof boot>;
const tick = async (n = 3) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 15));
};
const babysitter = (core: C) => core.keeps!.all().find((k) => k.from.kind === "helper" && k.life === "on") as KeepBody;
const decisions = (core: C) => core.log.read({ stream: "channel", kinds: ["decision"], limit: 500 }).map((e) => e.body as Bodies["decision"]);
const answer = (core: C, decisionId: string, option: "go" | "hold") => core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId, option, by: "user" } } as never);

/** hel runs the babysitter from its one file, which names a policy document in the repository and one in Mem. */
async function bound(policy: string[] = [POLICY, "mem:artifact/0b5e"]) {
  const t = tempDir();
  stops.push(t.cleanup);
  seedOld(t.dir);
  const clock = new FakeClock(START);
  const github = fakeGitHubWorld({ repo: REPO, now: () => clock.now() });
  const core = boot(t.dir, github, clock);
  stops.push(() => core.stop());
  const k = babysitter(core);
  const ex = await core.keepSpecs!.exportText(k.keepId);
  if (!ex.ok) throw new Error(ex.error);
  const p = parseKeepSpec(ex.text);
  if (!p.ok) throw new Error(p.error);
  const text = renderKeepSpec({ ...p.spec, policy });
  github.write(POLICY, RULE);
  github.write("README.md", "# autos\n");
  github.write(FILE, text);
  const plan = await core.keepSpecs!.plan(REPO, FILE);
  if (!plan.ok) throw new Error(plan.error);
  expect((await core.keepSpecs!.adopt(REPO, FILE, undefined, plan.plan.sha)).ok).toBe(true);
  // Naming a document at all does more: the owner's Go binds it, documents and all.
  const wait = core.keeps!.get(k.keepId)!.spec!.wait;
  if (wait) {
    answer(core, wait.decisionId, "go");
    await tick();
  }
  expect(core.keeps!.get(k.keepId)!.spec!.wait).toBeUndefined();
  expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("same");
  return { core, github, clock, k, text };
}

describe("a one-file Auto's policy documents (D899)", () => {
  test("a teammate's edit to the policy document the file names waits for the owner's Go, and the card names it", async () => {
    const { core, github, k } = await bound();
    github.write(POLICY, RULE.replace("two humans' OK", "one human's OK"), "kai");
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("asked");
    const wait = core.keeps!.get(k.keepId)!.spec!.wait!;
    const q = decisions(core).find((d) => d.decisionId === wait.decisionId)!;
    expect(q.question).toBe("A document “Nowledge Mem PR Babysitter” follows changed: release/policy.md. The new rules may let it do more. Follow them?");
    expect(q).toMatchObject({ goLabel: "Follow them", holdLabel: "Not now", defaultOption: "hold" });
    expect(q.question).not.toContain("mem:artifact");
    // Held by default: the next look finds it waiting, and asks no second time.
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("waiting");
    expect(decisions(core).filter((d) => d.question.includes(POLICY))).toHaveLength(1);
    answer(core, wait.decisionId, "go");
    await tick();
    expect(core.keeps!.get(k.keepId)!.spec!.wait).toBeUndefined();
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("same");
  });

  test("a reformat of the file itself asks nothing; another file in the repository is never read", async () => {
    const { core, github, k, text } = await bound();
    github.write(FILE, text.replace(/\n---\n/, "\n---\n\n") + "\n");
    expect(["same", "applied"]).toContain(await core.keepSpecs!.reconcile(k.keepId));
    expect(core.keeps!.get(k.keepId)!.spec!.wait).toBeUndefined();
    github.write("README.md", "# autos\n\nEverything here runs on hel.\n");
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("same");
    expect(core.keeps!.get(k.keepId)!.spec!.wait).toBeUndefined();
  });

  test("an Auto applied before its documents were read starts from what it reads now, then asks on the next change", async () => {
    const { core, github, k } = await bound();
    // As a binding made before D899 is: the file's own blob, no documents.
    const b = core.keeps!.get(k.keepId)!.spec!;
    const { files: _f, ...neo } = b.neo!;
    const blob = await ghSpecReader(github.gh).blob(REPO, FILE);
    if (blob.state !== "ok") throw new Error("no blob");
    core.keeps!.bind(k.keepId, { ...b, sha: blob.sha, neo });
    expect(["same", "applied"]).toContain(await core.keepSpecs!.reconcile(k.keepId));
    expect(core.keeps!.get(k.keepId)!.spec!.wait).toBeUndefined();
    expect(core.keeps!.get(k.keepId)!.spec!.neo!.files).toBeDefined();
    github.write(POLICY, `${RULE}\nA hotfix may skip the second OK.\n`, "kai");
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("asked");
  });

  test("a file that names only a Mem Artifact reads as before", async () => {
    const { core, github, k } = await bound(["mem:artifact/0b5e"]);
    github.write(POLICY, "anything\n");
    expect(await core.keepSpecs!.reconcile(k.keepId)).toBe("same");
    expect(core.keeps!.get(k.keepId)!.spec!.neo!.files).toBeUndefined();
  });
});
