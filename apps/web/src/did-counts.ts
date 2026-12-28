// What a day in 替你做过的 / Done for you counts, kind by kind, and what was only decided (D1222).
import type { DidItem, DidKind } from "@ducter/protocol";
import { DID_KINDS } from "@ducter/protocol";

/** Each kind that happened, with how often. Not counted: a send taken back in its window (it never went, D832), and what was settled without anything changing. */
export const didCounts = (items: readonly DidItem[]): [DidKind, number][] =>
  DID_KINDS.map((k): [DidKind, number] => [k, items.filter((i) => i.kind === k && !i.decided && !(i.undone && i.text !== undefined)).length]).filter(([, n]) => n > 0);

export const didDecided = (items: readonly DidItem[]): number => items.filter((i) => i.decided).length;
