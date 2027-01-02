// D1283: the same answers as the card's buttons, said in words: keep_change takes a folder, a computer
// or the sign-in for an Auto that stopped for want of a place, on the person's own word only.
import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openLog } from "../src/log.ts";
import { boot, home } from "./auto-words-home.ts";

test("a folder said in words moves a stopped Auto, on the person's own word only", async () => {
  const dir = home();
  const good = join(dir, "widget");
  mkdirSync(good);
  const log = openLog({ path: join(dir, "ducter.db"), persona: "default" });
  const now = Date.now();
  log.append({
    stream: "routine:rt1", origin: "schedule", kind: "routine",
    body: { routineId: "rt1", name: "Status watch", trigger: { kind: "time", every: "day", time: "08:00", zone: "world", tz: "UTC" }, triggerWords: "every day", brief: "Look", place: { kind: "folder", path: join(dir, "gone") }, reports: "on_change", effect: "read_only", budget: { monthTokens: 1_000_000 }, state: "active", createdAt: new Date(now).toISOString(), reviewAt: new Date(now + 30 * 86_400_000).toISOString() },
  } as never);
  log.close();
  const b = boot(dir);
  const { core, hub } = b;
  const card = () => core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 }).map((e) => e.body as { decisionId: string; roundPlace?: { act: string } }).filter((d) => d.roundPlace && core.decisions.isPending(d.decisionId));
  void core.work.routines.runNow("rt1");
  for (let i = 0; i < 200 && !card().length; i++) await Bun.sleep(5);
  expect(card().map((d) => d.roundPlace!.act)).toEqual(["pick"]);
  const id = core.keeps!.all().find((k) => k.from.kind === "routine" && k.from.routineId === "rt1")!.keepId;
  const call = (args: object, said: boolean) => {
    hub.setTurnPersonSaid("default", said);
    return hub.call({ role: "partner", persona: "default" }, "keep_change", { id, ...args }) as Promise<Record<string, any>>;
  };
  expect((await call({ folder: good }, false)).error).toContain("Only the user's own words");
  const lost = await call({ folder: good, computer: "Nobody's Mac" }, true);
  expect(lost.error).toContain("No computer of theirs is called");
  expect((await call({ folder: join(dir, "nowhere") }, true)).ok).toBe(false);
  expect(card()).toHaveLength(1);
  const r = await call({ folder: good }, true);
  expect(r).toMatchObject({ ok: true, state: "active" });
  expect(card()).toHaveLength(0);
  expect(core.work.routines.get("rt1")!.place).toMatchObject({ kind: "folder", path: good });
  // The missed round starts by itself; this home's runner opens no task, so it ends as failed. Waited for, or it writes to a closed Log.
  const rounds = () => core.log.read({ kinds: ["routine_run"], limit: 50 }).filter((e) => (e.body as { state: string }).state === "failed").length;
  for (let i = 0; i < 200 && rounds() < 2; i++) await Bun.sleep(5);
  expect(rounds()).toBe(2);
});
