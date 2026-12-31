// What an eval writes is committed to a public repository: no results file names the home folder of whoever ran it.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { scrub } from "../eval/scrub.ts";

test("a results file keeps no real home folder and no scratch path", () => {
  expect(scrub("in /Users/ann/dev/lamp, by /Users/ann, at /private/tmp/x/y.log", "/Users/ann")).toBe("in <home>/dev/lamp, by <home>, at <scratch>");
  const root = join(import.meta.dir, "../..");
  // The names scenarios make up for people's computers; anybody else's home is somebody's own.
  const made = /\/Users\/(?!(?:wey|me|siwei|littlewey|x)\/)[A-Za-z0-9_.-]+\//;
  const files = ["*/eval/**/results/**/*.md", "*/eval/**/results/**/*.json", "*/eval/**/cases.json"].flatMap((g) => [...new Bun.Glob(g).scanSync({ cwd: root })]);
  expect(files.length).toBeGreaterThan(100);
  const bad = files.filter((f) => ((t) => made.test(t) || t.includes(`${homedir()}/dev`))(readFileSync(join(root, f), "utf8")));
  expect(bad).toEqual([]);
});
