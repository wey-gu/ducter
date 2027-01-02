// D973: an outward effect is logged done only with what the outside system gave back
// (a link, an id, the commit the remote holds). Deny by default: every place in the source that
// logs an outward effect as done is listed here with its read-back; a new one fails this test until
// it is added, with the guard on its own line. hel 2026-12-10 (task e3hcw6by): a pushed branch's
// name was logged as the opened PR, twice, and the person's two Goes went for nothing.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { prLink, readBack } from "@ducter/protocol";

const ROOT = join(import.meta.dir, "..", "..", "..");

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "test" || name === "eval") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

/**
 * What marks an outward effect logged as done. effect "outside" (the runner's task_event); a
 * job_status with an act (merge, open_pr: Done for you lists it); a button's noteUserAction with
 * an act; a source_write (a comment, review or close on GitHub, a tick in Obsidian).
 */
const MARKS: { name: string; re: RegExp }[] = [
  { name: "effect outside", re: /effect: "outside"/ },
  { name: "job_status act", re: /kind: "job_status".*act: "(merge|open_pr)"/ },
  { name: "button act", re: /noteUserAction\(.*act: "(merge|open_pr)"/ },
  { name: "source_write", re: /kind: "source_write"/ },
];

/**
 * Each place, and the read-back that guards it: `guard` must appear within the few lines above
 * the mark (or on it). file: path from the repository's root.
 */
const KNOWN: { file: string; mark: string; guard: RegExp; why: string }[] = [
  { file: "packages/runner/src/runner.ts", mark: "effect outside", guard: /if \(r\.ok && back\)/, why: "outside(): the PR's link (prLink) or the commit the remote holds (readBack(sha))" },
  { file: "packages/core/src/core.ts", mark: "job_status act", guard: /const got = back\(r\)|const prRef = r\.ok \? prLink\(r\.ref\)|const ref = r\.ok \? readBack\(r\.ref\)/, why: "takeStep and open_pr: the PR's link from gh; put_in_folder: the merge commit git gave back" },
  { file: "packages/core/src/pr-merges.ts", mark: "job_status act", guard: /readBack\(r\.ref\)/, why: "the merge commit GitHub names on the PR once it reads as merged" },
  { file: "packages/core/src/ws.ts", mark: "button act", guard: /readBack\(m\.ref\)|prLink\(o\.ref\)/, why: "the merge commit git gave back; the PR's link from gh" },
  { file: "packages/core/src/task-sources/index.ts", mark: "source_write", guard: /adapterOf\(s\)\.write|state: "failed", lost: true/, why: "one that was cut is ended as failed at the start; state done only on the adapter's ok, which GitHub gives only with its answer's link or closed state (github.ts posted()), Obsidian only after reading the line back" },
];

test("every outward effect logged as done is listed with its read-back (deny by default)", () => {
  const found: { file: string; mark: string; line: number }[] = [];
  for (const pkg of ["core", "runner", "protocol", "partner", "cli"]) {
    const dir = join(ROOT, "packages", pkg, "src");
    try {
      statSync(dir);
    } catch {
      continue;
    }
    for (const f of sources(dir)) {
      const lines = readFileSync(f, "utf8").split("\n");
      lines.forEach((l, i) => {
        if (/^\s*(\/\/|\*)/.test(l)) return;
        for (const m of MARKS) if (m.re.test(l)) found.push({ file: relative(ROOT, f), mark: m.name, line: i });
      });
    }
  }
  const unlisted = found.filter((x) => !KNOWN.some((k) => k.file === x.file && k.mark === x.mark));
  expect(unlisted.map((x) => `${x.file}:${x.line + 1} (${x.mark}): add it to KNOWN with the read-back that guards it`)).toEqual([]);
  // Each listed place has its guard just above (or on) the line that logs it.
  const unguarded = found.filter((x) => {
    const k = KNOWN.find((k) => k.file === x.file && k.mark === x.mark)!;
    const lines = readFileSync(join(ROOT, x.file), "utf8").split("\n");
    return !lines.slice(Math.max(0, x.line - 12), x.line + 1).some((l) => k.guard.test(l));
  });
  expect(unguarded.map((x) => `${x.file}:${x.line + 1} (${x.mark}) logs done without its read-back`)).toEqual([]);
  // And nothing listed went away unnoticed.
  for (const k of KNOWN) expect(found.some((x) => x.file === k.file && x.mark === k.mark)).toBe(true);
});

test("what counts as read back: a link or a commit, never a branch name or gh's words", () => {
  expect(readBack("https://github.com/nowledge-co/mem/pull/13279")).toBe("https://github.com/nowledge-co/mem/pull/13279");
  expect(readBack("a1c9e07")).toBe("a1c9e07");
  expect(readBack("ducter/task-e3hcw6by")).toBeUndefined();
  expect(readBack("Creating pull request for ducter/fix")).toBeUndefined();
  expect(readBack("")).toBeUndefined();
  expect(prLink("https://github.com/nowledge-co/mem/pull/13279")).toBe("https://github.com/nowledge-co/mem/pull/13279");
  expect(prLink("https://github.com/nowledge-co/mem/issues/12")).toBeUndefined();
  expect(prLink("ducter/task-e3hcw6by")).toBeUndefined();
});

test("a GitHub comment, review or close is done only when GitHub's own answer says so", async () => {
  const { createGitHub } = await import("../src/task-sources/github.ts");
  let answer = "";
  const gh = createGitHub({ run: async () => ({ code: 0, out: answer, err: "" }), env: {} } as never);
  answer = "";
  expect(await gh.write("acme/web#12", "comment", "Fixed in #13.")).toMatchObject({ ok: false });
  answer = JSON.stringify({ html_url: "https://github.com/acme/web/issues/12#issuecomment-1" });
  expect(await gh.write("acme/web#12", "comment", "Fixed in #13.")).toEqual({ ok: true, link: "https://github.com/acme/web/issues/12#issuecomment-1" });
  answer = JSON.stringify({ state: "open" });
  expect(await gh.write("acme/web#12", "close")).toMatchObject({ ok: false });
  answer = JSON.stringify({ state: "closed", html_url: "https://github.com/acme/web/issues/12" });
  expect(await gh.write("acme/web#12", "close")).toEqual({ ok: true, link: "https://github.com/acme/web/issues/12" });
  answer = "{}";
  expect(await gh.write("acme/web#12", "review", JSON.stringify({ notes: [{ text: "a nit" }] }))).toMatchObject({ ok: false });
});
