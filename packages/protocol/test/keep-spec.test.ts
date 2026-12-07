// D829 (research/266), D831 (design/auto-as-code.md, brief e): the Auto file. The open format
// (`auto: 1`) reads with a `ducter:` block and other runtimes' blocks skipped whole; the fields
// have self-explaining names and the earlier names read forever; `when` is one schedule model.
// Read strictly (an unknown field, a field this kind of Auto doesn't have, a value outside the
// ranges keeps.change checks, anything shaped like a secret: refused with its line), printed so it
// reads back equal, and a new file's change sorted into what applies at once and what waits for
// the keeper's Go. `patchSpecText` changes only the named fields' lines, byte for byte elsewhere.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KEEP_SPEC_FIELD_WORDS, autoFilesChanged, autoPolicyPaths, diffKeepSpec, sameInbox, homeSlug, keeperOf, ownerOf, parseKeepSpec, patchSpecText, renderKeepSpec, specPath, specRepo, type KeepSpec, type KeepSpecAt } from "../src/keep-spec.ts";

const flow = (name: string) => readFileSync(join(import.meta.dir, "..", "..", "..", "design", "flow-repo", "auto", name), "utf8");
const FLOW = ["bug-triage.md", "main-ci-watch.md", "pr-babysitter.md", "support-drafts.md", "weekly-papers.md"] as const;

const file = (front: string, body = "Each PR: fix CI, push, follow until it can merge.") => `---
${front}
---

${body}
`;
const refused = (text: string) => {
  const r = parseKeepSpec(text);
  expect(r.ok).toBe(false);
  return r as { ok: false; error: string; line?: number };
};

// A fresh each-wake spec; helper for the schedule tests.
const at = (a: Partial<KeepSpecAt> & { every: KeepSpecAt["every"] }): KeepSpec => ({ title: "W", run: "fresh", said: "w", at: { time: "09:00", zone: "personal", timeGiven: true, zoneGiven: true, ...a } });
const atText = (a: KeepSpecAt) => ({ title: "W", run: "fresh", said: "w", at: a });

describe("the header: auto: 1, and the older ones read forever", () => {
  test("auto: 1 with a ducter: block reads as the ducter: auto/1 file with top-level agent/where", () => {
    const open = parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nducter:\n  agent: codex\n  computer: hel"));
    expect(open).toEqual({ ok: true, spec: { title: "B", run: "perItem", said: "Each PR: fix CI, push, follow until it can merge.", keeper: "wey-gu", address: "b", agent: "codex", where: "hel" } });
    const old = parseKeepSpec(file("ducter: auto/1\ntitle: B\nrun: per-item\nkeeper: wey-gu/hel\naddress: B\nagent: codex\nwhere: hel"));
    const both = ((open as { spec: KeepSpec }).spec, (old as { spec: KeepSpec }).spec);
    expect(both.title).toBe("B");
  });

  test("agent at the top of an auto: 1 file is refused with its line; auto: 2 is refused", () => {
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nagent: codex"))).toMatchObject({ error: "agent goes under ducter:", line: 7 });
    expect(refused(file("auto: 2\ntitle: B"))).toMatchObject({ error: "auto: 1 is the version this Ducter reads", line: 2 });
    expect(refused("ducter: auto/1\n").error).toContain("starts with a --- line");
  });

  test("keep/1 is itself, its bare keeper a computer's name", () => {
    const keep1 = parseKeepSpec(file("ducter: keep/1\ntitle: B\nrun: per-item\nkeeper: hel\naddress: B"));
    expect(keep1).toEqual({ ok: true, spec: { version: "keep/1", title: "B", run: "perItem", said: "Each PR: fix CI, push, follow until it can merge.", keeper: "hel", address: "B" } });
  });
});

describe("other runtimes' blocks are skipped whole, never judged", () => {
  const withBlock = (block: string) => file(`auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\n${block}`);
  test("an ai-now: block (scalars and a flow list) is skipped and named in others", () => {
    const r = parseKeepSpec(withBlock("ai-now:\n  space: dev-team\n  agents: [rel, rel2]"));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.spec.others).toEqual(["ai-now"]);
  });
  test("a secret inside it is still refused, with its line", () => {
    const token = ["gh", "p_", "a1B2".repeat(9)].join("");
    expect(refused(withBlock(`ai-now:\n  key: ${token}`))).toMatchObject({ line: 8 });
  });
  test("an unknown top-level scalar is refused; a nested map inside the block is refused with its line", () => {
    expect(refused(withBlock("space: dev"))).toMatchObject({ error: "space isn't a field of an Auto", line: 7 });
    expect(refused(withBlock("ai-now:\n  deep:\n    x: 1"))).toMatchObject({ line: 8 });
    expect(refused(withBlock("ai-now:\n  - a\n  - b"))).toMatchObject({ line: 7 });
  });
});

describe("render → parse → render is byte-stable", () => {
  test("the five flow examples, and a task: one loop, in the open format", async () => {
    for (const name of FLOW) {
      const text = flow(name);
      const r = parseKeepSpec(text);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(renderKeepSpec(r.spec)).toBe(text);
      expect(parseKeepSpec(renderKeepSpec(r.spec))).toEqual(r);
    }
    const loop: KeepSpec = { title: "t", run: "same", said: "w", keeper: "wey-gu", every: 60 };
    const text = renderKeepSpec(loop);
    expect(text).toContain("when:\n  every: 1h");
    expect(parseKeepSpec(text)).toEqual({ ok: true, spec: loop });
    expect(renderKeepSpec((parseKeepSpec(text) as { spec: KeepSpec }).spec)).toBe(text);
  });

  test("the older headers stay byte-stable", () => {
    for (const version of ["auto/1", "keep/1"] as const) {
      const spec: KeepSpec = { version, title: "B", run: "perItem", said: "s", keeper: version === "keep/1" ? "hel" : "wey-gu/hel", address: "A", aDay: 10, needs: ["github"], agent: "codex", where: "local" };
      const text = renderKeepSpec(spec);
      const back = parseKeepSpec(text);
      expect(back).toEqual({ ok: true, spec });
      expect(renderKeepSpec((back as { spec: KeepSpec }).spec)).toBe(text);
    }
    const spec: KeepSpec = { title: "T", run: "perItem", said: "s", keeper: "wey-gu/hel", address: "A" };
    const text = renderKeepSpec(spec);
    expect(text).toContain(`auto: 1\ntitle: T`);
    expect(renderKeepSpec((parseKeepSpec(text) as { spec: KeepSpec }).spec)).toBe(text);
    expect(parseKeepSpec(renderKeepSpec({ ...spec, version: "keep/1" }))).toEqual({ ok: true, spec: { ...spec, version: "keep/1" } });
  });

  test("an old odd rhythm a new file can't say stays in its earlier top-level form", () => {
    for (const every of [5, 90, 2880]) {
      const spec: KeepSpec = { title: "t", run: "same", said: "w", keeper: "wey-gu", every };
      const text = renderKeepSpec(spec);
      expect(parseKeepSpec(text)).toEqual({ ok: true, spec });
      expect(renderKeepSpec((parseKeepSpec(text) as { spec: KeepSpec }).spec)).toBe(text);
    }
  });
});

describe("patchSpecText: only the named fields move, in the new names", () => {
  test("an a-day: 10 line patched to 6 becomes max-per-day: 6; every other byte stays", () => {
    const text = file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\na-day: 10 # ten a day\naccounts: [github]");
    const spec = (parseKeepSpec(text) as { spec: KeepSpec }).spec;
    const out = patchSpecText(text, { ...spec, aDay: 6 }, ["a-day"]);
    expect(out).toBe(text.replace("a-day: 10 # ten a day", "max-per-day: 6 # ten a day"));
    expect(parseKeepSpec(out)).toEqual({ ok: true, spec: { ...spec, aDay: 6 } });
    // In an old header the patch keeps the old name.
    const old = file("ducter: keep/1\ntitle: B\nrun: per-item\nkeeper: hel\naddress: B\na-day: 10");
    const os = (parseKeepSpec(old) as { spec: KeepSpec }).spec;
    expect(patchSpecText(old, { ...os, aDay: 6 }, ["a-day"])).toBe(old.replace("a-day: 10", "a-day: 6"));
  });

  test("agent changes inside the ducter: block; the block is created and dropped; an ai-now: block is byte for byte", () => {
    const text = file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nai-now:\n  space: dev\n  agents: [rel]");
    const spec = (parseKeepSpec(text) as { spec: KeepSpec }).spec;
    const added = patchSpecText(text, { ...spec, agent: "codex" }, ["agent"]);
    expect(added).toContain("ducter:\n  agent: codex");
    expect(added).toContain("ai-now:\n  space: dev\n  agents: [rel]");
    expect(parseKeepSpec(added)).toEqual({ ok: true, spec: { ...spec, agent: "codex" } });
    const changed = patchSpecText(added, { ...spec, agent: "claude-code" }, ["agent"]);
    expect(changed).toContain("ducter:\n  agent: claude-code");
    expect(changed).not.toContain("agent: codex");
    const dropped = patchSpecText(changed, spec, ["agent"]);
    expect(dropped).not.toContain("ducter:");
    expect(dropped).toContain("ai-now:\n  space: dev\n  agents: [rel]");
    expect(parseKeepSpec(dropped)).toEqual({ ok: true, spec });
    // An agent change the old way is a top-level line.
    const old = file("ducter: auto/1\ntitle: B\nrun: per-item\nkeeper: wey-gu/hel\naddress: B");
    const os = (parseKeepSpec(old) as { spec: KeepSpec }).spec;
    expect(patchSpecText(old, { ...os, agent: "codex" }, ["agent"])).toContain("agent: codex");
  });

  test("a changed at: in the open format is replaced whole by a when: block in the same place", () => {
    const text = file("auto: 1\ntitle: W\ntask: each-wake\nruns-on: wey-gu\nat:\n  every: day\n  time: \"09:00\"\n  zone: personal\nlimits: only CI");
    const spec = (parseKeepSpec(text) as { spec: KeepSpec }).spec;
    const want = { ...spec, at: { ...spec.at!, time: "10:00" } };
    const out = patchSpecText(text, want, ["at"]);
    expect(out).toContain("when:");
    expect(out).not.toContain("at:");
    expect(out).toContain('time: "10:00"');
    expect(out).toContain("limits: only CI");
    expect(parseKeepSpec(out)).toEqual({ ok: true, spec: want });
  });

  test("a plain top-level every patched in an old header keeps its old name", () => {
    const text = file("ducter: auto/1\ntitle: R\nrun: same\nkeeper: wey-gu/hel\nevery: 45m");
    const spec = (parseKeepSpec(text) as { spec: KeepSpec }).spec;
    const out = patchSpecText(text, { ...spec, every: 60 }, ["every"]);
    expect(out).toContain("every: 1h");
    expect(parseKeepSpec(out)).toEqual({ ok: true, spec: { ...spec, every: 60 } });
  });
});

describe("who keeps it: runs-on and keeperOf (brief e §3)", () => {
  test("runs-on is a login, a named Ducter, or another runtime; keep/1's bare name stays", () => {
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: day\n  time: \"09:00\""))).toEqual({ ok: true, spec: { title: "B", run: "fresh", said: "Each PR: fix CI, push, follow until it can merge.", keeper: "wey-gu", at: { every: "day", time: "09:00", zone: "personal", timeGiven: true } } });
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: ducter:wey-gu\nwhen:\n  every: day\n  time: \"09:00\""))).toMatchObject({ ok: true, spec: { keeper: "ducter:wey-gu" } });
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu/work\nwhen:\n  every: day\n  time: \"09:00\""))).toMatchObject({ ok: true, spec: { keeper: "wey-gu/work" } });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nwhen:\n  every: day\n  time: \"09:00\""))).toMatchObject({ error: expect.stringContaining("runs-on"), line: 1 });
    // An other-runtime value is judged only by its shape: never a machine Ducter owns.
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: ai-now:dev-team/release-agent\nwhen:\n  every: day\n  time: \"09:00\""))).toMatchObject({ ok: true, spec: { keeper: "ai-now:dev-team/release-agent" } });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: ai-now:\nwhen:\n  every: day\n  time: \"09:00\""))).toMatchObject({ error: expect.stringContaining("ai-now") });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu hel\nwhen:\n  every: day\n  time: \"09:00\""))).toMatchObject({ error: expect.stringContaining("runs-on") });
  });

  test("keeperOf reads a runtime, a login and a name; keep/1 is a bare home", () => {
    expect(keeperOf({ title: "t", run: "same", said: "w" })).toEqual({ runtime: "ducter" });
    expect(keeperOf({ title: "t", run: "same", said: "w", keeper: "wey-gu" })).toEqual({ runtime: "ducter", login: "wey-gu" });
    expect(keeperOf({ title: "t", run: "same", said: "w", keeper: "ducter:wey-gu" })).toEqual({ runtime: "ducter", login: "wey-gu" });
    expect(keeperOf({ title: "t", run: "same", said: "w", keeper: "wey-gu/work" })).toEqual({ runtime: "ducter", login: "wey-gu", home: "work" });
    expect(keeperOf({ version: "keep/1", title: "t", run: "same", said: "w", keeper: "hel" })).toEqual({ runtime: "ducter", home: "hel" });
    expect(keeperOf({ title: "t", run: "same", said: "w", keeper: "ai-now:dev-team/release-agent" })).toEqual({ runtime: "ai-now", rest: "dev-team/release-agent" });
    expect(homeSlug("Wey's MacBook Pro")).toBe("wey-s-macbook-pro");
    expect(homeSlug("  --Hel--  ")).toBe("hel");
  });

  test("both names of one field are refused at the second one's line", () => {
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nkeeper: wey-gu\nwhen:\n  every: day\n  time: \"09:00\""))).toMatchObject({ error: expect.stringContaining("same field"), line: 6 });
    expect(refused(file("auto: 1\ntitle: B\ntask: one\nrun: same\nruns-on: wey-gu\nwhen:\n  every: 2h"))).toMatchObject({ error: expect.stringContaining("same field"), line: 5 });
  });
});

describe("self-explaining names read forever (D831 (15)–(19))", () => {
  const old = (front: string, body = "w") => file(front, body);
  test("every earlier name reads to the same KeepSpec as its new name", () => {
    const cases: [string, string][] = [
      ["task: one\nruns-on: wey-gu\nevery: 45m", "run: same\nkeeper: hel\nevery: 45m"],
      ["task: each-item\nruns-on: wey-gu\ninbox: bab\nmax-per-day: 6", "run: per-item\nkeeper: hel\naddress: bab\na-day: 6"],
      ["task: each-item\nruns-on: wey-gu\ninbox: bab\ntells-you: when stuck", "run: per-item\nkeeper: hel\naddress: bab\nspeaks: when stuck"],
      ["task: each-item\nruns-on: wey-gu\ninbox: bab\naccounts: [github]", "run: per-item\nkeeper: hel\naddress: bab\nneeds: [github]"],
    ];
    for (const [nu, oldName] of cases) {
      const a = parseKeepSpec(old(`auto: 1\ntitle: Babysitter\n${nu}`));
      const b = parseKeepSpec(old(`ducter: keep/1\ntitle: Babysitter\n${oldName}`));
      expect(`a: ${a.ok ? JSON.stringify(a.ok && a.spec) : (a as { error: string }).error}`).toBeDefined();
      expect(a.ok).toBe(true);
      expect(b.ok).toBe(true);
      if (a.ok && b.ok) {
        const ma = { ...a.spec, version: undefined, keeper: "x" };
        const mb = { ...b.spec, version: undefined, keeper: "x" };
        expect(ma).toEqual(mb);
      }
    }
    // never: a single string reads as one item.
    const one = parseKeepSpec(old("auto: 1\ntitle: B\ntask: one\nruns-on: wey-gu\nwhen:\n  every: 2h\nnever: comment on issues"));
    expect(one).toEqual({ ok: true, spec: expect.objectContaining({ limits: "comment on issues" }) });
  });

  test("when: weekday 09:00 zone mine is day + weekdays + personal", () => {
    const r = parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: weekday\n  time: \"09:00\"\n  zone: mine"));
    expect(r).toEqual({ ok: true, spec: { title: "B", run: "fresh", said: "Each PR: fix CI, push, follow until it can merge.", keeper: "wey-gu", at: { every: "day", days: [1, 2, 3, 4, 5], time: "09:00", zone: "personal", timeGiven: true, zoneGiven: true } } });
    // The same, written against the older at:.
    const r2 = parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nat:\n  every: weekday\n  time: \"09:00\"\n  zone: personal"));
    expect(r2).toEqual(r);
    // on: [mon, thu] is days [1, 4]; numbers are refused in the new on.
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: day\n  on: [mon, thu]\n  time: \"09:00\""))).toMatchObject({ ok: true, spec: { at: { every: "day", days: [1, 4], time: "09:00", zone: "personal", timeGiven: true } } });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: day\n  on: [1, 4]\n  time: \"09:00\""))).toMatchObject({ error: "on names days: [mon, thu]", line: 8 });
    // A monthly day 31, and an nth weekday.
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: month\n  day: 31\n  time: \"09:00\""))).toMatchObject({ ok: true, spec: { at: { every: "month", dayOfMonth: 31, time: "09:00", zone: "personal", timeGiven: true } } });
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: month\n  day: last-fri\n  time: \"16:00\""))).toMatchObject({ ok: true, spec: { at: { every: "month", nth: { n: -1, weekday: 5 }, time: "16:00", zone: "personal", timeGiven: true } } });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: month\n  day: 31\n  time: \"09:00\"\n  zone: Mars/Base"))).toMatchObject({ error: expect.stringContaining("zone"), line: 10 });
  });

  test("rhythms map by task: each-wake hours and minutes; one takes plain minutes; when on each-item is refused", () => {
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: 3h"))).toMatchObject({ ok: true, spec: { at: { every: "hours", hours: 3, time: "00:00", zone: "personal" } } });
    const f = parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: 45m"));
    expect(f.ok).toBe(true);
    if (f.ok) expect(f.spec.at!.every).toBe("minutes");
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: one\nruns-on: wey-gu\nwhen:\n  every: 45m"))).toMatchObject({ ok: true, spec: { every: 45 } });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: 10m"))).toMatchObject({ error: expect.stringContaining("15m") });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: 3h\n  time: \"09:00\""))).toMatchObject({ error: expect.stringContaining("time"), line: 8 });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: day\n  time: \"09:00\"\n  between: \"09:00-17:00\""))).toMatchObject({ error: expect.stringContaining("between") });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: 2h\n  between: \"19:00-09:00\""))).toMatchObject({ error: expect.stringContaining("starts before") });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: day\n  time: \"09:00\"\n  day: 15"))).toMatchObject({ error: expect.stringContaining("day") });
    // when on each-item is refused.
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nwhen:\n  every: 2h"))).toMatchObject({ error: "an each-item Auto wakes when work is handed to it", line: 7 });
  });

  test("inbox is a slug and never the title; an old address keeps its rule", () => {
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: PR babysitter"))).toMatchObject({ error: expect.stringContaining("slug") });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: B"))).toMatchObject({ error: expect.stringContaining("not its title") });
    expect(parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\naddress: Nowledge Mem PR Babysitter"))).toMatchObject({ ok: true, spec: { address: "Nowledge Mem PR Babysitter" } });
  });

  test("max-per-day is each-item only, refused at its line elsewhere", () => {
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: day\n  time: \"09:00\"\nmax-per-day: 6"))).toMatchObject({ error: expect.stringContaining("each-item only"), line: 9 });
    // The written form names the new field, and the earlier name when the file used it.
    expect(refused(file("auto: 1\ntitle: B\ntask: each-wake\nruns-on: wey-gu\nwhen:\n  every: day\n  time: \"09:00\"\na-day: 6"))).toMatchObject({ error: expect.stringContaining("a-day here"), line: 9 });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nmax-per-day: 31"))).toMatchObject({ error: "max-per-day is a whole number from 1 to 30, like 6" });
  });
});

describe("the schedule: one orthogonal model (the fourth and fifth cold reads)", () => {
  test("a minutes rhythm on weekdays in a window", () => {
    const r = parseKeepSpec(file("auto: 1\ntitle: S\ntask: one\nruns-on: wey-gu\nwhen:\n  every: 30m\n  on: weekdays\n  between: \"09:00-18:00\""));
    expect(r).toMatchObject({ ok: true, spec: { at: { every: "minutes", minutes: 30, days: [1, 2, 3, 4, 5], window: { from: "09:00", to: "18:00" }, time: "00:00", zone: "personal" } } });
    expect(refused(file("auto: 1\ntitle: S\ntask: one\nruns-on: wey-gu\nwhen:\n  every: 10m"))).toMatchObject({ error: expect.stringContaining("15m") });
    // An old 5m rhythm still reads, in its earlier top-level form.
    expect(parseKeepSpec(file("ducter: auto/1\ntitle: R\nrun: same\nkeeper: wey-gu/hel\nevery: 5m"))).toMatchObject({ ok: true, spec: { every: 5 } });
  });

  test("the flow examples read; max-per-day on support-drafts' task: one would be refused at its line, the file as written reads", () => {
    for (const name of FLOW) expect(parseKeepSpec(flow(name)).ok).toBe(true);
    const drafts = flow("support-drafts.md");
    const r = parseKeepSpec(drafts);
    if (r.ok) {
      // The draft cap is words in never, not a max-per-day.
      expect(drafts).toContain("write more than 10 drafts in a day");
      expect(r.spec.run).toBe("same");
      expect(r.spec.at).toMatchObject({ every: "minutes", minutes: 30 });
    }
    const bad = drafts.replace("task: one", "task: one\nmax-per-day: 6");
    expect(refused(bad)).toMatchObject({ error: expect.stringContaining("each-item only"), line: 6 });
  });

  test("research/279's experiment: the spec: line is carried as text, never fetched, and rendered back in place", () => {
    const r = parseKeepSpec(flow("bug-triage.md"));
    expect(r.ok && r.spec.spec).toBe("neo-corp.co/auto/1");
    expect(refused(file("ducter: auto/1\ntitle: B\nrun: per-item\nkeeper: wey-gu\naddress: b\nspec: x")).error).toContain("spec isn't a field");
  });

  test("the Neo-Corp standard: an auto: 1 file may leave out task (inbox: each-item, else each-wake); older formats still need it", () => {
    const item = parseKeepSpec(file("auto: 1\ntitle: E\nowner: mia\ninbox: expenses"));
    expect(item.ok && item.spec.run).toBe("perItem");
    const wake = parseKeepSpec(file('auto: 1\ntitle: W\nowner: mia\nwhen:\n  every: day\n  time: "09:07"'));
    expect(wake.ok && wake.spec.run).toBe("fresh");
    expect(refused(file("ducter: auto/1\ntitle: B\nkeeper: wey-gu\naddress: b")).error).toContain("task is one of");
  });

  test("D891: an inbox written as its address is the same inbox, never something that does more", () => {
    const base: KeepSpec = { title: "Mem release", run: "perItem", said: "s", keeper: "wey-gu", address: "Mem release" };
    expect(sameInbox("Mem release", "mem-release")).toBe(true);
    expect(sameInbox("Nowledge Mem PR Babysitter", "nowledge-mem-pr-babysitter")).toBe(true);
    expect(sameInbox("报销核对", "报销核对")).toBe(true);
    expect(sameInbox("报销核对", "发票核对")).toBe(false);
    expect(sameInbox("mem-release", "mem-releases")).toBe(false);
    expect(diffKeepSpec(base, { ...base, address: "mem-release" }).fields).toEqual([]);
    expect(diffKeepSpec(base, { ...base, address: "ducter-release" }).fields).toEqual([{ field: "address", move: "widens" }]);
  });

  test("D891: instructions over the most say how long they are", () => {
    const said = "Check each pull request's CI, and say what failed. ".repeat(48).trim();
    const r = parseKeepSpec(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b", said));
    expect(r).toMatchObject({ ok: false, long: { n: [...said].length, max: 2000 } });
    expect((r as { error: string }).error).toContain(`(they are ${[...said].length})`);
  });

  test("wakes: every 2h on weekdays 09:00-19:00, and a moved window's class", () => {
    const a = at({ every: "hours", hours: 2, days: [1, 2, 3, 4, 5], window: { from: "09:00", to: "19:00" }, time: "00:00" });
    const narrowed = atText({ every: "hours", hours: 2, days: [1, 2, 3, 4, 5], window: { from: "09:00", to: "17:00" }, time: "00:00", zone: "personal" });
    expect(diffKeepSpec(a, narrowed).fields).toEqual([{ field: "at", move: "narrows" }]);
    const shifted = atText({ every: "hours", hours: 2, days: [1, 2, 3, 4, 5], window: { from: "10:00", to: "20:00" }, time: "00:00", zone: "personal" });
    expect(diffKeepSpec(a, shifted).fields).toEqual([{ field: "at", move: "widens" }]);
    const longer = atText({ every: "hours", hours: 3, days: [1, 2, 3, 4, 5], window: { from: "09:00", to: "19:00" }, time: "00:00", zone: "personal" });
    expect(diffKeepSpec(a, longer).fields).toEqual([{ field: "at", move: "narrows" }]);
  });

  test("classes: time and a day swap move; added days and a shorter rhythm do more", () => {
    const mon = at({ every: "day", days: [1], time: "09:00" });
    expect(diffKeepSpec(mon, at({ every: "day", days: [1], time: "08:30" })).fields).toEqual([{ field: "at", move: "moves" }]);
    expect(diffKeepSpec(mon, at({ every: "day", days: [2], time: "09:00" })).fields).toEqual([{ field: "at", move: "moves" }]);
    expect(diffKeepSpec(mon, at({ every: "day", days: [1, 4], time: "09:00" })).fields).toEqual([{ field: "at", move: "widens" }]);
    const two = at({ every: "hours", hours: 3, time: "00:00" });
    expect(diffKeepSpec(two, at({ every: "hours", hours: 1, time: "00:00" })).fields).toEqual([{ field: "at", move: "widens" }]);
    expect(diffKeepSpec(two, at({ every: "hours", hours: 6, time: "00:00" })).fields).toEqual([{ field: "at", move: "narrows" }]);
    const weekdays = atText({ every: "day", days: [1, 2, 3, 4, 5], time: "09:00", zone: "personal", timeGiven: true, zoneGiven: true });
    const everyDay = atText({ every: "day", time: "09:00", zone: "personal", timeGiven: true, zoneGiven: true });
    expect(diffKeepSpec(weekdays, everyDay).fields).toEqual([{ field: "at", move: "widens" }]);
    // A month's day change is a move; month → more often does more.
    const mon15 = atText({ every: "month", dayOfMonth: 15, time: "10:00", zone: "personal", timeGiven: true, zoneGiven: true });
    const monLast = atText({ every: "month", dayOfMonth: -1, time: "10:00", zone: "personal", timeGiven: true, zoneGiven: true });
    expect(diffKeepSpec(mon15, monLast).fields).toEqual([{ field: "at", move: "moves" }]);
    expect(diffKeepSpec(mon15, everyDay).fields).toEqual([{ field: "at", move: "widens" }]);
  });
});

describe("never is a list of words (the fourth cold read)", () => {
  test("a string reads as one item; adding an item or the field does less; editing or removing one does more", () => {
    const base: KeepSpec = { title: "t", run: "fresh", said: "w", at: { every: "day", time: "09:00", zone: "personal", timeGiven: true }, limits: "a\nb" };
    expect(diffKeepSpec(base, { ...base, limits: "a\nb\nc" }).fields).toEqual([{ field: "limits", move: "narrows" }]);
    const none = { ...base, limits: undefined };
    expect(diffKeepSpec(none, { ...base, limits: "a" }).fields).toEqual([{ field: "limits", move: "narrows" }]);
    expect(diffKeepSpec(base, { ...base, limits: "a\nx" }).fields).toEqual([{ field: "limits", move: "widens" }]);
    expect(diffKeepSpec(base, { ...base, limits: "a" }).fields).toEqual([{ field: "limits", move: "widens" }]);
    // Render writes the block form always; a single string reads back as one item.
    const one: KeepSpec = { title: "t", run: "fresh", said: "w", keeper: "wey-gu", at: { every: "day", time: "09:00", zone: "personal", timeGiven: true }, limits: "merge nothing" };
    const text = renderKeepSpec(one);
    expect(text).toContain("never:\n  - merge nothing");
    expect(parseKeepSpec(text)).toEqual({ ok: true, spec: one });
  });
});

describe("the ducter: block's change classes", () => {
  test("agent and computer changes are neither; watches added or changed does more; removed does less", () => {
    const base: KeepSpec = { title: "t", run: "fresh", said: "w", at: { every: "day", time: "09:00", zone: "personal", timeGiven: true } };
    expect(diffKeepSpec(base, { ...base, agent: "codex" }).fields).toEqual([{ field: "agent", move: "neither" }]);
    expect(diffKeepSpec({ ...base, agent: "codex" }, { ...base, agent: "claude-code" }).fields).toEqual([{ field: "agent", move: "neither" }]);
    expect(diffKeepSpec(base, { ...base, where: "hel" }).fields).toEqual([{ field: "where", move: "neither" }]);
    expect(diffKeepSpec(base, { ...base, watches: "a PR of mine gets a review" }).fields).toEqual([{ field: "watches", move: "widens" }]);
    expect(diffKeepSpec({ ...base, watches: "a PR of mine gets a review" }, { ...base, watches: "main turns red" }).fields).toEqual([{ field: "watches", move: "widens" }]);
    expect(diffKeepSpec({ ...base, watches: "a PR of mine gets a review" }, { ...base }).fields).toEqual([{ field: "watches", move: "narrows" }]);
  });

  test("a same Auto needs when or watches; neither names when at line 1", () => {
    expect(refused(file("auto: 1\ntitle: R\ntask: one\nruns-on: wey-gu"))).toMatchObject({ error: expect.stringContaining("when"), line: 1 });
    expect(parseKeepSpec(file("auto: 1\ntitle: R\ntask: one\nruns-on: wey-gu\nducter:\n  watches: a PR of mine gets a review"))).toMatchObject({ ok: true, spec: { watches: "a PR of mine gets a review" } });
  });
});

describe("what a new file changes, ranges and shape", () => {
  test("a value outside the ranges is refused with its line", () => {
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nmax-per-day: 31"))).toMatchObject({ error: "max-per-day is a whole number from 1 to 30, like 6", line: 7 });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nmax-per-day: 0")).line).toBe(7);
    expect(refused(file(`auto: 1\ntitle: ${"长".repeat(49)}\ntask: each-item\nruns-on: wey-gu\ninbox: b`))).toMatchObject({ error: "title is at most 48 characters", line: 3 });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nnever:\n  - " + "x".repeat(2001))).error).toContain("2000");
    expect(refused(file("auto: 1\ntitle: B\ntask: one\nruns-on: wey-gu\nwhen:\n  every: 2h", "x".repeat(2001))).error).toContain("2000");
  });

  test("a secret is never written in the file, in any runtime's block", () => {
    const token = ["gh", "p_", "a1B2".repeat(9)].join("");
    expect(refused(file(`auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nspeaks: use ${token}`))).toMatchObject({ line: 7 });
    expect(refused(file(`auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\nai-now:\n  token: ${"a1b2C3d4".repeat(3)}`)).error).toContain("secret");
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\naccounts: [github, \"a b\"]"))).toMatchObject({ error: expect.stringContaining("never its value") });
  });

  test("a repository and a path", () => {
    expect(specRepo("https://github.com/nowledge-co/mem.git")).toBe("nowledge-co/mem");
    expect(specRepo("not a repo")).toBeUndefined();
    expect(specPath("./auto/pr-babysitter.md")).toBe("auto/pr-babysitter.md");
    expect(specPath("../x.md")).toBeUndefined();
    expect(specPath("auto/x.yml")).toBeUndefined();
  });

  test("a file that names it twice, an unknown field, an unreadable shape", () => {
    expect(refused(file("auto: 1\ntitle: B\ntitle: Again\ntask: each-item\nruns-on: wey-gu\ninbox: b"))).toMatchObject({ error: "title is said twice", line: 4 });
    expect(refused(file("auto: 1\ntitle: B\ntask: each-item\nruns-on: wey-gu\ninbox: b\neffect: merge"))).toMatchObject({ error: "effect isn't a field of an Auto", line: 7 });
    expect(refused(file("auto: 1\ntitle: B\ntask: often\nruns-on: wey-gu"))).toMatchObject({ error: expect.stringContaining("task is one of") });
    expect(refused("auto: 1\n").line).toBe(1);
  });

  test("KEEP_SPEC_FIELD_WORDS covers every field id in both languages", () => {
    const fields = ["ducter", "title", "run", "keeper", "every", "at", "watches", "address", "a-day", "until", "speaks", "limits", "agent", "where", "needs", "said", "owner", "policy"];
    for (const f of fields) {
      expect(KEEP_SPEC_FIELD_WORDS.en[f as keyof typeof KEEP_SPEC_FIELD_WORDS.en]).toBeTruthy();
      expect(KEEP_SPEC_FIELD_WORDS.zh[f as keyof typeof KEEP_SPEC_FIELD_WORDS.zh]).toBeTruthy();
    }
    expect(KEEP_SPEC_FIELD_WORDS.en["a-day"]).toBe("max-per-day");
    expect(KEEP_SPEC_FIELD_WORDS.zh["speaks"]).toBe("tells-you（什么时候告诉你）");
  });
});
describe("D846: owner, policy, records, backup", () => {
  const neo = (extra: string, runsOn = "runs-on: mia\n") => `---\nauto: 1\nspec: neo-corp.co/auto/1\ntitle: Expenses\ntask: each-item\n${runsOn}inbox: expenses\n${extra}---\n\nOnly mia's yes makes this do more.\n\nCheck each claim.\n`;

  test("the four fields read, render back in place, and the example Autos carry them", () => {
    const r = parseKeepSpec(neo("owner: mia\npolicy: [policy/expense-policy.md, mem:artifact/floor-1]\nrecords: 财务/报销记录\nbackup: tao\n"));
    expect(r.ok && r.spec).toMatchObject({ spec: "neo-corp.co/auto/1", owner: "mia", policy: ["policy/expense-policy.md", "mem:artifact/floor-1"], records: "财务/报销记录", backup: "tao" });
    if (r.ok) expect(parseKeepSpec(renderKeepSpec(r.spec))).toMatchObject({ ok: true, spec: r.spec });
    for (const n of ["expense-approver.md", "staging-access.md", "release.md", "edit-desk.md", "shoot-desk.md", "writer-scripts.md", "expense-checker.md"]) {
      const f = parseKeepSpec(flow(n));
      expect({ n, ok: f.ok }).toEqual({ n, ok: true });
      if (f.ok) expect(f.spec.owner && f.spec.policy?.length).toBeTruthy();
    }
  });

  test("owner without runs-on reads; an older file's owner is runs-on's person", () => {
    const r = parseKeepSpec(neo("owner: mia\n", ""));
    expect(r.ok && r.spec.owner).toBe("mia");
    expect(ownerOf({ keeper: "wey-gu" })).toBe("wey-gu");
    expect(ownerOf({ keeper: "wey-gu/night" })).toBe("wey-gu");
    expect(ownerOf({ keeper: "ai-now:wey-gu/agent" })).toBe("wey-gu");
    expect(ownerOf({ owner: "mia", keeper: "wey-gu" })).toBe("mia");
    const old = parseKeepSpec(flow("bug-triage.md"));
    expect(old.ok && ownerOf(old.spec)).toBe("wey-gu");
    expect(refused(neo("", "")).error).toContain("runs-on");
  });

  test("a rule is never a policy entry; a backup is someone else; allows is not a field", () => {
    expect(refused(neo("owner: mia\npolicy: [approve up to 500]\n")).error).toContain("policy names documents");
    expect(refused(neo("owner: mia\nbackup: mia\n")).error).toContain("someone other than the owner");
    expect(refused(neo("owner: mia\nallows:\n  - approve expense claims up to ¥500, in [travel]\n")).error).toContain("allows isn't a field");
  });

  test("a change: the owner can't move by file; a document added does more, one dropped does less", () => {
    const at = (extra: string) => {
      const r = parseKeepSpec(neo(extra));
      if (!r.ok) throw new Error(r.error);
      return r.spec;
    };
    const base = at("owner: mia\npolicy: [policy/a.md]\n");
    expect(diffKeepSpec(base, at("owner: kai\npolicy: [policy/a.md]\n")).fields).toContainEqual({ field: "owner", move: "cant" });
    expect(diffKeepSpec(base, at("owner: mia\npolicy: [policy/a.md, policy/b.md]\n")).fields).toContainEqual({ field: "policy", move: "widens" });
    expect(diffKeepSpec(base, at("owner: mia\n")).fields).toContainEqual({ field: "policy", move: "narrows" });
  });
});

// D854: `when`'s `check`, a code-only condition before a round.
describe("when.check: a script the runtime runs before a wake", () => {
  const front = (extra: string) => `auto: 1\ntitle: My PRs\ntask: each-wake\nowner: wey-gu\nwhen:\n  every: 30m\n${extra}`;
  test("reads the path and an optional timeout, beside the clock", () => {
    const r = parseKeepSpec(file(front("  check: auto/checks/my-prs.sh\n  check-timeout: 30s")));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.spec.check).toEqual({ path: "auto/checks/my-prs.sh", timeout: 30 });
    expect(r.spec.at).toMatchObject({ every: "minutes", minutes: 30 });
    const d = parseKeepSpec(file(front("  check: ./.ducter/auto/checks/rows.sh\n  check-timeout: 2m")));
    expect(d.ok && d.spec.check).toEqual({ path: ".ducter/auto/checks/rows.sh", timeout: 120 });
  });
  test("prints back inside when: and reads back equal (a task in rounds too)", () => {
    for (const text of [file(front("  check: auto/checks/my-prs.sh\n  check-timeout: 45s")), file("auto: 1\ntitle: R\ntask: one\nowner: wey-gu\nwhen:\n  every: 2h\n  check: auto/checks/r.sh\n  check-timeout: 2m")]) {
      const r = parseKeepSpec(text);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const out = renderKeepSpec(r.spec);
      expect(out).toContain("\n  check: auto/checks/");
      expect(parseKeepSpec(out)).toEqual(r);
    }
  });
  test("refuses a path outside an auto/ folder, a way up, a shell line, or a timeout out of range", () => {
    for (const bad of ["  check: scripts/x.sh", "  check: /etc/auto/x.sh", "  check: auto/../x.sh", "  check: auto/x.sh --all", "  check: [auto/a.sh, auto/b.sh]", '  check: "auto/x.sh; rm -rf ."', "  check: notauto/x.sh"]) {
      const r = refused(file(front(bad)));
      expect(r.error).toContain("check");
    }
    expect(refused(file(front("  check: auto/x.sh\n  check-timeout: 10m"))).error).toContain("check-timeout");
    expect(refused(file(front("  check: auto/x.sh\n  check-timeout: 0s"))).error).toContain("check-timeout");
    expect(refused(file(front("  check-timeout: 30s"))).error).toContain("for a check");
  });
  test("any change to it waits for the keeper's Go: new code to run, or more rounds without it", () => {
    const base: KeepSpec = { title: "W", run: "fresh", said: "w", at: { every: "minutes", minutes: 30, time: "00:00", zone: "personal" } };
    const withCheck = { ...base, check: { path: "auto/checks/a.sh" } };
    expect(diffKeepSpec(base, withCheck).fields).toEqual([{ field: "check", move: "widens" }]);
    expect(diffKeepSpec(withCheck, base).fields).toEqual([{ field: "check", move: "widens" }]);
    expect(diffKeepSpec(withCheck, { ...base, check: { path: "auto/checks/b.sh" } }).fields).toEqual([{ field: "check", move: "widens" }]);
    expect(diffKeepSpec(withCheck, { ...withCheck }).fields).toEqual([]);
    expect(KEEP_SPEC_FIELD_WORDS.en.check).toBe("when: check");
  });
  test("a change to the clock keeps the check's lines in place", () => {
    const text = file(front("  check: auto/checks/my-prs.sh # the PRs that changed"));
    const r = parseKeepSpec(text);
    if (!r.ok) throw new Error(r.error);
    const want = { ...r.spec, at: { ...r.spec.at!, minutes: 45 } };
    const out = patchSpecText(text, want, ["at"]);
    expect(out).toContain("  every: 45m");
    expect(out).toContain("  check: auto/checks/my-prs.sh");
    expect((parseKeepSpec(out) as { spec: KeepSpec }).spec.check).toEqual({ path: "auto/checks/my-prs.sh" });
  });
});

describe("a one-file Auto's policy documents (D899)", () => {
  const base: KeepSpec = { title: "Mem release", run: "fresh", said: "Cut the release when the thread says so.", policy: ["release/policy.md", "mem:artifact/0b5e"] };
  test("only the repository's own files are read: never a Mem Artifact, a link or a path out", () => {
    expect(autoPolicyPaths({ policy: ["release/policy.md", "mem:artifact/0b5e", "mem:rules@2", "https://x.example/p.md", "../up.md", "release/policy.md"] })).toEqual(["release/policy.md"]);
    expect(autoPolicyPaths({})).toEqual([]);
  });
  test("a changed document does more; the same blob is no change; one applied before it was read starts there", () => {
    const now = { ...base, files: { "release/policy.md": "a1" } };
    expect(diffKeepSpec(now, { ...base, files: { "release/policy.md": "b2" } }).fields).toEqual([{ field: "files", move: "widens" }]);
    expect(diffKeepSpec(now, { ...base, files: { "release/policy.md": "a1" } }).fields).toEqual([]);
    expect(autoFilesChanged(base, { ...base, files: { "release/policy.md": "b2" } })).toEqual([]);
    expect(autoFilesChanged(now, { ...base, files: { "release/policy.md": "missing" } })).toEqual(["release/policy.md"]);
  });
});
