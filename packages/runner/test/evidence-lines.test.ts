// D1219 (#969): agents cite code as path:line. The file is there, so the ref is too.
import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkEvidence } from "../src/evidence.ts";

const dir = mkdtempSync(join(tmpdir(), "ducter-evidence-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("a file ref with where in the file is checked as the file", async () => {
  writeFileSync(join(dir, "a.ts"), "x\n");
  writeFileSync(join(dir, "b:7"), "x\n");
  const at = async (...refs: string[]) => (await checkEvidence({ kind: "folder", path: dir } as never, dir, refs.map((ref) => ({ kind: "file" as const, label: "x", ref })))).map((e) => e.check);
  expect(await at("a.ts", "a.ts:21", "a.ts:21:5", "a.ts:21-40", "a.ts#L21", "a.ts#L21-L40", "a.ts#L21C3-L40C9", join(dir, "a.ts") + ":21", "b:7")).toEqual(Array(9).fill("verified"));
  expect(await at("gone.ts:21", "gone.ts#L2", "a.ts:foo", "a.ts:")).toEqual(Array(4).fill("missing"));
  // Outside the place it is still not ours to vouch for.
  expect(await at("../a.ts:21")).toEqual([undefined]);
});

test("an Auto's whole new text is kept as what it was when handed in, wherever the task wrote it (D1221)", async () => {
  const t = mkdtempSync(join(tmpdir(), "ev-auto-"));
  try {
    writeFileSync(join(t, "words.md"), "每周看一次订单。");
    const refs = [
      { kind: "file" as const, label: "x", ref: join(t, "words.md"), auto: "书店订单" },
      { kind: "file" as const, label: "x", ref: join(t, "words.md") },
      { kind: "file" as const, label: "x", ref: join(t, "gone.md"), auto: "书店订单" },
    ];
    const got = await checkEvidence({ kind: "none" } as never, "", refs);
    expect(got.map((e) => e.sha)).toEqual([createHash("sha256").update("每周看一次订单。").digest("hex"), undefined, undefined]);
  } finally {
    rmSync(t, { recursive: true, force: true });
  }
});
