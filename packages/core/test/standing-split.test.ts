// D1282: each saying is a permission of its own, with its own places and time. Before, one row per step held every
// place ever said for it under the newest words (on a real home, words that named one owner stood beside two others).
import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LogEvent, StandingView } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { openStanding } from "../src/standing.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => void)[] = [];
afterEach(() => {
  for (const s of stops) s();
  stops = [];
});
const at = (n: number) => new Date(Date.UTC(2026, 11, n)).toISOString();
const view = (id: string, action: string, text: string, day: number, orgs?: string[], more: Partial<StandingView> = {}) => ({ id, action, text, createdAt: at(day), ...(orgs ? { orgs } : {}), ...more }) as StandingView;
const said = (seq: number, text: string) => ({ seq, ts: at(1), stream: "channel", origin: "user", kind: "user_msg", body: { text } }) as unknown as LogEvent;
const logOf = (events: LogEvent[]) => ({ read: (o: { kinds?: string[] }) => events.filter((e) => !o.kinds || o.kinds.includes(e.kind)) }) as unknown as LogStore;
/** The file as an older home left it: what stands, and each saying's own record. */
function disk(items: StandingView[], heard: StandingView[], events: LogEvent[]) {
  const t = tempDir();
  stops.push(t.cleanup);
  writeFileSync(join(t.dir, "standing.json"), JSON.stringify({ items, heard: Object.fromEntries(heard.map((standing, i) => [`tool:${i}`, { kind: "kept", standing }])) }));
  return { dir: t.dir, open: () => openStanding({ dataDir: t.dir, log: logOf(events) }) };
}
const rows = (s: { list(): StandingView[] }) => s.list().map((x) => [x.text, x.orgs, x.createdAt, x.by]);

test("said again: a row of its own; one that reaches no further is replaced; taken back one by one or together", () => {
  const t = tempDir();
  stops.push(t.cleanup);
  const s = openStanding({ dataDir: t.dir });
  const keep = (k: string, quote: string, day: number, orgs?: string[]) => s.hear(k, { kind: "grant", action: "pr_comment", quote, ...(orgs ? { orgs } : {}) }, at(day));
  keep("1", "acme 的 PR 直接回", 1, ["acme"]);
  keep("2", "lin 的也直接回", 2, ["lin"]);
  expect(rows(s)).toEqual([["acme 的 PR 直接回", ["acme"], at(1), undefined], ["lin 的也直接回", ["lin"], at(2), undefined]]);
  expect(s.covers("pr_comment", { taskId: "t", owner: "acme" })?.text).toBe("acme 的 PR 直接回");
  s.tap("pr_comment", ["mei"], at(3), "以后这类直接做");
  expect(s.covers("pr_comment", { taskId: "t", owner: "mei" })?.by).toBe("tap");
  keep("3", "acme 的还是直接回", 4, ["acme"]);
  expect(rows(s).map((r) => r[0])).toEqual(["lin 的也直接回", "以后这类直接做", "acme 的还是直接回"]);
  s.revoke(s.covers("pr_comment", { taskId: "t", owner: "lin" })!.id);
  expect(s.covers("pr_comment", { taskId: "t", owner: "lin" })).toBeUndefined();
  expect(s.covers("pr_comment", { taskId: "t", owner: "acme" })).toBeDefined();
  s.hear("4", { kind: "revoke", action: "pr_comment", quote: "回之前先问我" }, at(5));
  expect(s.list()).toEqual([]);
});

test("what is on disk is split once into what each saying added, and is never wider than it was", () => {
  const first = view("st_1", "pr_comment", "acme 的 PR 直接回", 1, ["acme"]);
  const both = view("st_1", "pr_comment", "lin 的也直接回", 2, ["acme", "lin"]);
  const alone = view("st_2", "issue_comment", "issue 里直接回", 1);
  const d = disk([both, alone], [first, both, alone], [said(1, "acme 的 PR 直接回"), said(2, "lin 的也直接回吧")]);
  const s = d.open();
  expect(rows(s)).toEqual([["acme 的 PR 直接回", ["acme"], at(1), undefined], ["lin 的也直接回", ["lin"], at(2), undefined], ["issue 里直接回", undefined, at(1), undefined]]);
  expect(s.list()[2]).toEqual(alone);
  expect(existsSync(join(d.dir, "standing.json.before-split"))).toBe(true);
  const ids = s.list().map((x) => x.id);
  expect(d.open().list().map((x) => x.id)).toEqual(ids); // once
  expect(JSON.parse(readFileSync(join(d.dir, "standing.json"), "utf8")).split).toBe(true);
});

test("unsure is narrower: words no longer in the Log get no places; a tap's places are the tap's", () => {
  const a = view("st_1", "pr_comment", "acme 的直接回", 1, ["acme"]);
  const b = view("st_1", "pr_comment", "lin 的也直接回", 2, ["acme", "lin"]);
  const now = view("st_1", "pr_comment", "lin 的也直接回", 2, ["acme", "lin", "mei"]);
  const card = { seq: 5, ts: at(3), stream: "channel", origin: "system", kind: "decision", body: { decisionId: "d", always: { action: "pr_comment", where: ["mei"] } } } as unknown as LogEvent;
  const tap = { seq: 6, ts: at(3), stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: "d", option: "go", by: "user", always: true, standing: "st_1" } } as unknown as LogEvent;
  expect(rows(disk([now], [a, b], [said(1, "lin 的也直接回"), card, tap]).open())).toEqual([["lin 的也直接回", ["lin"], at(2), undefined], ["Always do this", ["mei"], at(3), "tap"]]);
  // The tap isn't on record: nobody can say how that place came, so it asks again.
  expect(rows(disk([now], [a, b], [said(1, "acme 的直接回"), said(2, "lin 的也直接回")]).open()).map((r) => r[1])).toEqual([["acme"], ["lin"]]);
});

test("a row of one saying, or one nobody has a record of, stays exactly as it is", () => {
  const one = view("st_1", "pr_review", "评审直接发", 1, ["acme"]);
  const old = view("st_2", "branch_push", "推送直接推", 1, ["acme", "lin"]);
  const task = view("st_3", "pr_comment", "这个你自己回", 1, undefined, { taskId: "t1", taskTitle: "修台灯" });
  const d = disk([one, old, task], [one, task], []);
  expect(d.open().list()).toEqual([one, old, task]);
  expect(existsSync(join(d.dir, "standing.json.before-split"))).toBe(false);
});
