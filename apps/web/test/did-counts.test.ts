// D1222: Done for you counts only what changed; what was settled without asking is said apart.
import { expect, test } from "bun:test";
import type { DidItem } from "@ducter/protocol";
import { didCounts, didDecided } from "../src/did-counts.ts";

test("a decision is no change, and a send taken back never went", () => {
  const it = (x: Partial<DidItem>) => ({ id: "e", at: "", who: { by: "you" }, ...x }) as DidItem;
  const day = [it({ kind: "changed", sub: "auto" }), it({ kind: "changed", sub: "auto", decided: true }), it({ kind: "changed", sub: "auto", decided: true }), it({ kind: "sent", sub: "mail", text: "hi", undone: true })];
  expect(didCounts(day)).toEqual([["changed", 1]]);
  expect(didDecided(day)).toBe(2);
});
