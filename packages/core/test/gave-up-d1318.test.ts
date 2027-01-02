// D1318: what its sender gave up on while nobody could answer is not acted on afterwards, so asked again it is done once.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { startCore } from "../src/core.ts";
import { gaveUp } from "../src/gave-up.ts";
import { tempDir } from "./helpers.ts";

const stops: (() => unknown)[] = [];
afterEach(async () => { for (const s of stops.splice(0).reverse()) await s(); });

test("a call whose sender left during a hold never runs; one still waiting runs once", async () => {
  const t = tempDir();
  stops.push(t.cleanup);
  const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false });
  stops.push(() => core.stop());
  const ran: string[] = [];
  core.mcp.register("task", "note_it", "test", { type: "object", properties: { x: { type: "string" } } }, async (a) => (ran.push(String((a as { x?: string }).x)), { ok: true }));
  const at = core.mcp.configFor({ taskId: "t1" }) as { url: string; headers: Record<string, string> };
  const call = (x: string, patience: string, more = "") =>
    Bun.spawn(["/usr/bin/curl", "-s", "-o", "/dev/null", "-m", patience, "-X", "POST", "-H", `Authorization: ${at.headers.Authorization}`, "-H", "Content-Type: application/json", "-H", "Accept: application/json, text/event-stream", "-d", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "note_it", arguments: { x, more } } }), at.url]);
  const calls = [call("left", "0.3"), call("left, with much to say", "0.3", "y".repeat(100_000)), call("stayed", "20")];
  Bun.sleepSync(1000); // nothing here answers
  await Promise.all(calls.map((p) => p.exited));
  for (let i = 0; i < 200 && !ran.includes("stayed"); i++) await Bun.sleep(10);
  await Bun.sleep(50);
  expect(ran).toEqual(["stayed"]);
}, 30_000);

test("a ring at the door counts though its sender hung up; another call doesn't", async () => {
  const gone = (path: string) => new Request(`http://home.test${path}`, { method: "POST", signal: AbortSignal.abort() });
  expect(await gaveUp(gone("/doorbell/abc"))).toBe(false);
  expect(await gaveUp(gone("/mcp"))).toBe(true);
  expect(await gaveUp(gone("/mcp?next=/doorbell/abc"))).toBe(true);
});
