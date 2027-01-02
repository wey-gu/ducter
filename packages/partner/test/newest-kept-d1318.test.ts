// D1318: the newest events of a kind are read once, then only what came since.
import { expect, test } from "bun:test";
import type { LogEvent } from "@ducter/protocol";
import { newestKept } from "../src/newest-kept.ts";

test("nothing new is nothing read, one new event is one, and a forget starts over", () => {
  let all = Array.from({ length: 30 }, (_, i) => ({ seq: i + 1, kind: "decision", body: { n: i } }) as unknown as LogEvent);
  let age = "1";
  let rows = 0;
  const log = {
    age: () => age,
    read: (q: { fromSeq?: number; limit?: number }) => {
      const got = q.fromSeq != null ? all.filter((e) => e.seq >= q.fromSeq!) : all.slice(-q.limit!);
      rows += got.length;
      return got;
    },
  };
  const newest = newestKept(log as never, "decision", 10);
  const first = newest();
  expect(first.map((e) => e.seq)).toEqual([21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
  for (let i = 0; i < 50; i++) expect(newest()).toBe(first); // the same list: what is made of it can be kept with it
  expect(rows).toBe(10);
  all.push({ seq: 31, kind: "decision", body: {} } as unknown as LogEvent);
  expect(newest().map((e) => e.seq)).toEqual([22, 23, 24, 25, 26, 27, 28, 29, 30, 31]);
  expect(rows).toBe(11);
  all = all.filter((e) => e.seq !== 30);
  age = "2";
  expect(newest().map((e) => e.seq)).toEqual([21, 22, 23, 24, 25, 26, 27, 28, 29, 31]);
});
