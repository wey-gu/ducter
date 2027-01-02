// D1316: the Log read more cheaply says exactly what it says read plainly: several kinds of one stream by each kind's own
// index, and a long past in pieces that go by what they find.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { LogEvent } from "@ducter/protocol";
import { inPieces } from "../src/log-pieces.ts";
import { openLog } from "../src/log.ts";
import { rng } from "./fixtures/big-log.ts";
import { tempDir } from "./helpers.ts";

const stops: (() => void)[] = [];
afterEach(() => stops.splice(0).reverse().forEach((s) => s()));

const KINDS = ["task_event", "report", "task_state", "waiter", "decision"] as LogEvent["kind"][];
const STREAMS = ["task:a", "task:b", "channel"];
function made(n: number, seed: number) {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "log.db"), persona: "p" });
  stops.push(t.cleanup, () => log.close());
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const add = () => void log.append({ stream: pick(STREAMS), origin: "system", kind: r() < 0.6 ? "task_event" : pick(KINDS), body: { taskId: "a", role: "assistant", text: pick(["one", "two"]) } } as never);
  for (let i = 0; i < n; i++) add();
  return { log, r, pick, add, every: () => log.read({ fromSeq: 1, limit: 1e9 }) };
}
const seqs = (es: LogEvent[]) => es.map((e) => e.seq);

test("the newest of several kinds in a stream are the same ones, in the same order", () => {
  const h = made(900, 1);
  const every = h.every();
  for (let i = 0; i < 200; i++) {
    const stream = h.pick(STREAMS);
    const kinds = Array.from({ length: 2 + Math.floor(h.r() * 3) }, () => h.pick(KINDS)); // one may come twice
    const limit = h.pick([1, 3, 40, Number.MAX_SAFE_INTEGER]);
    const beforeSeq = h.r() < 0.5 ? 1 + Math.floor(h.r() * 950) : undefined;
    expect(h.log.read({ stream, kinds, limit, ...(beforeSeq ? { beforeSeq } : {}) })).toEqual(every.filter((e) => e.stream === stream && kinds.includes(e.kind) && (!beforeSeq || e.seq < beforeSeq)).slice(-limit));
  }
});

test("in pieces: every one, oldest first, with what is written meanwhile, and no more reads than what it finds asks for", async () => {
  const h = made(2600, 2);
  for (const q of [{ kinds: ["report", "waiter"] }, { kinds: ["task_event"] }, { kinds: ["task_event"], text: "one" }, { stream: "task:b", kinds: ["task_event"], text: "two" }, { stream: "channel", kinds: ["report", "decision"] }, { kinds: ["decision"], text: "one" }] as { stream?: string; kinds: LogEvent["kind"][]; text?: string }[])
    for (const from of [1, 777]) {
      const got: LogEvent[] = [];
      for await (const e of inPieces(h.log, { ...q, from }, async () => {})) {
        if (got.push(e) % 60 === 0 && got.length < 400) h.add();
      }
      expect(seqs(got)).toEqual(seqs(h.every().filter((e) => e.seq >= from && q.kinds.includes(e.kind) && (!q.stream || e.stream === q.stream) && (!q.text || JSON.stringify(e.body).includes(q.text)))));
    }
  let reads = 0;
  const counted = { head: h.log.head, read: ((q) => (reads++, h.log.read(q))) as typeof h.log.read };
  for (const q of [{ kinds: ["keep"] }, { stream: "task:none", kinds: ["task_event"], text: "one" }] as { stream?: string; kinds: LogEvent["kind"][] }[]) for await (const _ of inPieces(counted, { ...q, from: 1 }, async () => {})) throw new Error("there are none");
  expect(reads).toBeLessThanOrEqual(2);
});
