// D1169: a touch listener that may stop a touch, on the page or the window, makes WebKit wait for the
// page before every scroll in it. In the iOS 27.2 Simulator with the page busy, 2 of 4 drags never
// started with one and all 4 followed the finger without it. One on a sheet or a strip is its own.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

const SRC = new URL("../src/", import.meta.url).pathname;
// Added when a drag of a partner's row has begun, gone when it ends.
const ONLY_WHILE_DRAGGING = ["partner-drag.ts"];

test("nothing on the whole page holds up a scroll", () => {
  const bad: string[] = [];
  let seen = 0;
  for (const f of readdirSync(SRC).filter((f) => /\.tsx?$/.test(f) && !ONLY_WHILE_DRAGGING.includes(f)))
    for (const m of readFileSync(SRC + f, "utf8").matchAll(/^\s*(?:(?:window|document|globalThis)\.)?addEventListener\("(touchstart|touchmove|wheel)".*$/gm)) {
      seen++;
      if (!/passive: true/.test(m[0])) bad.push(`${f}: ${m[0].trim()}`);
    }
  expect(seen).toBeGreaterThan(0);
  expect(bad).toEqual([]);
});
