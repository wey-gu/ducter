// D1053: the home's own sampler: aggregation is right, a slow start says where its time went, and
// a fast one says nothing.
import { describe, expect, test } from "bun:test";
import { folded, summarize, watchStart } from "../src/sampler.ts";

const fr = (name: string, file = "/x/core/src/a.ts", line = 3) => ({ name, sourceURL: file, line });

describe("sampler (D1053)", () => {
  test("self and inclusive shares, heaviest stacks, folded lines", () => {
    const traces = [
      { timestamp: 1, frames: [fr("leaf"), fr("mid"), fr("top")] },
      { timestamp: 2, frames: [fr("leaf"), fr("mid"), fr("top")] },
      { timestamp: 3, frames: [fr("mid"), fr("top")] },
      { timestamp: 4, frames: [fr("other", "/y/b.ts", 9)] },
    ];
    const r = summarize(traces, 0.001, 8);
    expect(r.samples).toBe(4);
    expect(r.busy).toBe(50);
    const leaf = r.top.find((f) => f.fn.endsWith(" leaf"))!;
    const top = r.top.find((f) => f.fn.endsWith(" top"))!;
    expect(leaf).toMatchObject({ fn: "src/a.ts:3 leaf", self: 50, incl: 50 });
    expect(top).toMatchObject({ self: 0, incl: 75 });
    expect(r.top[0]!.fn).toBe("src/a.ts:3 leaf");
    expect(r.stacks[0]).toEqual({ stack: "src/a.ts:3 top > src/a.ts:3 mid > src/a.ts:3 leaf", share: 50 });
    expect(folded(traces).split("\n")).toContain("src/a.ts:3 top;src/a.ts:3 mid;src/a.ts:3 leaf 2");
  });

  test("a start that held the loop names where the time went", async () => {
    const lines: string[] = [];
    const w = watchStart({ slowMs: 100, log: (l) => lines.push(l) });
    const busy = () => {
      let s = 0;
      for (let i = 0; i < 4e6; i++) s += Math.sqrt(i);
      return s;
    };
    const t0 = performance.now();
    while (performance.now() - t0 < 400) busy();
    w.mark("core");
    await w.done();
    expect(lines[0]).toMatch(/^\[ducter\] start took \d+\.\d s .*process \d+\.\d s, core \d+\.\d s$/);
    expect(lines.some((l) => l.includes("busy"))).toBe(true);
  });

  // D1318: the usual start is what a slow one is read against; counted from the process's own beginning.
  test("a quick start says how long it took, in one line", async () => {
    const lines: string[] = [];
    const w = watchStart({ before: 700, slowMs: 10_000, log: (l) => lines.push(l) });
    w.mark("core");
    await w.done();
    expect(lines).toEqual([expect.stringMatching(/^\[ducter\] start took 0\.7 s \(the event loop held up to \d\.\d s\): process 0\.7 s, core 0\.7 s$/)]);
  });
});
