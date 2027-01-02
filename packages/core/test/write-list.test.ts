// D1311 (#1054): an entry on a batch's card is drawn from what will be written: nothing in it is left out.
import { expect, test } from "bun:test";
import { listItem, namedPlace, quotable, whyNotList } from "../src/write-list.ts";
import { addsSeveral } from "../src/write-reach.ts";
import { listAsk, listTold, tallyOf } from "@ducter/protocol/src/write-list.ts";

const PLACE = "7b2e4c1a-9d3f-4e5b-8a6c-1f2d3e4b5a60";

test("a Notion page with its own columns: the title, each column by its name, the words; never the place again", () => {
  const x = listItem({
    parent: { type: "data_source_id", data_source_id: PLACE },
    properties: { Name: { title: [{ type: "text", text: { content: "The Left Hand of Darkness" } }] }, Author: { rich_text: [{ text: { content: "Ursula K. Le Guin" } }] }, Status: { select: { name: "To read" } }, Tags: { multi_select: [{ name: "sf" }, { name: "classic" }] }, Owned: { checkbox: false }, Pages: { number: 304 } },
    children: [{ object: "block", type: "paragraph", paragraph: { rich_text: [{ text: { content: "Lent by a friend.", link: { url: "https://example.com/a" } } }] } }],
  });
  expect(x.title).toBe("The Left Hand of Darkness");
  expect(x.goes.facts).toContainEqual({ label: "Author", value: "Ursula K. Le Guin" });
  expect(x.goes.facts).toContainEqual({ label: "Status", value: "To read" });
  expect(x.goes.facts).toContainEqual({ label: "Tags", value: "sf, classic" });
  expect(x.goes.facts).toContainEqual({ label: "Owned", value: "No" });
  expect(x.goes.facts).toContainEqual({ label: "Pages", value: "304" });
  expect(x.goes.text).toBe("Lent by a friend.");
  expect(JSON.stringify(x.goes)).toContain("https://example.com/a");
  expect(JSON.stringify(x.goes)).not.toContain(PLACE);
});

test("flat ones: a title beside other fields; no title: its first words, all of them inside", () => {
  expect(listItem({ list_id: PLACE, title: "Buy milk", due: "2027-01-05", notes: "two litres" })).toMatchObject({ title: "Buy milk" });
  const t = JSON.stringify(listItem({ list_id: PLACE, title: "Buy milk", due: "2027-01-05", notes: "two litres" }).goes);
  expect(t).toContain("2027-01-05");
  expect(t).toContain("two litres");
  const long = `${"word ".repeat(40)}end`;
  const y = listItem({ pageId: PLACE, text: long });
  expect(y.title.endsWith("…")).toBe(true);
  expect(y.goes.text).toBe(long);
});

test("a place has a name only when it says one, and the words say so", () => {
  expect(namedPlace(PLACE)).toBeUndefined();
  expect(namedPlace("Books/To read")).toBe("Books/To read");
  expect(listAsk("zh", { n: 3, connection: "OOMOL", place: PLACE })).toMatchObject({ ask: "往 OOMOL 里的同一个地方加这 3 条？", goLabel: "加这 3 条", facts: [{ label: "地方", value: PLACE }] });
});

test("only every one of them written reads as all", () => {
  for (const s of ["failed", "lost", "unsure", "left"] as const) {
    const said = listTold({ n: 3, titles: ["A", "B", "C"], came: [{ s: "done" }, { s: "done" }, { s }] });
    expect(said).toStartWith("NOT all done: 2 of 3 written");
    expect(said).toContain('"C"');
  }
  expect(listTold({ n: 2, titles: ["A", "B"] })).toStartWith("NOT all done: 0 of 2");
  expect(tallyOf([{ s: "done" }], 3)).toMatchObject({ went: 1, left: 2, not: 2 });
});

test("nothing in an entry is left out because it looks like the place or isn't a word", () => {
  const all = (x: object) => JSON.stringify(listItem({ folder: "Work", title: "A", ...x }));
  expect(all({})).not.toContain("Work");
  expect(all({ template: "Work" })).toContain('"Template","value":"Work"');
  expect(all({ data: { rich_text: [{ text: { content: 512 } }, " pages"] } })).toContain("512 pages");
});

const facts = { connectionId: "c", connection: "Notes", action: "notes.create_page", reach: "unsaid", adds: true, destructive: false, floor: false } as never;
const two = (x: object, y: object = { title: "B" }) => whyNotList(facts, [{ folder: "Work", ...x }, { folder: "Work", ...y }]);

test("a title nobody can see is no title; one sent twice is refused", () => {
  expect(two({ title: "A" })).toBeUndefined();
  for (const title of ["\u200b\u202e", "\u3164", "\u2800"]) expect(two({ title })).toContain("nothing in it to show");
  expect(listItem({ folder: "Work", title: "\u200b", text: "Buy milk" }).title).toBe("Buy milk");
  expect(two({ title: "B" })).toContain("same as number 1");
});

test("one entry that adds several by itself is no entry of a list, as far as its input shows", () => {
  for (const x of [{ titles: ["A", "C"] }, { title: ["A", "C"] }, { title: "A", children: [{ title: "C" }] }, { title: "A", items: [{ text: "x" }, { text: "y" }] }]) expect(addsSeveral(x)).toBe(true);
  for (const x of [{ title: "A", tags: ["sf", "classic"] }, { title: "A", children: [{ type: "paragraph", paragraph: { rich_text: [{ text: { content: "x" } }] } }, { type: "divider", divider: {} }] }, { properties: { Shelves: ["a", "b"] } }]) expect(addsSeveral(x)).toBe(false);
});

test("a name is quoted on one short line", () => {
  expect(quotable("读「完」\n的书")).toBe("读'完' 的书");
  expect([...quotable("书".repeat(200))].length).toBeLessThanOrEqual(60);
  expect(quotable("for the book club ".repeat(9))).toMatch(/(book|club|for|the)…$/); // never inside a word
});
