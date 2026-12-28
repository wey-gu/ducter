// D837: a teammate in a chat-app thread (not the linked person) asks the partner to hand a piece of
// work to one of the person's Autos. Their words are never a Go: code guards it. With no rule for
// that teammate and that Auto nothing is handed and the person gets one card; 接下 / Take it makes
// the D609 record with from naming the chat app and the teammate (Not now tells them nothing);
// 以后 {name} 交来的都接 / Always take from {name} keeps a rule for that teammate and that Auto,
// shown on the Auto's page, and the next one is handed at once; the teammate hears 交给 {auto} 了
// only once one of the Auto's tasks takes the record. What arrives is work, never a Go: the Auto's
// own max-per-day and never still bound it.
import { afterEach, describe, expect, test } from "bun:test";
import type { Bodies, Helper, TaskCard } from "@ducter/protocol";
import { localHandoff } from "@ducter/protocol/src/helpers.ts";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { startCore, triggersPartner } from "../src/core.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

function boot(dir: string) {
  const core = startCore({ dataDir: dir, port: 0, batchMs: 5, keeps: { endAsk: async () => ({}) }, deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [{ harness: "codex", installed: true, loggedIn: true }], kind: async () => "laptop" } });
  core.settings.set({ language: "zh" });
  core.setPartner({ onTrigger: () => {} });
  core.setRunner({
    harness: { start: async () => ({}) as never, available: async () => [] },
    async openTask(): Promise<TaskCard> {
      throw new Error("not here");
    },
    send: async () => ({ delivered: "prompted" as const }),
    interrupt: async () => {},
    drop: async () => {},
  } as unknown as Runner);
  const told: { kind: string; chat: string; thread?: string; text: string }[] = [];
  core.teamHands.setTellChat((to, text) => told.push({ ...to, text }));
  const made = core.helpers.make({ name: "PR 保姆", about: "盯交给它的 PR，修 CI 和评审意见到能合并", brief: "只盯交给你的 PR，做到能合并，绝不自己合并。" });
  if (!made.ok) throw new Error(`helper: ${made.error}`);
  core.keeps.sync();
  const keep = core.keeps.all().find((k) => k.from.kind === "helper" && k.from.helperId === made.helper.id);
  if (!keep) throw new Error("no keep for the helper");
  return { core, told, helper: made.helper, keep };
}

const FROM = { chat: "slack", who: "Steam.yang", thread: "1700000000.000100", messageId: "1700000000.000200" };
const records = (core: ReturnType<typeof boot>["core"]) => core.handoffs.ofHelper(core.helpers.byName("PR 保姆")!.id);

describe("D837: a teammate hands an item to an Auto", () => {
  test("no rule: nothing is handed; the person gets one card; Take it makes the record with from naming Slack and the teammate", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core, keep } = boot(t.dir);
    stops.push(() => core.stop());

    const r = await core.keeps.change(keep.keepId, { hand: "接手 mem#11441：CI 红了，评审还有三条意见" }, { by: "partner", from: FROM });
    expect(r).toMatchObject({ ok: true, edits: [] });
    const asked = r.ok ? r.asked : undefined;
    expect(asked).toBeString();
    // Nothing is handed, and no arrival wakes the Auto's round.
    expect(records(core)).toHaveLength(0);
    expect(core.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 100 })).toHaveLength(0);
    // The card is the one line the person gets: the teammate and the item, the Auto, Take it / Not now.
    const card = core.decisions.get(asked!)!;
    expect(card).toMatchObject({ goLabel: "接下", holdLabel: "先不", defaultOption: "hold", reversible: false, handFrom: { chat: "slack", who: "Steam.yang", name: "Steam.yang", keepId: keep.keepId, auto: "PR 保姆" } });
    expect(card.question).toBe("Steam.yang 在 Slack 里想把这件交给 PR 保姆：「接手 mem#11441：CI 红了，评审还有三条意见」");
    expect(triggersPartner(core.log.read({ stream: "channel", kinds: ["decision"], limit: 10 }).at(-1)!)).toBe(false);

    // 接下 / Take it: the D609 record is made, from naming the chat app and the teammate, and it is
    // given (waiting for one of the Auto's tasks), never taken by the tap itself.
    core.decisions.decide(asked!, "go");
    expect(records(core)).toHaveLength(1);
    const h = records(core)[0]!;
    expect(h).toMatchObject({ state: "given", from: { chat: "slack", who: "Steam.yang", name: "Steam.yang", thread: FROM.thread }, to: { name: "PR 保姆" } });
    expect(h.taskId).toBeUndefined();
    expect(h.said).toContain("11441");
    // D1217: the Go doesn't make Steam's words the person's: the arrival says so, and so does "take it now".
    const arrivals = () => core.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 99 }).map((e) => (e.body as Bodies["bridge_msg"]).outside);
    expect(arrivals()).toEqual([["chat"]]);
    core.handoffs.wake(h.handoffId);
    expect(arrivals()).toEqual([["chat"], ["chat"]]);
  });

  test("D1217: what the partner's turn read goes with the work it hands; the person's own words carry nothing", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core, keep } = boot(t.dir);
    stops.push(() => core.stop());
    await core.keeps.change(keep.keepId, { hand: "接手 mem#11442" }, { by: "partner" });
    await core.keeps.change(keep.keepId, { hand: "接手 mem#11443" }, { by: "partner", outside: ["account"] });
    expect(core.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 99 }).map((e) => (e.body as Bodies["bridge_msg"]).outside)).toEqual([undefined, ["account"]]);
  });

  test("D1217: another agent's letter asked for now is still its letter", () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core, helper } = boot(t.dir);
    stops.push(() => core.stop());
    for (const mine of [false, true]) {
      const body = { direction: "in", messageId: `m-${mine}`, from: "codex", agent: mine ? "my-codex" : "mate-codex", ...(mine ? { mine: true } : {}), helper: helper.id, text: `接手 nowledge-co/mem#${mine ? 1 : 2}` };
      const h = core.handoffs.givenAgent({ body: body as never, at: new Date().toISOString() })!;
      core.handoffs.wake(h.handoffId);
      const last = core.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 99 }).at(-1)!.body as Bodies["bridge_msg"];
      expect(last).toMatchObject({ local: true });
      expect(last.outside).toEqual(mine ? undefined : ["agent"]);
    }
  });

  // D1181: on the author's server two old asks were handed again at each of 30 starts, since their
  // records had settled (the PR merged): 31 messages to a finished task, and the person told each time.
  test("one Go hands once: the record settled, and the home started again twice, nothing is handed again", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const first = boot(t.dir);
    const r = await first.core.keeps.change(first.keep.keepId, { hand: "接手 mem#11441" }, { by: "partner", from: FROM });
    first.core.decisions.decide((r.ok ? r.asked : undefined)!, "go");
    const h = records(first.core)[0]!;
    expect(h.from.decision).toBeString();
    first.core.log.append({ stream: "channel", origin: "system", kind: "handoff", body: { ...h, state: "settled", settledBy: "merged" } } as never);
    // And one from before the card's id was kept on the record.
    const r2 = await first.core.keeps.change(first.keep.keepId, { hand: "接手 mem#11500" }, { by: "partner", from: FROM });
    first.core.decisions.decide((r2.ok ? r2.asked : undefined)!, "go");
    const { decision: _d, ...from } = records(first.core).find((x) => x.said.includes("11500"))!.from;
    first.core.log.append({ stream: "channel", origin: "system", kind: "handoff", body: { ...records(first.core).find((x) => x.said.includes("11500"))!, from, state: "settled", settledBy: "merged" } } as never);
    const told = (core: typeof first.core) => core.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 100 }).length;
    const before = told(first.core);
    await first.core.stop();
    for (let i = 0; i < 2; i++) {
      const again = startCore({ dataDir: t.dir, port: 0, batchMs: 5, deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [], kind: async () => "laptop" } });
      expect(again.handoffs.all()).toHaveLength(2);
      expect(told(again)).toBe(before);
      await again.stop();
    }
  });

  test("Not now hands nothing and tells the teammate nothing", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core, told, keep } = boot(t.dir);
    stops.push(() => core.stop());
    const r = await core.keeps.change(keep.keepId, { hand: "接手 mem#11441" }, { by: "partner", from: FROM });
    const asked = r.ok ? r.asked : undefined;
    core.decisions.decide(asked!, "hold");
    expect(records(core)).toHaveLength(0);
    expect(told).toHaveLength(0);
    // Nothing was said to the teammate: not the person's place, not their thread.
    expect(core.log.read({ stream: "channel", kinds: ["ai_msg"], limit: 50 }).filter((e) => (e.body as Bodies["ai_msg"]).text.includes("交给"))).toHaveLength(0);
  });

  test("the rule: Always take from keeps it for that teammate + Auto, shows on its page, and the next one is handed at once; taken is when a task claims it", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core, told, keep } = boot(t.dir);
    stops.push(() => core.stop());
    const r1 = await core.keeps.change(keep.keepId, { hand: "接手 mem#11441" }, { by: "partner", from: FROM });
    const asked = r1.ok ? r1.asked : undefined;
    // The second choice: keeps the rule and takes this one.
    expect(core.teamHands.always(asked!)).toEqual({ ok: true });
    expect(records(core)).toHaveLength(1);
    // The Auto's page carries the quiet line, and it can be removed there.
    const page = core.keeps.page(keep.keepId)!;
    expect(page.takesFrom).toHaveLength(1);
    expect(page.takesFrom![0]).toMatchObject({ chat: "slack", who: "Steam.yang", text: "以后 Steam.yang 交来的都接" });
    // The next one is handed at once: no card, a new record from the same teammate.
    const before = core.log.read({ stream: "channel", kinds: ["decision"], limit: 100 }).length;
    const r2 = await core.keeps.change(keep.keepId, { hand: "接手 mem#11442" }, { by: "partner", from: FROM });
    expect(r2.ok && r2.asked).toBeUndefined();
    expect(core.log.read({ stream: "channel", kinds: ["decision"], limit: 100 }).length).toBe(before);
    expect(records(core)).toHaveLength(2);
    // The teammate hears nothing yet: taken is a fact, and no task has taken either record.
    expect(told).toHaveLength(0);
    // One of the Auto's tasks claims the second record: now, and only now, the teammate hears 交给 PR 保姆 了.
    const h = records(core)[1]!;
    const claim = core.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body: { direction: "out", messageId: "claim-1", helper: h.to.helper, inReplyTo: h.from.messageId, taskId: "t_helper_1", state: "sent" } as Bodies["bridge_msg"] }) as unknown as { seq: number };
    void claim;
    expect(records(core)[1]!.state).toBe("taken");
    expect(told).toEqual([{ kind: "slack", chat: "slack", thread: FROM.thread, text: "交给 PR 保姆 了" }]);
    // The page's 移除 / Remove takes the rule away.
    const id = page.takesFrom![0]!.id;
    expect(core.teamHands.removeRule(keep.keepId, id)).toBe(true);
    expect(core.keeps.page(keep.keepId)!.takesFrom ?? []).toHaveLength(0);
    const r3 = await core.keeps.change(keep.keepId, { hand: "接手 mem#11443" }, { by: "partner", from: FROM });
    expect(r3.ok && r3.asked).toBeString();
  });

  test("the person's words keep the rule (以后 {name} 交来的都接), for that teammate and that Auto only", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core, keep } = boot(t.dir);
    stops.push(() => core.stop());
    expect(core.teamHands.addRule(keep.keepId, "slack", "Steam.yang")).toMatchObject({ id: expect.any(String) });
    // Another teammate, or another chat app: still the card.
    expect(await core.keeps.change(keep.keepId, { hand: "接手 mem#11441" }, { by: "partner", from: { ...FROM, who: "Lina" } })).toMatchObject({ ok: true, asked: expect.any(String) });
    expect(await core.keeps.change(keep.keepId, { hand: "接手 mem#11441" }, { by: "partner", from: { ...FROM, chat: "feishu" } })).toMatchObject({ ok: true, asked: expect.any(String) });
    // The rule's own teammate: handed at once.
    expect(await core.keeps.change(keep.keepId, { hand: "接手 mem#11441" }, { by: "partner", from: FROM })).toMatchObject({ ok: true });
    expect(records(core)).toHaveLength(1);
    // Saving it again keeps one rule.
    core.teamHands.addRule(keep.keepId, "slack", "Steam.yang");
    expect(core.keeps.page(keep.keepId)!.takesFrom).toHaveLength(1);
  });

  test("what arrives is work, never a Go: the Auto's own max-per-day and never still bound it", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core, keep, helper } = boot(t.dir);
    stops.push(() => core.stop());
    // The person set the Auto's cap and its never on the Auto itself (its page / its file).
    core.helpers.set(helper.id, { daily: 2 });
    await core.keeps.change(keep.keepId, { limits: "绝不自己合并；只碰交给你的 PR" }, { by: "you" });
    core.teamHands.addRule(keep.keepId, "slack", "Steam.yang");
    for (const ref of ["mem#1", "mem#2", "mem#3"]) await core.keeps.change(keep.keepId, { hand: `接手 ${ref}` }, { by: "partner", from: FROM });
    const hs = records(core);
    expect(hs).toHaveLength(3);
    // Every one is given, not taken: the teammate's ask opened none of the Auto's tasks, so the
    // cap (the partner's gate, which counts a claimed task a day) was neither spent nor bypassed.
    expect(hs.every((h) => h.state === "given" && !h.taskId)).toBe(true);
    expect(core.helpers.byName("PR 保姆")!.daily).toBe(2);
    expect(core.helpers.byName("PR 保姆")!.brief).toContain("绝不自己合并");
    // A task's claim is the only way to "taken", and the same claim is what the cap counts.
    const claim = (h: (typeof hs)[number], taskId: string) => core.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body: { direction: "out", messageId: `claim-${taskId}`, helper: h.to.helper, inReplyTo: h.from.messageId, taskId, state: "sent" } as Bodies["bridge_msg"] });
    claim(hs[0]!, "t_a");
    claim(hs[1]!, "t_b");
    const taken = records(core).filter((h) => h.state === "taken");
    expect(taken).toHaveLength(2);
    expect(records(core).filter((h) => h.state === "given")).toHaveLength(1);
    // What the partner's cap gate reads: two tasks claimed in the day, the helper's own daily 2.
    const claims = core.log
      .read({ stream: "channel", kinds: ["bridge_msg"], limit: 500 })
      .map((e) => e.body as Bodies["bridge_msg"])
      .filter((b) => b.direction === "out" && b.helper === hs[0]!.to.helper && b.taskId && b.inReplyTo);
    expect(new Set(claims.map((b) => b.taskId)).size).toBe(2);
  });

  test("the linked person's own words in a chat app already work: their mention wakes the partner, and its hand needs no card", async () => {
    const t = tempDir();
    stops.push(t.cleanup);
    const { core, keep } = boot(t.dir);
    stops.push(() => core.stop());
    // The hub logs the person's own @-mention as their words, via Slack (D531/D571).
    const e = core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "把 mem#11441 交给 PR 保姆", via: "slack", clientId: "slack:C1:1700000000.000300" } });
    expect(triggersPartner(e)).toBe(true);
    // The partner hands it on their words: the same door, no `from`, no card: the record is made at once.
    const r = await core.keeps.change(keep.keepId, { hand: "接手 mem#11441：CI 红了" }, { by: "partner" });
    expect(r.ok && r.asked).toBeUndefined();
    expect(records(core)).toHaveLength(1);
    expect(records(core)[0]).toMatchObject({ state: "given", from: { name: core.persona.name } });
    expect(records(core)[0]!.from.chat).toBeUndefined();
  });
});
