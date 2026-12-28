// D1092, D1154: a group's layout: which one a task stands in, its columns for a width, a tab moved, where
// something carried lands, and the pins put back by Undo.
import { expect, test } from "bun:test";
import type { TaskGroupView } from "@ducter/protocol";
import { columnsAt, deskOf, groupDesk, isLayout, landAt, moveTab, neighbour, pinRow, pinsAfter, repins, shownCols, type DrawnCol } from "../src/desk-model.ts";

const g = (id: string, tasks: string[]) => ({ id, name: id, by: "you", persona: "default", order: "side_by_side", members: tasks.map((taskId) => ({ taskId })), createdAt: "" }) as unknown as TaskGroupView;

test("a task opens in its group's layout, pinned or not; on its own when nothing stands with it", () => {
  const groups = [g("talk", ["a", "b", "c", "d"]), g("one", ["solo"])];
  const sv = { layouts: { talk: [["a", "d"], ["b"]] } };
  expect(deskOf("c", groups, sv)).toMatchObject({ key: "group:talk", cols: [["a", "d"], ["b", "c"]] });
  expect(deskOf("solo", groups, sv)).toEqual({ key: "task:solo", cols: [["solo"]] });
  expect(isLayout(deskOf("solo", groups, sv))).toBe(false);
  expect(isLayout(deskOf("a", groups, sv))).toBe(true);
  // What can't be opened leaves the layout; one left stands on its own.
  expect(deskOf("a", groups, sv, {}, (id) => id === "a")).toEqual({ key: "task:a", cols: [["a"]] });
});

test("what this device just asked for stands before the home says so", () => {
  expect(groupDesk(g("talk", ["a"]), {}, { joining: { id: "new", groupId: "talk" } }).cols).toEqual([["a"], ["new"]]);
  expect(groupDesk(g("talk", ["a", "b"]), {}, { out: { id: "b", groupId: "talk" } }).cols).toEqual([["a"]]);
  expect(deskOf("new", [], {}, { pair: { ids: ["solo", "new"], cols: [["solo"], ["new"]] } })).toEqual({ key: "pair:solo", cols: [["solo"], ["new"]] });
});

test("columns past the width fold into the last one's tabs; the opened task is in front of its own", () => {
  const cols = [["a", "d"], ["b"], ["c"]];
  expect(shownCols(cols, 3, "d", ["a"]).map((c) => c.front)).toEqual(["d", "b", "c"]);
  expect(shownCols(cols, 2, "a", ["b", "c"])).toEqual([{ tabs: ["a", "d"], front: "a" }, { tabs: ["b", "c"], front: "c" }]);
  expect(shownCols(cols, 1, "b", [])).toEqual([{ tabs: ["a", "d", "b", "c"], front: "b" }]);
  expect([1039, 1040, 1499, 1500].map(columnsAt)).toEqual([1, 2, 2, 3]);
});

test("a tab moves within a column, to another, and out to a new one, never past three", () => {
  const cols = [["a", "d"], ["b"]];
  expect(moveTab(cols, "a", { after: "d" })).toEqual([["d", "a"], ["b"]]);
  expect(moveTab(cols, "d", { before: "b" })).toEqual([["a"], ["d", "b"]]);
  expect(moveTab(cols, "b", { after: "a" })).toEqual([["a", "b", "d"]]);
  expect(moveTab(cols, "d", "new")).toEqual([["a"], ["b"], ["d"]]);
  const full = [["a", "d"], ["b"], ["c"]];
  expect(moveTab(full, "d", "new")).toEqual(full);
  expect(moveTab(full, "x", "new")).toEqual([["a", "d"], ["b"], ["c", "x"]]);
  expect(moveTab(cols, "a", { before: "a" })).toEqual(cols);
});

test("when a tab leaves, its neighbour takes the front", () => {
  const cols = [["a", "d"], ["b"]];
  expect(["a", "d", "b"].map((id) => neighbour(cols, id))).toEqual(["d", "a", "a"]);
  expect(neighbour([["x"]], "x")).toBeUndefined();
});

test("D1132: the one row of tabs holds everything pinned, in the person's order, each once", () => {
  const solo = (id: string) => ({ key: `task:${id}`, cols: [[id]] });
  const row = pinRow([solo("x"), solo("a"), { key: "group:talk", group: g("talk", []), cols: [["b"], ["a", "c"]] }, solo("y")]);
  expect(row.tabs).toEqual(["x", "a", "b", "c", "y"]);
  expect([...row.starts]).toEqual(["b", "y"]);
});

test("Undo puts each missing pin back before the one it stood before", () => {
  const t = (id: string) => ({ kind: "task" as const, id });
  const was = [t("a"), t("b"), t("c"), t("d")];
  expect(repins(was, [t("a"), t("d")])).toEqual([{ ref: t("c"), before: t("d") }, { ref: t("b"), before: t("c") }]);
  expect(repins(was, was)).toEqual([]);
});

test("an Undo pressed before the home said the unpin back still puts the pin back", () => {
  const t = (id: string) => ({ kind: "task" as const, id });
  const g = { kind: "group" as const, id: "g" };
  const was = [t("a"), t("b"), t("c")];
  const made = [{ on: true, ref: g, before: t("b") }, { on: false, ref: t("b") }];
  expect(pinsAfter(was, made)).toEqual([t("a"), g, t("c")]); // the home still says a, b, c
  const back = [{ on: false, ref: g }, ...repins(was, pinsAfter(was, made)).map((r) => ({ on: true, ...r }))];
  expect(back[1]).toEqual({ on: true, ref: t("b"), before: t("c") });
  // Whatever of it the home has done so far, the row reads as it did.
  for (const home of [was, [t("a"), g, t("b"), t("c")], [t("a"), g, t("c")], [t("a"), t("c")]]) expect(pinsAfter(home, back)).toEqual(was);
});

test("where a row or a tab let go lands", () => {
  const area = { left: 300, right: 1400, top: 60, bottom: 900 };
  const lone: DrawnCol[] = [{ box: area, tabs: [], all: ["a"] }];
  const row = { area, id: "n", y: 400, room: 2, layout: false };
  // One task alone: its right half makes a second column; its left half changes nothing.
  expect(landAt({ ...row, cols: lone, x: 1200 })).toBe("new");
  expect(landAt({ ...row, cols: lone, x: 500 })).toBeUndefined();
  expect(landAt({ ...row, cols: lone, x: 500, room: 1 })).toEqual({ after: "a" });
  expect(landAt({ ...row, cols: lone, id: "a", x: 1200 })).toBeUndefined();
  // Outside: back where it came from.
  expect(landAt({ ...row, cols: lone, x: 100 })).toBeUndefined();
  const tab = (id: string, left: number) => ({ id, box: { left, right: left + 100, top: 60, bottom: 116 } });
  const cols: DrawnCol[] = [
    { box: { ...area, right: 850 }, strip: { ...area, right: 850, bottom: 116 }, tabs: [tab("a", 310), tab("d", 420)], all: ["a", "d"] },
    { box: { ...area, left: 850 }, strip: { ...area, left: 850, bottom: 116 }, tabs: [tab("b", 860)], all: ["b"] },
  ];
  const lay = { ...row, layout: true, cols };
  expect(landAt({ ...lay, x: 330, y: 80 })).toEqual({ before: "a" });
  expect(landAt({ ...lay, x: 500, y: 80 })).toEqual({ after: "d" });
  expect(landAt({ ...lay, x: 500 })).toEqual({ after: "d" });
  expect(landAt({ ...lay, x: 1380 })).toEqual({ after: "b" });
  expect(landAt({ ...lay, x: 1380, room: 3 })).toBe("new");
});
