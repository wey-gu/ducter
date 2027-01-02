// D1311 (#1054): one card for a whole batch of writes: books for a reading list in the person's own Notion,
// behind a service that says nothing of who sees them. The card is the real one (the screen, the words and the
// frozen list are core's); no model and no account. What came of it is put in the Log as core writes it.
//   DUCTER_PORT=7997 DEMO_LANG=zh DEMO_N=12 DEMO_STATE=open bun apps/web/demo-write-batch.ts
//   DEMO_STATE: open; writing (5 done so far); all; some (one refused); unclear (one refused, one unclear, two never begun);
//   DEMO_TAGS=1: each book has two tags, the first two authors. DEMO_TASK=1: a task's card. DEMO_PLACE=id: the place's name isn't known; long: it is too long for the question.
// then open http://127.0.0.1:7997/app
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies } from "@ducter/protocol";
import type { ItemCame } from "@ducter/protocol/src/write-list.ts";
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";
import { fakeNotion, READING } from "../../packages/core/test/fake-notion.ts";

const lang = process.env.DEMO_LANG === "en" ? "en" : "zh";
const zh = lang === "zh";
const n = Number(process.env.DEMO_N ?? 12);
const state = process.env.DEMO_STATE ?? "open";
const dataDir = process.env.DUCTER_DATA_DIR ?? mkdtempSync(join(tmpdir(), "ducter-demo-batch-"));
const core = startCore({ ooSource: noOo, dataDir, persona: { id: "default", name: zh ? "小鸭" : "Duckie", identity: "" }, hostname: "127.0.0.1", deviceProbes: { harnesses: async () => [{ harness: "claude-code", installed: true, loggedIn: true }] as never } });
core.setRunner(stubRunner(core) as never);
core.setPartner({ onTrigger() {} });
core.settings.set({ language: lang });
const notion = fakeNotion();
if (!(await core.connections.add({ url: notion.url, token: "oct_test", name: "Notion" })).ok) throw new Error("the demo's catalog didn't connect");
// A look that brings the place's name, as the partner's first step does.
if (process.env.DEMO_PLACE !== "id") await core.connections.read({ role: "partner" }, "Notion", "notion.search", { query: "x" });
if (process.env.DEMO_PLACE === "long") core.connections.nameOf = () => (zh ? "读书清单「2027 上半年」：朋友推荐的、读书会要读的、自己想读的，还有没决定要不要读的，都先放在这里，月底再一起整理" : "Reading list “first half of 2027”: from friends, for the book club, for myself, and the ones I can't decide on yet");

const BOOKS: [string, string, string][] = zh
  ? [["百年孤独", "加西亚·马尔克斯", "朋友推荐，先读前三章看看节奏。"], ["活着", "余华", "春节在家读。"], ["边城", "沈从文", "中学读过一半，这次读完。"], ["看不见的城市", "伊塔洛·卡尔维诺", "每天一座城市。"], ["三体", "刘慈欣", "重读第二部，重点看黑暗森林那几章，顺便把里面提到的几个假设记下来，周末和读书会的人聊。"], ["围城", "钱锺书", "在图书馆预约了。"], ["呐喊", "鲁迅", ""], ["小王子", "圣埃克苏佩里", "给孩子读。"], ["城南旧事", "林海音", "借的，月底前还。"], ["人类群星闪耀时：十四篇历史特写，附译后记与年表", "斯特凡·茨威格", "通勤路上听。"], ["平凡的世界", "路遥", "三卷一起买。"], ["我与地坛", "史铁生", ""], ["长安的荔枝", "马伯庸", "一个下午能读完。"], ["瓦尔登湖", "梭罗", ""], ["月亮与六便士", "毛姆", ""], ["解忧杂货店", "东野圭吾", ""], ["文城", "余华", ""], ["额尔古纳河右岸", "迟子建", ""], ["白鹿原", "陈忠实", ""], ["棋王", "阿城", ""]]
  : [["Piranesi", "Susanna Clarke", "Recommended by a friend. Try the first three chapters."], ["Stoner", "John Williams", "For the long weekend."], ["Middlemarch", "George Eliot", "Got halfway last time; finish it."], ["Invisible Cities", "Italo Calvino", "One city a day."], ["The Left Hand of Darkness", "Ursula K. Le Guin", "For the book club. Note the passages about the crossing, and bring two questions to the meeting on Saturday."], ["Gilead", "Marilynne Robinson", "On hold at the library."], ["Dune", "Frank Herbert", ""], ["Emma", "Jane Austen", "Read aloud."], ["Austerlitz", "W. G. Sebald", "Borrowed, due at the end of the month."], ["The Library Book: A Story of Books, Fire and the People Who Look After Them", "Susan Orlean", "Audiobook for the commute."], ["Beloved", "Toni Morrison", ""], ["The Remains of the Day", "Kazuo Ishiguro", ""], ["Never Let Me Go", "Kazuo Ishiguro", ""], ["Walden", "Henry David Thoreau", ""], ["The Dispossessed", "Ursula K. Le Guin", ""], ["Persuasion", "Jane Austen", ""], ["Solaris", "Stanisław Lem", ""], ["Kindred", "Octavia E. Butler", ""], ["The Waves", "Virginia Woolf", ""], ["Silas Marner", "George Eliot", ""]];
if (process.env.DEMO_TAGS) BOOKS.unshift(zh ? ["好兆头", "", "读书会下个月的书。"] : ["Good Omens", "", "Next month's book for the club."]);
const words = (x: string) => [{ text: { content: x } }];
const inputs = BOOKS.slice(0, n).map(([title, author, note], i) => ({ parent: { page_id: READING }, properties: { title: { title: words(title) }, [zh ? "作者" : "Author"]: { ...(process.env.DEMO_TAGS && !i ? { multi_select: (zh ? ["特里·普拉切特", "尼尔·盖曼"] : ["Terry Pratchett", "Neil Gaiman"]).map((name) => ({ name })) } : { rich_text: words(author) }) }, ...(process.env.DEMO_TAGS ? { [zh ? "标签" : "Tags"]: { multi_select: (zh ? ["科幻", "经典"] : ["sf", "classic"]).map((name) => ({ name })) } } : {}), [zh ? "状态" : "Status"]: { select: { name: zh ? "想读" : "To read" } } }, ...(note ? { markdown: note } : {}) }));

const log = core.log;
const u = log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: zh ? `把这 ${n} 本书加到我 Notion 的读书清单里` : `Add these ${n} books to my reading list in Notion` } });
const taskId = process.env.DEMO_TASK ? "t_books" : undefined;
const got = await core.writeGoes!.attemptList({ connection: "Notion", action: "notion.create_page", inputs, own: true, run: u.seq }, lang);
if (!("card" in got)) throw new Error(JSON.stringify(got));
const k = got.card;
const list = k.list;
const decisionId = "d_batch";
if (taskId) {
  log.append({ stream: `task:${taskId}`, origin: "partner", kind: "task_open", body: { taskId, title: zh ? "把书加进读书清单" : "Fill the reading list", project: "", place: { kind: "none" } as never, harness: "claude-code", brief: "" } });
  core.connections.grant(taskId, "Notion");
}
const staged = core.connections.stageList!("Notion", "notion.create_page", inputs, decisionId, { ...(k.who ? { who: k.who } : {}), list: { ...(list.where ? { where: list.where } : {}), titles: list.items.map((x) => x.title), lang }, ...(taskId ? { taskId } : {}) });
if (!staged.ok) throw new Error(staged.error);
const write = { ...staged.write, ask: k.ask, list };
if (taskId) {
  log.append({ stream: `task:${taskId}`, origin: "task", kind: "report", body: { taskId, state: "needs_input", summary: k.ask, questions: [{ id: "connection-ask", text: k.question, default: k.goLabel, blocking: true, reversible: false, write: { ...write, decisionId } }], evidence: [] } as Bodies["report"] });
  core.tasks.setState(taskId, "needs_you", "hot");
} else log.append({ stream: "channel", origin: "partner", kind: "decision", body: { decisionId, question: k.question, goLabel: k.goLabel, defaultOption: "hold", reversible: false, write } });

if (state === "all") core.decisions.decide(decisionId, "go");
else if (state !== "open") {
  // Put down as core writes it, without running anything.
  log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId, option: "go", by: "user" } });
  const s = (i: number): ItemCame => (state === "writing" ? { s: "done" } : i === (state === "some" ? 3 : n - 4) ? { s: "failed", why: zh ? "validation_error: 这一列不收这个值" : "validation_error: this column doesn't take that value" } : state === "unclear" && i === n - 3 ? { s: "lost" } : state === "unclear" && i > n - 3 ? { s: "left" } : { s: "done" });
  const came = Array.from({ length: state === "writing" ? 5 : n }, (_, i) => s(i));
  log.append({ stream: "channel", origin: "system", kind: "write_list", body: { decisionId, n, came, ...(state === "writing" ? {} : { ended: true as const }), ...(state === "unclear" ? { stopped: "errors" as const } : {}) } });
  const needs = log.read({ kinds: ["connection_call"], text: decisionId, limit: 5 }).at(-1)!;
  if (state !== "writing") log.append({ stream: needs.stream, origin: "partner", kind: "connection_call", body: { ...(needs.body as Bodies["connection_call"]), input: undefined, state: "done", list: { ...(needs.body as Bodies["connection_call"]).list!, came } } });
}
console.log(`[demo] up at http://127.0.0.1:${core.port}/app (data: ${core.dataDir})`);
