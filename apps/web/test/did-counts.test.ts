// D1222: Done for you counts only what changed; what was settled without asking is said apart.
import { expect, test } from "bun:test";
import type { DidItem } from "@ducter/protocol";
import { didCounts, didDecided, didFilters, didNothingOut } from "../src/did-counts.ts";

test("a decision is no change, and a send taken back never went", () => {
  const it = (x: Partial<DidItem>) => ({ id: "e", at: "", who: { by: "you" }, ...x }) as DidItem;
  const day = [it({ kind: "changed", sub: "auto" }), it({ kind: "changed", sub: "auto", decided: true }), it({ kind: "changed", sub: "auto", decided: true }), it({ kind: "sent", sub: "mail", text: "hi", undone: true })];
  expect(didCounts(day)).toEqual([["changed", 1]]);
  expect(didDecided(day)).toBe(2);
});

test("nothing went out is said only when it is known", () => {
  const it = (x: Partial<DidItem>) => ({ id: "e", at: "", who: { by: "you" }, kind: "changed", sub: "auto", ...x }) as DidItem;
  expect(didNothingOut([])).toBe(true);
  expect(didNothingOut([it({ decided: true }), it({ sub: "merge" })])).toBe(true);
  expect(didNothingOut([it({ decided: true, letGo: true })])).toBe(false);
  expect(didNothingOut([it({ kind: "sent" })])).toBe(false);
});

test("filters show only when there is something to choose between", () => {
  expect(didFilters({}, "all")).toEqual([]);
  expect(didFilters({ changed: 3 }, "all")).toEqual([]);
  expect(didFilters({ changed: 3, read: 1 }, "all")).toEqual(["all", "changed", "read"]);
  // Chosen already: the way out stays.
  expect(didFilters({ changed: 3 }, "changed")).toEqual(["all", "changed"]);
});
