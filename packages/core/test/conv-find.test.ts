// D838 (#437): find in the conversation: the words either side said, the task cards and reports
// shown in it, scoped to the person's own partners, newest first, paging back.
import { expect, test } from "bun:test";
import { openLog } from "../src/log.ts";
import { channelPage } from "../src/ws.ts";
import { convFindTerms, convSnippet, findConversation } from "../src/conv-find.ts";

function log() {
  return openLog({ path: ":memory:", persona: "default" });
}

test("the search finds either side's words, a task card's title and line, and a report's line", async () => {
  const l = log();
  l.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "记得把 greenhouse 的报价发给王磊" } });
  l.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: "绿房子的报价已经发了，他说明天回。" } });
  l.append({
    stream: "channel",
    origin: "system",
    kind: "subject_card",
    body: { card: { key: "task:t1", msgSeq: 1, title: "把 greenhouse 报价发出去", state: "done", line: "发给了王磊，等回复", at: "2026-12-04T10:00:00Z" } },
  });
  const living = l.append({ stream: "channel", origin: "system", kind: "living_msg", body: { items: [{ taskId: "t1", kind: "done" as const, title: "报价", text: "王磊收到了 greenhouse 的报价" }] } });
  // Never the inside of a task.
  l.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", role: "tool", tool: { name: "bash", output: "greenhouse secret" } } });
  const { hits } = await findConversation(l, { q: "greenhouse", partners: ["default"] });
  expect(hits.map((h) => h.seq)).toEqual([living.seq, 1]);
  expect(hits.map((h) => h.who)).toEqual(["partner", "partner"]);
  expect(hits[1]!.snippet).toContain("把 greenhouse 报价发出去");
  expect(hits[1]!.snippet).toContain("发给了王磊");
  expect(hits[1]!.marks.length).toBe(1);
  // A task stream is never searched, even when every one of its words matches.
  expect((await findConversation(l, { q: "secret", partners: ["default"] })).hits).toEqual([]);
});

test("a revised report is found where it is drawn, not in its superseded line", async () => {
  const l = log();
  const old = l.append({ stream: "channel", origin: "system", kind: "living_msg", body: { items: [{ taskId: "t1", kind: "progress" as const, title: "报价", text: "正在查 greenhouse 的旧价" }] } });
  const now = l.append({ stream: "channel", origin: "system", kind: "living_msg", body: { items: [{ taskId: "t1", kind: "done" as const, title: "报价", text: "greenhouse 的新报价已经发出" }] }, supersedes: old.seq });
  const { hits } = await findConversation(l, { q: "greenhouse", partners: ["default"] });
  expect(hits.map((h) => h.seq)).toEqual([now.seq]);
  expect(hits[0]!.snippet).toContain("新报价");
  expect(hits[0]!.snippet).not.toContain("旧价");
});

test("partner scoping: the shown partner, or all of the person's own, never a task stream", async () => {
  const l = log();
  l.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "家里的 greenhouse 浇水了吗" } });
  l.append({ stream: "channel:mira", origin: "user", kind: "user_msg", body: { text: "工作的 greenhouse 报价呢" } });
  const one = await findConversation(l, { q: "greenhouse", partners: ["default"] });
  expect(one.hits.map((h) => h.partner)).toEqual(["default"]);
  const all = await findConversation(l, { q: "greenhouse", partners: ["default", "mira"] });
  expect(all.hits.map((h) => [h.partner, h.seq])).toEqual([
    ["mira", 2],
    ["default", 1],
  ]);
  const other = await findConversation(l, { q: "greenhouse", partners: ["mira"] });
  expect(other.hits.map((h) => h.snippet)).toEqual(["工作的 greenhouse 报价呢"]);
});

test("newest first, 30 a page, and beforeSeq asks the page before it", async () => {
  const l = log();
  for (let i = 1; i <= 40; i++) l.append({ stream: "channel", origin: i % 2 ? "user" : "partner", kind: i % 2 ? "user_msg" : "ai_msg", body: { text: `greenhouse 第 ${i} 条` } });
  const first = await findConversation(l, { q: "greenhouse", partners: ["default"] });
  expect(first.hits).toHaveLength(30);
  expect(first.hits[0]!.seq).toBe(40);
  expect(first.hits.at(-1)!.seq).toBe(11);
  expect(first.more).toBe(true);
  const before = first.hits.at(-1)!.seq;
  const second = await findConversation(l, { q: "greenhouse", partners: ["default"], beforeSeq: before });
  expect(second.hits.map((h) => h.seq)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  expect(second.more).toBe(false);
});

test("open at seq: pages back from the newest stretch until the message is held", () => {
  const l = log();
  for (let i = 1; i <= 10; i++) l.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: `m${i}` } });
  const target = 3;
  let before = 11; // what a fresh 200-event window holds
  let held = l.read({ stream: "channel", beforeSeq: before, limit: 3 }).map((e) => e.seq);
  let pages = 0;
  while (!held.includes(target) && pages < 10) {
    const p = channelPage(l, "channel", before, 3);
    held = [...p.events.map((e) => e.seq), ...held];
    before = p.events[0]?.seq ?? before;
    pages++;
    if (!p.more) break;
  }
  expect(pages).toBe(3);
  expect(held).toContain(target);
  expect(held[0]).toBe(2);
});

test("the snippet keeps the words around the first match and marks every term in it", () => {
  const text = "前".repeat(100) + "greenhouse 报价在这里" + "后".repeat(100);
  const got = convSnippet(text, convFindTerms("greenhouse 报价"));
  expect(got.snippet.startsWith("…")).toBe(true);
  expect(got.snippet.endsWith("…")).toBe(false);
  expect(got.snippet).toContain("greenhouse 报价");
  const marked = got.marks.map(([a, b]) => [...got.snippet].slice(a, b).join(""));
  expect(marked).toEqual(["greenhouse", "报价"]);
});
