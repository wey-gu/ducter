// D1318: whether a pull request was reviewed is asked again and again while it is open: with nothing new, nothing is read again.
import { afterEach, expect, test } from "bun:test";
import { watchReads } from "../src/log.ts";
import { grown } from "../src/log-pieces.ts";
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

test("two ask at once and the Log changes meanwhile: both get all of it, whenever it changes", async () => {
  const b = boot({ setup: (s) => { for (let i = 0; i < 900; i++) rep(s, `x${i}`, `Something else, part ${i}.`); plain(s); } });
  const turn = () => new Promise<void>((r) => setImmediate(r));
  const all = b.log.read({ kinds: ["report"], fromSeq: 0, limit: Number.MAX_SAFE_INTEGER }).length;
  for (let turns = 0; turns < 14; turns++) {
    const of = grown(b.log, { kinds: ["report"] }, () => [] as number[], (to, e) => void to.push(e.seq));
    // Counted as it is handed over: a half one goes on filling afterwards.
    const ask = () => of(turn).then((x) => [x.length, new Set(x).size]);
    const asked = [ask(), ask()];
    for (let i = 0; i < turns; i++) await turn();
    b.log.forget!({});
    asked.push(ask());
    for (const got of await Promise.all(asked)) expect([turns, ...got]).toEqual([turns, all, all]);
  }
});

test("a reviewer who made a commit there is never called independent, whoever else asks and whatever changes meanwhile", async () => {
  const hex = (i: number) => i.toString(16).padStart(40, "a");
  const b = boot({
    made: {},
    setup: (s) => {
      plain(s);
      s("commits_made", "t1", { taskId: "t1", commits: [HEAD] });
      for (let i = 0; i < 6000; i++) s("commits_made", `z${i % 50}`, { taskId: `z${i % 50}`, repo: "acme/other", commits: [hex(i)] });
      s("commits_made", "rev", { taskId: "rev", repo: "acme/board", commits: [hex(99_999)] });
    },
  });
  const ask = () => independentReview({ log: b.log, handoffs: () => [], branchOf: (id) => (id === "t1" ? "fix/a" : undefined), repoOf: () => "acme/board" }, { pr: PR, head: HEAD, branch: "fix/a" });
  const wrong: number[] = [];
  for (let turns = 0; turns < 20; turns++) {
    b.log.forget!({});
    const both = [ask(), ask()];
    for (let i = 0; i < turns; i++) await new Promise((r) => setImmediate(r));
    b.log.forget!({});
    for (const r of await Promise.all(both)) if (r?.by !== "rev" || !r.unproven) wrong.push(turns);
  }
  expect(wrong).toEqual([]);
}, 60_000);
