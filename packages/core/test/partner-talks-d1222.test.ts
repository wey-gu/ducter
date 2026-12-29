// D1222: who talks to a partner is kept in the Log, so whose words a line holds never changes afterwards.
import { afterEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";
import { ownWordsOf, personLine } from "../src/person-lines.ts";
import type { Partners } from "../src/partners.ts";
import { channelOf } from "@ducter/protocol/src/partners.ts";
import { tempDir } from "./helpers.ts";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

test("changed, removed and restarted since: each line stays whose it was; what nobody saw isn't known", async () => {
  const t = tempDir();
  cleanups.push(t.cleanup);
  const start = () => startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, clock: new FakeClock(Date.now()) } as never);
  let core = start();
  const ps = () => (core as unknown as { partners: Partners }).partners;
  const made = ps().add({ name: "Home", talks: "other" });
  if (!made.ok) throw new Error(made.error);
  const id = made.partner.id;
  const say = (text: string) => core.log.append({ stream: channelOf(id), persona: id, origin: "user", kind: "user_msg", body: { text } }).seq;
  const a = say("one");
  ps().set(id, { talks: "me" });
  const b = say("two");
  ps().set(id, { talks: "other" });
  const c = say("three");
  ps().remove(id);
  const whose = () => [a, b, c].map((x) => ps().talkedBy(id, x));
  expect(whose()).toEqual(["other", "me", "other"]);
  await core.stop();
  core = start();
  expect(whose()).toEqual(["other", "me", "other"]);
  expect([ps().talkedBy("default", a), ps().talkedBy(undefined), ps().talkedBy("p-nobody", a)]).toEqual(["me", "me", undefined]);
  // One that is there from before this was kept: known from the first look on, and not before it.
  const file = join(t.dir, "data", "partners.json");
  const j = JSON.parse(readFileSync(file, "utf8"));
  const old = core.log.append({ stream: channelOf("old-one"), persona: "old-one", origin: "user", kind: "user_msg", body: { text: "push it" } });
  await core.stop();
  writeFileSync(file, JSON.stringify({ ...j, others: [{ id: "old-one", name: "Old", look: "sage", createdAt: new Date().toISOString() }] }));
  core = start();
  cleanups.push(() => core.stop());
  expect([ps().talkedBy("old-one", old.seq), ps().talkedBy("old-one", core.log.head() + 1), ps().talkedBy("old-one")]).toEqual([undefined, "me", "me"]);
  const own = ownWordsOf((p, seq) => ((w) => (w === undefined ? "unknown" : w === "other"))(ps().talkedBy(p, seq)));
  expect([own.line(old), own.maybe(old)?.text]).toEqual([undefined, "push it"]);
});

test("a message with only notes beside what it quotes is theirs; a line brought in from another app never lets anything go", () => {
  const e = (more: object) => ({ seq: 1, ts: "2026-12-29T00:00:00Z", persona: "default", origin: "user", ...more }) as never;
  const quoted = e({ stream: "channel", kind: "user_msg", body: { text: "", quotes: [{ seq: 1, from: "partner", quote: "I'll push it", note: "do not push this" }] } });
  expect(personLine(quoted)?.text).toBe("do not push this");
  const old = e({ stream: "task:t1", origin: "import", kind: "task_event", body: { taskId: "t1", role: "user", from: "user", text: "hold it" } });
  expect([personLine(old), ownWordsOf().maybe(old)?.text]).toEqual([undefined, "hold it"]);
});
