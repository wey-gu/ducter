// D1206: what stopped on an expired sign-in carries on by itself when the sign-in is back, once.
import { expect, test } from "bun:test";
import type { TaskCard } from "@ducter/protocol";
import { BACK_WITHIN_MS, createSignedBack } from "../src/signed-back.ts";

const NOW = 10 * BACK_WITHIN_MS;
const card = (taskId: string, o: { harness?: string; device?: string; why?: string; attention?: string } = {}) =>
  ({ taskId, attention: o.attention ?? "failed", cant: { why: o.why ?? "signed_out", harness: o.harness ?? "claude-code", device: o.device ?? "local", resume: true } }) as unknown as TaskCard;
function make(tasks: { card: TaskCard; at: number }[], fails: string[] = []) {
  const did: string[] = [];
  const b = createSignedBack({
    tasks: () => tasks,
    deviceKey: (d) => (d === "home-id" ? "local" : d),
    goOn: async (c) => {
      did.push(c.taskId);
      if (fails.includes(c.taskId)) throw new Error("no");
    },
    rounds: () => void did.push("rounds"),
    now: () => NOW,
  });
  return { b, did };
}
const row = (loggedIn: boolean, device = "local", harness = "claude-code") => ({ device, harness, loggedIn });

test("signed in again: what stopped on it goes on once, then the held rounds; other agents and computers stay", async () => {
  const { b, did } = make([
    { card: card("a"), at: NOW },
    { card: card("b", { device: "home-id" }), at: NOW },
    { card: card("codex", { harness: "codex" }), at: NOW },
    { card: card("far", { device: "m3" }), at: NOW },
    { card: card("path", { why: "gone" }), at: NOW },
    { card: card("moved", { attention: "working" }), at: NOW },
  ]);
  await b.read([row(false)]);
  expect(did).toEqual([]);
  await b.read([row(true)]);
  expect(did).toEqual(["a", "b", "rounds"]);
  await b.read([row(true)]);
  expect(did).toHaveLength(3);
});

test("signed in while Ducter was off: carried on at the first reading", async () => {
  const { b, did } = make([{ card: card("a"), at: NOW - 1000 }]);
  await b.read([row(true)]);
  expect(did).toEqual(["a", "rounds"]);
});

test("stopped after start while the agent still says signed in: never started again for nothing", async () => {
  const tasks: { card: TaskCard; at: number }[] = [];
  const { b, did } = make(tasks);
  await b.read([row(true)]);
  tasks.push({ card: card("a"), at: NOW });
  await b.read([row(true)]);
  expect(did).toEqual([]);
});

test("old work stays on its card, and one that can't carry on holds up no other", async () => {
  const { b, did } = make([{ card: card("old"), at: NOW - BACK_WITHIN_MS }, { card: card("bad"), at: NOW }, { card: card("ok"), at: NOW }], ["bad"]);
  await b.read([row(false)]);
  await b.read([row(true)]);
  expect(did).toEqual(["bad", "ok", "rounds"]);
});
