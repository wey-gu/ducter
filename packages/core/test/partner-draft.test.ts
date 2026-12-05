// D808 (#374, D800 (6)): a partner makes a partner. The partner's do=design opens one drawing
// task with a brief written by code; partner_draft_check reads the task's own folder where it works
// and runs the kit's checks; its done report puts one card in the partner's conversation, and only
// the person's Go (加进来 / Add it) installs the figure and adds the partner, idempotently, within
// PARTNERS_MAX. Fakes only: a stub runner whose files are a temp folder, no model, no picture made.
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bodies, MediaRef, Runner, TaskCard } from "@ducter/protocol";
import { PARTNERS_MAX } from "@ducter/protocol/src/partners.ts";
import { startCore } from "../src/core.ts";
import { draftBrief, figureSlugFor } from "../src/partner-draft.ts";
import { tempDir } from "./helpers.ts";
import { makePng } from "./png-fixture.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
};

const FRAME = makePng(256, 256, 6);

/** The draft as a drawing task leaves it in its working folder. */
function drawDraft(work: string, o: { name?: string; poses?: string[]; partner?: Record<string, unknown> } = {}) {
  const fig = join(work, "partner", "figure");
  rmSync(join(work, "partner"), { recursive: true, force: true });
  mkdirSync(fig, { recursive: true });
  writeFileSync(join(fig, "figure.json"), JSON.stringify({ name: "Owl", air: "安安静静的", tint: "none" }));
  for (const p of o.poses ?? ["idle", "working", "done"]) writeFileSync(join(fig, `${p}.png`), FRAME);
  writeFileSync(join(work, "partner", "partner.json"), JSON.stringify(o.partner ?? { name: o.name ?? "小鸮", about: "研究资料和论文", profile: { style: "安静，条理清楚，先说结论" } }));
  return join(work, "partner");
}

function boot() {
  const t = tempDir();
  const work = join(t.dir, "work");
  mkdirSync(work, { recursive: true });
  const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5 });
  stops.push(t.cleanup, () => core.stop());
  core.settings.set({ language: "zh" });
  core.setPartner({ onTrigger: () => {} });
  const opened: { persona: string; title: string; brief: string; needs?: { draw?: boolean } }[] = [];
  const told: { taskId: string; text: string }[] = [];
  let n = 0;
  core.setRunner({
    harness: { start: async () => Promise.reject(new Error("no model")), available: async () => [] },
    openTask: async (input: { persona: string; title: string; brief: string; needs?: { draw?: boolean } }): Promise<TaskCard> => {
      opened.push(input);
      return { taskId: `t-draw${++n}` } as TaskCard;
    },
    send: async (taskId: string, text: string) => (told.push({ taskId, text }), { delivered: "prompted" as const }),
    // Where the task works is `work` (a worker's files come over its link the same way).
    fileOpen: async (path: string): Promise<MediaRef> => {
      if (!path.startsWith(work)) throw Object.assign(new Error("outside"), { code: "outside" });
      if (!existsSync(path)) throw Object.assign(new Error("missing"), { code: "missing" });
      return core.media!.put(new Uint8Array(readFileSync(path)), { name: path.split("/").at(-1)!, sent: true });
    },
    interrupt: async () => {},
    drop: async () => {},
  } as unknown as Runner);
  return { core, work, opened, told };
}

const design = (core: ReturnType<typeof startCore>, args: Record<string, unknown>) => core.mcp.call({ role: "partner" }, "partner", { do: "design", ...args }) as Promise<{ ok: boolean; error?: string; drawing?: { taskId: string } }>;
const check = (core: ReturnType<typeof startCore>, taskId: string, folder: string) => core.mcp.call({ role: "task", taskId }, "partner_draft_check", { folder }) as Promise<string>;
const done = (core: ReturnType<typeof startCore>, taskId: string) =>
  core.log.append({ stream: `task:${taskId}`, origin: "task", kind: "report", body: { taskId, state: "done", summary: "画好了：一只泥塑猫头鹰", questions: [], evidence: [] } });
const cards = (core: ReturnType<typeof startCore>) => core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 }).map((e) => e.body as Bodies["decision"]).filter((d) => d.partnerDraft);

test("design opens one drawing task whose brief keeps it out of the home's folders", async () => {
  const { core, opened } = boot();
  const r = await design(core, { looks: "一只泥塑猫头鹰", about: "管研究" });
  expect(r.ok).toBe(true);
  expect(opened.length).toBe(1);
  expect(opened[0]!.needs?.draw).toBe(true);
  expect(opened[0]!.title).toBe("画一个伙伴：一只泥塑猫头鹰");
  const brief = opened[0]!.brief;
  expect(brief).toContain('how it looks: "一只泥塑猫头鹰"');
  expect(brief).toContain("partner_draft_check");
  expect(brief).toContain("Never write Ducter's figures folder, partners.json");
  expect(brief).toContain("Leave `figure` out");
  // The task tool is only for this task.
  expect(core.mcp.listed({ role: "task", taskId: r.drawing!.taskId })).toContain("partner_draft_check");
  expect(core.mcp.listed({ role: "task", taskId: "t-other" })).not.toContain("partner_draft_check");
});

test("the check reads the task's folder and says what to fix; a done report offers one card", async () => {
  const { core, work, told } = boot();
  const { drawing } = await design(core, { looks: "一只泥塑猫头鹰", about: "管研究" });
  const id = drawing!.taskId;
  // Nothing drawn yet: what to fix, never a card.
  mkdirSync(join(work, "partner"), { recursive: true });
  expect(await check(core, id, join(work, "partner"))).toContain("Missing partner/figure/idle.png");
  const folder = drawDraft(work);
  const ok = await check(core, id, folder);
  expect(ok).toContain("It checks out: 小鸮");
  expect(cards(core).length).toBe(0);
  done(core, id);
  await until(() => cards(core).length === 1);
  const card = cards(core)[0]!;
  expect(card.question).toBe("小鸮 做好了，要加进来吗？");
  expect(card.goLabel).toBe("加进来");
  expect(card.holdLabel).toBe("先不要");
  expect(card.defaultOption).toBe("hold");
  expect(card.defaultAt).toBeUndefined();
  expect(card.taskId).toBeUndefined();
  expect(card.partnerDraft!.taskId).toBe(id);
  expect(card.partnerDraft!.about).toBe("研究资料和论文");
  expect(card.partnerDraft!.style).toBe("安静，条理清楚，先说结论");
  expect(card.partnerDraft!.figure.slug).toMatch(/^draft-[0-9a-f]{16}$/);
  expect(card.partnerDraft!.figure.poses).toEqual(["idle", "working", "done"]);
  expect(card.partnerDraft!.figure.tint).toBe("none");
  expect(card.partnerDraft!.figure.fit?.idle).toBeDefined();
  // Its frames are served under the draft slug; a pose it has no frame for falls back to idle.
  const slug = card.partnerDraft!.figure.slug;
  for (const pose of ["idle", "waiting"]) {
    const res = await fetch(`http://127.0.0.1:${core.port}/app/art/custom-fig/${slug}/${pose}.png`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
  }
  // Nothing landed in the home: no figure folder, no partner.
  expect(core.customFigures.list().length).toBe(0);
  expect(core.partners.byName("小鸮")).toBeUndefined();
  expect(told.length).toBe(0);
});

test("Add it installs the figure and imports the file, once; Not now keeps the draft", async () => {
  const { core, work } = boot();
  const { drawing } = await design(core, { looks: "一只泥塑猫头鹰" });
  const id = drawing!.taskId;
  await check(core, id, drawDraft(work));
  done(core, id);
  await until(() => cards(core).length === 1);
  const card = cards(core)[0]!;
  // Not now: nothing is added and the draft stays.
  core.decisions.decide(card.decisionId, "hold");
  await new Promise((r) => setTimeout(r, 30));
  expect(core.partners.byName("小鸮")).toBeUndefined();
  expect(core.partnerDrafts.resolveAsset(card.partnerDraft!.figure.slug, "idle")).toBeDefined();
  // The task reports again (the person asked for it later): a fresh card; Add it adds it.
  done(core, id);
  await until(() => cards(core).length === 2);
  const again = cards(core)[1]!;
  expect(again.partnerDraft!.figure.slug).not.toBe(card.partnerDraft!.figure.slug);
  const before = core.partners.list().length;
  core.decisions.decide(again.decisionId, "go");
  await until(() => !!core.partners.byName("小鸮"));
  const made = core.partners.byName("小鸮")!;
  expect(made.figure).toBe("owl");
  expect(made.about).toBe("研究资料和论文");
  expect(made.profile?.style).toBe("安静，条理清楚，先说结论");
  expect(core.customFigures.get("owl")?.tint).toBe("none");
  expect(core.partners.list().length).toBe(before + 1);
  // Idempotent: the same Add it again changes nothing and makes no second partner or folder.
  const twice = core.partnerDrafts.add(again.decisionId);
  expect(twice).toEqual({ ok: true, partnerId: made.id });
  expect(core.partners.list().length).toBe(before + 1);
  expect(core.customFigures.list().map((f) => f.slug)).toEqual(["owl"]);
});

test("a changed draft closes the card before it; a draft that doesn't check out goes back to the task", async () => {
  const { core, work, told } = boot();
  const { drawing } = await design(core, { looks: "一只泥塑猫头鹰" });
  const id = drawing!.taskId;
  await check(core, id, drawDraft(work));
  done(core, id);
  await until(() => cards(core).length === 1);
  const first = cards(core)[0]!;
  drawDraft(work, { poses: ["idle", "working", "waiting", "needsyou", "done", "napping"] });
  done(core, id);
  await until(() => cards(core).length === 2);
  expect(core.decisions.isPending(first.decisionId)).toBe(false);
  expect(core.decisions.resolution(first.decisionId)?.by).toBe("ended");
  expect(cards(core)[1]!.partnerDraft!.figure.poses.length).toBe(6);
  // A broken draft: back to the task with what to fix, and no third card.
  rmSync(join(work, "partner", "figure", "idle.png"));
  done(core, id);
  await until(() => told.length === 1);
  expect(told[0]!.text).toContain("Missing partner/figure/idle.png");
  expect(cards(core).length).toBe(2);
  // A taken name is said to the task too.
  drawDraft(work, { name: core.partners.list()[0]!.name });
  expect(await check(core, id, join(work, "partner"))).toContain("already has a partner called");
});

test("at the cap: design refuses, and an Add it adds nothing and puts the card up again", async () => {
  const { core, work } = boot();
  const { drawing } = await design(core, { looks: "一只泥塑猫头鹰" });
  const id = drawing!.taskId;
  await check(core, id, drawDraft(work));
  done(core, id);
  await until(() => cards(core).length === 1);
  for (let i = core.partners.list().length; i < PARTNERS_MAX; i++) expect(core.partners.add({ name: `伙伴${i}` }).ok).toBe(true);
  expect(core.partners.list().length).toBe(PARTNERS_MAX);
  const r = await design(core, { looks: "一只小猫" });
  expect(r.ok).toBe(false);
  expect(r.error).toContain(`${PARTNERS_MAX} partners`);
  core.decisions.decide(cards(core)[0]!.decisionId, "go");
  await until(() => cards(core).length === 2);
  expect(core.partners.byName("小鸮")).toBeUndefined();
  expect(core.partners.list().length).toBe(PARTNERS_MAX);
  expect(core.customFigures.list().length).toBe(0);
  expect(core.decisions.isPending(cards(core)[1]!.decisionId)).toBe(true);
});

test("a redraw puts a new look on the partner it names and changes nothing else of it", async () => {
  const { core, work, opened } = boot();
  const made = core.partners.add({ name: "企鹅", about: "管邮件和日程" });
  expect(made.ok).toBe(true);
  const id0 = (made as { ok: true; partner: { id: string } }).partner.id;
  const before = core.partners.list().length;
  const r = await design(core, { to: "企鹅", looks: "海盗船船长造型" });
  expect(r.ok).toBe(true);
  expect(opened[0]!.title).toBe("重新画企鹅的样子");
  const brief = opened[0]!.brief;
  expect(brief).toContain("to give their partner 企鹅 a new look");
  expect(brief).toContain('only `name`, exactly "企鹅"');
  // Its own file keeps its name and nothing else: the figure is all that changes.
  expect(await check(core, r.drawing!.taskId, drawDraft(work, { partner: { name: "企鹅" } }))).toContain("It checks out: 企鹅");
  done(core, r.drawing!.taskId);
  await until(() => cards(core).length === 1);
  const card = cards(core)[0]!;
  expect(card.question).toBe("企鹅 的新样子画好了，要换上吗？");
  expect(card.goLabel).toBe("换上");
  expect(card.holdLabel).toBe("先不要");
  expect(card.partnerDraft!.target).toEqual({ id: id0, name: "企鹅" });
  // The card describes the partner as it stands, not what the drawing task wrote.
  expect(card.partnerDraft!.about).toBe("管邮件和日程");
  expect(card.partnerDraft!.figure.slug).toMatch(/^draft-[0-9a-f]{16}$/);
  // Wear it: the same partner, the new figure, nothing else touched and nobody added.
  core.decisions.decide(card.decisionId, "go");
  await until(() => core.partners.get(id0)?.figure !== undefined);
  const after = core.partners.get(id0)!;
  expect(after.name).toBe("企鹅");
  expect(after.about).toBe("管邮件和日程");
  expect(after.figure).toBe("owl");
  expect(core.customFigures.get("owl")?.tint).toBe("none");
  expect(core.partners.list().length).toBe(before);
  // Idempotent: the same Wear it again installs nothing new.
  expect(core.partnerDrafts.add(card.decisionId)).toEqual({ ok: true, partnerId: id0 });
  expect(core.customFigures.list().map((f) => f.slug)).toEqual(["owl"]);
});

test("a redraw never renames its partner, and a full home still gets one", async () => {
  const { core, work } = boot();
  const made = core.partners.add({ name: "企鹅" });
  const id0 = (made as { ok: true; partner: { id: string } }).partner.id;
  const its = core.partners.get(id0)!.figure;
  const { drawing } = await design(core, { to: "企鹅", looks: "海盗船船长造型" });
  // A file that renames it is sent back to the task, never put up.
  expect(await check(core, drawing!.taskId, drawDraft(work, { partner: { name: "海鸥" } }))).toContain("a redraw keeps this partner's name");
  // The cap counts partners: a redraw adds none, so it still starts.
  for (let i = core.partners.list().length; i < PARTNERS_MAX; i++) expect(core.partners.add({ name: `伙伴${i}` }).ok).toBe(true);
  expect((await design(core, { to: "企鹅", looks: "海盗船船长造型" })).ok).toBe(true);
  // A name nobody has is said plainly, with who there is.
  const no = await design(core, { to: "海鸥", looks: "一只海鸥" });
  expect(no.ok).toBe(false);
  expect(no.error).toContain('no partner called "海鸥"');
  expect(no.error).toContain("企鹅");
  // Nothing of the partner moved: same figure as before, same one partner.
  expect(core.partners.get(id0)?.figure).toBe(its);
  expect(core.partners.list().filter((p) => p.name === "企鹅").length).toBe(1);
});

test("a redraw of a partner who is gone puts nothing up again", async () => {
  const { core, work } = boot();
  const made = core.partners.add({ name: "企鹅", about: "管邮件" }) as { ok: true; partner: { id: string } };
  const { drawing } = await design(core, { to: "企鹅", looks: "海盗船船长造型" });
  await check(core, drawing!.taskId, drawDraft(work, { partner: { name: "企鹅" } }));
  done(core, drawing!.taskId);
  await until(() => cards(core).length === 1);
  const card = cards(core)[0]!;
  expect(core.partners.remove(made.partner.id).ok).toBe(true);
  core.decisions.decide(card.decisionId, "go");
  await new Promise((r) => setTimeout(r, 40));
  expect(cards(core).length).toBe(1);
  expect(core.customFigures.list().length).toBe(0);
  expect(core.partners.list().some((p) => p.name === "企鹅")).toBe(false);
});

test("a figure folder's slug: ascii words from its name, else a short hash, never a taken one", () => {
  expect(figureSlugFor("Owl", () => false)).toBe("owl");
  expect(figureSlugFor("Clay Owl", (s) => s === "clay-owl")).toBe("clay-owl-2");
  expect(figureSlugFor("猫头鹰", () => false)).toMatch(/^fig-[0-9a-f]{8}$/);
  expect(figureSlugFor("draft-x", () => false)).toMatch(/^fig-/);
  expect(draftBrief({ asker: "Ducter", looks: "a clay owl", lang: "en" })).toContain("(en)");
});
