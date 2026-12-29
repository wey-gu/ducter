import { expect, test } from "bun:test";
import { join } from "node:path";

// This repo is public. The author's and their colleagues' addresses once stood in hundreds of its
// fixtures and saved eval runs. Made-up people use example.com or an `.example` domain.
test("no tracked file holds an address of the author or their team", () => {
  const root = join(import.meta.dir, "..");
  const real = ["[a-z0-9._+-]+@nowledge(-labs)?\\.(ai|co)\\b", "\\bweyl?[a-z._+-]*@gmail\\.com", "\\bweyl?[a-z-]*-(gmail-com|nowledge(-labs)?-(ai|co))\\b"]; // the last: an account's id made of one
  const r = Bun.spawnSync(["git", "grep", "-IlEi", real.join("|"), "--", ".", ":!scripts/no-real-emails.test.ts"], { cwd: root });
  // 1: nothing found. Anything else but a list is git failing, never a pass.
  expect([0, 1]).toContain(r.exitCode);
  expect(r.stdout.toString().split("\n").filter(Boolean)).toEqual([]);
});
