// D1271: a piece of work's path. Made-up work only.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, LogEvent } from "@ducter/protocol";
import { byTime, type PathChange } from "@ducter/protocol/src/paths.ts";
import { openLog } from "../src/log.ts";
import { createPaths, lastSentence, pathOf } from "../src/paths.ts";
import { createReleases } from "../src/releases.ts";
import { tempDir } from "./helpers.ts";

let seq = 0;
const T0 = Date.parse("2026-12-01T09:00:00Z");
const ev = <K extends keyof Bodies>(kind: K, body: unknown, at?: string): LogEvent => {
  seq++;
  return { seq, ts: at ?? new Date(T0 + seq * 60_000).toISOString(), persona: "default", stream: "x", origin: "system", kind, body } as unknown as LogEvent;
};
const pr = (taskId: string, ref: string, seen: object, facts?: object[]) => ev("owned_news", { taskId, pr: ref, news: [], seen: { since: "2026-12-01T09:00:00Z", state: "open", ...seen }, ...(facts ? { facts } : {}) });
const report = (taskId: string, state: string, media: string[] = []) => ev("report", { taskId, state, summary: "", questions: [], evidence: [], media: media.map((id) => ({ id, name: `${id}.png` })) });
const checks = (failed: string[], pending: string[] = []) => ({ total: 3, passed: 3 - failed.length - pending.length, failed, pending });
const kinds = (l: LogEvent[], tasks: Parameters<typeof pathOf>[1]) => pathOf(l, tasks).map((m) => m.kind);
const PR = "acme/shop#12";

const code = (): LogEvent[] => [
  ev("task_open", { taskId: "a", title: "Fix the cart" }),
  ev("commits_made", { taskId: "a", commits: [] }),
  ev("commits_made", { taskId: "a", commits: ["c1"] }),
  pr("a", PR, { head: "h1", standing: { at: "", head: "h1", checks: checks([], ["unit"]) } }),
  pr("a", PR, { head: "h1", standing: { at: "", head: "h1", checks: checks(["unit"]) } }, [{ kind: "ci_failed" }]),
  pr("a", PR, { head: "h1", standing: { at: "", head: "h1", checks: checks(["unit"]) } }, [{ kind: "review", by: "bot", notes: 2 }, { kind: "comment", by: "bot" }]),
  pr("a", PR, { head: "h2", standing: { at: "", head: "h2", checks: checks([], ["unit"]) } }),
  pr("a", PR, { head: "h2", standing: { at: "", head: "h2", checks: checks([]) } }, [{ kind: "ci", passed: 3, total: 3 }]),
  report("a", "done"),
  report("a", "done"),
  pr("a", PR, { state: "merged", head: "h2" }, [{ kind: "merged" }]),
  pr("a", PR, { state: "merged", head: "h2" }),
  pr("a", PR, { state: "merged", head: "h2", released: { tag: "v1.4.0", at: "2026-12-02T00:00:00Z" } }),
];

test("code: each step once, in order, on the line that says so", () => {
  const l = code();
  const path = pathOf(l, [{ taskId: "a" }]);
  expect(path.map((m) => m.kind)).toEqual(["begun", "pr_up", "checks_failed", "changes_asked", "changes_answered", "checks_passed", "done", "merged", "released"]);
  for (const m of path) expect(l.find((e) => e.seq === m.seq)!.ts).toBe(m.at);
  expect(path.find((m) => m.kind === "changes_asked")!.about).toEqual({ what: "pr", ref: PR, by: "bot" });
  expect(path.at(-1)!.about).toEqual({ what: "pr", ref: PR, tag: "v1.4.0" });
});

test("a path only grows: what a shorter Log says begins what a longer one says", () => {
  const l = code();
  const whole = pathOf(l, [{ taskId: "a" }]);
  for (let n = 0; n <= l.length; n++) {
    const part = pathOf(l.slice(0, n), [{ taskId: "a" }]);
    expect(part).toEqual(whole.slice(0, part.length));
  }
});

test("a trip and a refund: the same few kinds", () => {
  const trip = [
    ev("task_open", { taskId: "t", title: "Four days in Lisbon" }),
    report("t", "progress", ["hotels"]),
    ev("decision", { decisionId: "d1", taskId: "t", question: "Which hotel?" }),
    ev("decision_resolved", { decisionId: "d1", option: "reply", by: "user" }),
    ev("decision", { decisionId: "d2", taskId: "t", question: "Pay for the hotel?", checkout: { site: "stay.example", what: "3 nights", total: "300" } }),
    ev("decision_resolved", { decisionId: "d2", option: "go", by: "user" }),
    ev("connection_call", { callId: "c1", connectionId: "x", connection: "Calendar", action: "calendar.create_event", op: "write", state: "needs_go", taskId: "t" }),
    ev("connection_call", { callId: "c1", connectionId: "x", connection: "Calendar", action: "calendar.create_event", op: "write", state: "done", taskId: "t" }),
    report("t", "done"),
  ];
  const path = pathOf(trip, [{ taskId: "t" }]);
  expect(path.map((m) => [m.kind, m.about.did ?? m.about.name ?? ""])).toEqual([["shown", "hotels.png"], ["answered", "Which hotel?"], ["outside", "paid"], ["outside", "changed"], ["done", ""]]);

  const refund = [
    ev("task_open", { taskId: "r", title: "Get the kettle's money back" }),
    ev("connection_call", { callId: "m1", connectionId: "x", connection: "Mail", action: "gmail.search_threads", op: "read", state: "done", taskId: "r" }),
    ev("connection_call", { callId: "m2", connectionId: "x", connection: "Mail", action: "gmail.send_message", op: "write", state: "done", taskId: "r" }),
    ev("phone_call", { callId: "p1", taskId: "r", state: "talking" }),
    ev("phone_call", { callId: "p1", taskId: "r", state: "done" }),
    ev("phone_call", { callId: "p1", taskId: "r", state: "done" }),
    ev("decision", { decisionId: "d3", taskId: "r", question: "Take a voucher?" }),
    ev("decision_resolved", { decisionId: "d3", option: "hold", by: "default" }), // time settled it, not they
    report("r", "done"), // that the money came is only in its words
  ];
  expect(pathOf(refund, [{ taskId: "r" }]).map((m) => m.about.did ?? m.kind)).toEqual(["sent", "called", "done"]);
});

test("a matter: one path; a review of work in it is no step, a review asked for by itself is the work", () => {
  const l = [...code(), pr("b", PR, { state: "open", head: "h2" }), report("b", "done", ["shot"]), ev("decision", { decisionId: "q", taskId: "b", question: "Which phone?" }), ev("decision_resolved", { decisionId: "q", option: "go", by: "user" })];
  const alone = kinds(l, [{ taskId: "a" }]);
  expect(kinds(l, [{ taskId: "a" }, { taskId: "b", checks: true }])).toEqual([...alone, "answered"]);
  expect(kinds(l, [{ taskId: "b" }])).toEqual(["pr_up", "shown", "done", "answered"]);
});

test("a round's end is no end; a list's things have the time they were made, a taken-over PR was not opened here", () => {
  const l = [
    ev("task_open", { taskId: "a" }, "2026-12-05T00:00:00.000Z"),
    pr("a", "acme/shop#9", { standing: { at: "", opened: "2026-12-01T00:00:00Z" } }),
    pr("a", "acme/shop#10", { standing: { at: "", opened: "2026-12-05T01:00:00Z" } }, []),
    ev("pieces", { taskId: "a", by: "read", changes: [{ id: "1", name: "Totals" }, { id: "2", name: "Tax", state: "open" }] }),
    ev("pieces", { taskId: "a", by: "read", changes: [{ id: "1", state: "made", heard: "2026-12-05T00:30:00.000Z" }] }, "2026-12-06T00:00:00.000Z"),
    ev("pieces", { taskId: "a", by: "read", changes: [{ id: "1", state: "closed" }] }),
    report("a", "done"),
  ].map((e, i) => (i === 2 ? { ...e, ts: "2026-12-05T01:10:00.000Z" } : e)) as LogEvent[];
  const path = byTime(pathOf(l, [{ taskId: "a", round: true }]));
  expect(path.map((m) => [m.kind, m.at.slice(0, 16), m.about.name ?? m.about.ref])).toEqual([["item_made", "2026-12-05T00:30", "Totals"], ["pr_up", "2026-12-05T01:00", "acme/shop#10"]]);
});

test("the last sentence, plain", () => {
  expect(lastSentence("I read the code. Now I'm running the **cart** tests.")).toBe("Now I'm running the cart tests.");
  expect(lastSentence("看完了。\n\n- 正在跑 `cart` 的测试\n\n```sh\nbun test\n```")).toBe("正在跑 cart 的测试");
  expect(lastSentence("Opened v1.2.3 of [the page](https://x.example/a.b).")).toBe("Opened v1.2.3 of the page.");
  expect(lastSentence("```\nonly code")).toBe("");
});

let cleanup = () => {};
afterEach(() => cleanup());

test("a window is sent a path once, then only what is new, and the last words of a task at work", () => {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "ducter.db"), persona: "default" });
  cleanup = () => (log.close(), t.cleanup());
  const put = (kind: string, body: object, stream = "task:a") => log.append({ stream, origin: "system", kind, body } as never);
  let checksOf: Record<string, string> = {};
  let atWork = true;
  let run: (() => void) | undefined;
  let reads = 0;
  const read = log.read.bind(log);
  const counted = { ...log, append: log.append.bind(log), subscribe: log.subscribe.bind(log), read: ((q) => (reads++, read(q))) as typeof log.read };
  const paths = createPaths({ log: counted as never, checkOf: (id) => checksOf[id], round: () => false, working: (id) => id === "a" && atWork, setTimer: (fn) => (run = fn) });
  put("commits_made", { taskId: "a", commits: ["c"] });
  put("decision", { decisionId: "d", taskId: "a", question: "Blue or green?" }, "channel");
  put("task_event", { taskId: "a", role: "assistant", text: "Reading the page. Trying it in blue." });
  put("task_event", { taskId: "a", role: "tool", tool: { name: "Bash" } });
  expect(reads).toBe(0); // nobody looks, nothing is read
  const got: PathChange[][] = [];
  const look = paths.look((c) => got.push(c));
  look.set([{ id: "w", tasks: ["a", "b"] }]);
  expect(got.length).toBe(1);
  expect(got[0]![0]).toMatchObject({ id: "w", whole: true, now: { text: "Trying it in blue." } });
  expect(got[0]![0]!.add!.map((m) => m.kind)).toEqual(["begun"]);

  const before = reads;
  put("decision_resolved", { decisionId: "d", option: "reply", by: "user" }, "channel");
  put("report", { taskId: "b", state: "done", summary: "", questions: [], evidence: [] }, "task:b");
  put("task_event", { taskId: "a", role: "assistant", text: "Blue it is." });
  run!();
  expect(got.length).toBe(2);
  expect(got[1]![0]!.whole).toBeUndefined();
  expect(got[1]![0]!.add!.map((m) => [m.kind, m.about.name])).toEqual([["answered", "Blue or green?"], ["done", undefined]]);
  expect(got[1]![0]!.now!.text).toBe("Blue it is.");
  expect(reads).toBe(before); // kept up by what comes

  // The same ask again sends nothing; at rest, nothing is said to be under way.
  look.set([{ id: "w", tasks: ["b", "a"] }]);
  expect(got.length).toBe(2);
  atWork = false;
  put("task_state", { taskId: "a", attention: "done" });
  run!();
  expect(got[2]).toEqual([{ id: "w", now: null }]);
  // It turns out that b only looked at a's work: whole again, without it.
  checksOf = { b: "a" };
  put("task_named", { taskId: "b" });
  run!();
  expect(got[3]![0]!.whole).toBe(true);
  expect(got[3]![0]!.add!.map((m) => m.kind)).toEqual(["begun", "answered"]);
  look.set([]);
  put("report", { taskId: "a", state: "done", summary: "", questions: [], evidence: [] });
  expect(got.length).toBe(4);
  paths.stop();
});

test("a merged pull request is released by the first release that holds its commit; each release is tried once", async () => {
  const calls: string[] = [];
  let releases = [{ tag: "v2", at: "2026-12-03T00:00:00Z", url: "https://github.com/acme/shop/releases/tag/v2" }, { tag: "v1", at: "2026-12-01T00:00:00Z" }];
  const holds = new Set(["v3"]);
  const r = createReleases({
    now: () => Date.parse("2026-12-04T00:00:00Z"),
    call: async (_t, argv) => {
      const path = argv[2]!;
      calls.push(path.replace(/\?.*/, ""));
      if (path.includes("/releases")) return releases;
      if (path.includes("/pulls/")) return { sha: "abc", at: "2026-12-02T00:00:00Z" };
      return { status: holds.has(/\.\.\.(.+?)\?/.exec(path)![1]!) ? "ahead" : "diverged" };
    },
  });
  const seen = { since: "2026-11-30T00:00:00Z", state: "merged" as const, standing: { at: "2026-12-02T00:01:00Z" } };
  const merged = [{ taskId: "a", pr: PR, seen }, { taskId: "b", pr: PR, seen }, { taskId: "c", pr: "acme/old#1", seen: { ...seen, standing: { at: "2026-10-01T00:00:00Z" } } }];
  expect(await r.look(merged)).toEqual([]);
  expect(calls).toEqual(["repos/acme/shop/releases", "repos/acme/shop/pulls/12", "repos/acme/shop/compare/abc...v2"]); // v1 came before it
  await r.look(merged);
  expect(calls.length).toBe(4); // only the releases again
  releases = [{ tag: "v3", at: "2026-12-03T12:00:00Z" }, ...releases] as typeof releases;
  expect((await r.look(merged)).map((x) => [x.taskId, x.released])).toEqual([["a", { tag: "v3", at: "2026-12-03T12:00:00Z" }], ["b", { tag: "v3", at: "2026-12-03T12:00:00Z" }]]);
});
