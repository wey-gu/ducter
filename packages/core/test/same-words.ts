// Made-up keys, two and two of the same three words: what one in 1.8 million is by chance (D1322).
import { createHash } from "node:crypto";
import { idOf, wordsOf } from "../src/backup-keys.ts";

const pairs: [Buffer, Buffer][] = [];
const one = new Map<string, Buffer>();
let n = 0;
/** The nth pair. Among a few thousand keys there are some. */
export function sameWords(nth: number): [Buffer, Buffer] {
  while (!pairs[nth]) {
    const key = createHash("sha256").update(`made-up key ${n++}`).digest();
    const words = wordsOf(idOf(key));
    const was = one.get(words);
    if (was) pairs.push([was, key]), one.delete(words);
    else one.set(words, key);
  }
  return pairs[nth]!;
}
