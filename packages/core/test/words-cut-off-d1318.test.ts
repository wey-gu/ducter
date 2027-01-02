// D832, D1318: a send in the person's words, cut off in its Undo window, is told after the restart however much was called meanwhile.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { startCore } from "../src/core.ts";
import { fakeMailMcp } from "./fake-mcp.ts";
import { tempDir } from "./helpers.ts";

const stops: (() => unknown)[] = [];
afterEach(async () => { for (const s of stops.splice(0).reverse()) await s(); });

test("two thousand other calls after it, and it is still told", async () => {
  const t = tempDir();
  const mail = fakeMailMcp();
  stops.push(t.cleanup, () => mail.stop());
  const o = { dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5, wordsUndoMs: 60_000 };
  const first = startCore(o);
  first.setPartner({ onTrigger: () => {} } as never);
  expect((await first.connections.add({ url: `${mail.url}/mcp`, name: "Mail" })).ok).toBe(true);
  const sent = (await first.connections.runWords!("Mail", "send_email", { to: "lina@acme.example", subject: "x", body: "hi" }, undefined, { quote: "hi", recipients: [{ address: "lina@acme.example", basis: "thread" }], text: "hi" } as never)) as { callId: string };
  for (let i = 0; i < 2000; i++) first.log.append({ stream: `task:t${i % 20}`, origin: "task", kind: "connection_call", body: { callId: `cc_${i}`, taskId: `t${i % 20}`, connectionId: "c", connection: "GitHub", action: "get", op: "read", state: "done", input: {} } } as never);
  await first.stop();
  const second = startCore(o);
  stops.push(() => second.stop());
  expect(second.log.read({ kinds: ["connection_call"], text: sent.callId, limit: 50 }).map((e) => (e.body as { state: string }).state)).toEqual(["sending", "failed"]);
}, 30_000);
