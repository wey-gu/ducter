// D1318: whether a pull request was reviewed is asked again and again while it is open: with nothing new, nothing is read again.
import { afterEach, expect, test } from "bun:test";
import { watchReads } from "../src/log.ts";
import { independentReview } from "../src/pr-reviewed.ts";
import { boot, cleanups, plain, rep } from "./pr-finish-boot.ts";
import { HEAD, PR } from "./pr-finish-world.ts";
afterEach(() => { watchReads.fn = undefined; for (const c of cleanups.splice(0)) c(); });
const WHOLE = new Set(["commits_made", "job_status", "owned_news", "report", "checkpoint", "task_open"]);

test("what the whole Log said of it is gone through once, then only what is new; a forget starts it over", async () => {
  const b = boot({ setup: (s) => { for (let i = 0; i < 300; i++) rep(s, `x${i}`, `Something else, part ${i}.`); plain(s); } });
  const ask = async () => {
    let rows = 0;
    // Of every task at once: one task's own are few.
    watchReads.fn = (q, got) => void (!q!.stream && q!.kinds?.some((k) => WHOLE.has(k)) && (rows += got.length));
    const r = await independentReview({ log: b.log, handoffs: () => [], branchOf: (id) => (id === "t1" ? "fix/a" : undefined), repoOf: () => "acme/board" }, { pr: PR, head: HEAD, branch: "fix/a" });
    watchReads.fn = undefined;
    return { rows, r };
  };
  const first = await ask();
  expect(first.rows).toBeGreaterThan(300);
  expect(first.r?.by).toBe("rev");
  const again = await ask();
  expect(again).toEqual({ rows: 0, r: first.r });
  rep(b.say, "x1", `${PR} must wait for Friday.`);
  const more = await ask();
  expect(more.rows).toBe(1);
  expect(JSON.stringify(more.r)).toContain("must wait for Friday");
  b.log.forget!({});
  expect((await ask()).rows).toBeGreaterThan(300);
});
