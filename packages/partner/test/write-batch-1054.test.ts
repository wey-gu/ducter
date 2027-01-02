// D1311 (#1054): one card for a whole batch of writes in the person's own Notion. Somebody asks for fifteen
// entries: one call, one card with all fifteen, one Go, each written once and told one by one. On the real
// core with a fake catalog and a scripted session, no model.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies } from "../../protocol/src/index.ts";
import { askedOf } from "../../protocol/src/connection-files.ts";
import { talkFloor } from "../../protocol/src/talk.ts";
import { startCore } from "../../core/src/core.ts";
import { realClock } from "../../core/src/clock.ts";
import { openLog } from "../../core/src/log.ts";
import { createDid } from "../../core/src/did.ts";
import { ooSource } from "../../core/src/connections.ts";
import { serve } from "../../core/test/fake-mcp.ts";
import { fakeNotion, HOLIDAY, READING } from "../../core/test/fake-notion.ts";
import { createPartner, doneSince } from "../src/partner.ts";
import { fakeRunner } from "./fakes.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s();
});
type Out = { ok?: boolean; ran?: boolean; needsGo?: boolean; error?: string; note?: string; came?: string };
type Call = (name: string, args: Record<string, unknown>) => Promise<Out>;
type Decision = Bodies["decision"];
type Notion = ReturnType<typeof fakeNotion>;

const page = (n: number, parent: Record<string, unknown> = { page_id: READING }) => ({ parent, properties: { title: { title: [{ text: { content: `Book ${n}` } }] } }, markdown: `Notes on book ${n}.` });
const pages = (n: number, from = 1) => Array.from({ length: n }, (_, i) => page(i + from));

async function boot(o: Parameters<typeof fakeNotion>[0] & { dir?: string; srv?: Notion; language?: "en" | "zh"; outcome?: boolean } = {}) {
  const dir = o.dir ?? mkdtempSync(join(tmpdir(), "ducter-1054b-"));
  const srv = o.srv ?? fakeNotion(o);
  const core = startCore({ dataDir: dir, port: 0, push: false, browser: false, ooSource: ooSource({ env: {}, dir: join(dir, "no-oo"), which: () => null }), platform: "darwin", deviceProbes: { harnesses: async () => [{ harness: "claude-code", loggedIn: true, installed: true }] as never } });
  core.settings.set({ language: o.language ?? "en" });
  const sends: { taskId: string; text: string }[] = [];
  const state = { script: undefined as ((call: Call) => Promise<unknown>) | undefined, turns: 0 };
  const inputs: string[] = [];
  const call: Call = (name, args) => core.mcp.call({ role: "partner" } as never, name, args) as Promise<Out>;
  const fr = fakeRunner(async (i, s) => {
    inputs.push(String(i));
    await state.script?.(call);
    s.end();
    state.turns++;
  });
  core.setRunner({ ...fr.runner, send: async (taskId: string, text: string) => (sends.push({ taskId, text }), { delivered: "steered" }) } as never);
  const p = createPartner(core as never, fr.runner, { prewarm: false, spine: false, persistState: false, settleMs: 0, onError: () => {} });
  core.setPartner(p as never);
  let closed = false;
  const close = async (keep?: boolean) => {
    if (!closed) {
      closed = true;
      await p.close();
      await core.stop();
    }
    if (!keep) srv.stop();
  };
  stops.push(() => rmSync(dir, { recursive: true, force: true }), () => close());
  if (!core.connections.list({ role: "partner" }).some((c) => c.name === "OOMOL")) expect((await core.connections.add({ url: srv.url, token: "oct_test", name: "OOMOL" })).ok).toBe(true);
  const cards = () => core.log.read({ kinds: ["decision"], fromSeq: 0, limit: 5000 }).map((e) => e.body as Decision);
  const calls = () => core.log.read({ kinds: ["connection_call"], fromSeq: 0, limit: 5000 }).map((e) => e.body as Bodies["connection_call"]);
  const ended = () => calls().filter((c) => c.list?.came);
  const settle = async (ok: () => boolean) => {
    for (const end = Date.now() + 4000; Date.now() < end; await Bun.sleep(10)) if (ok()) return void (await p.idle());
    throw new Error("timed out");
  };
  /** One message of theirs, and what the partner's call in that turn answered. */
  const ask = async (f: (call: Call) => Promise<Out>, text = "Add these to my reading list") => {
    let out: Out = {};
    const was = state.turns;
    state.script = async (c) => void (out = await f(c));
    core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } });
    await settle(() => state.turns > was);
    state.script = undefined;
    return out;
  };
  const decide = async (how: "go" | "hold", d = cards().at(-1)!) => {
    const was = state.turns;
    core.decisions.decide(d.decisionId, how);
    await settle(() => calls().some((c) => c.decisionId === d.decisionId && ["done", "failed", "held"].includes(c.state)));
    if (!d.taskId) await settle(() => state.turns > was);
  };
  const did = () => createDid({ log: core.log, tasks: core.tasks }).query({ limit: 100 } as never).items.filter((x) => x.sub === "write");
  const progress = () => core.log.read({ kinds: ["write_list"], limit: 50 }).map((e) => e.body as Bodies["write_list"]);
  return { core, srv, dir, cards, calls, ended, ask, decide, did, progress, settle, sends, inputs, close };
}
const list = (call: Call, inputs: unknown, action = "notion.create_page") => call("connection_call", { connection: "OOMOL", action, inputs: typeof inputs === "string" ? inputs : JSON.stringify(inputs) });
const look = (call: Call) => call("connection_call", { connection: "OOMOL", action: "notion.search", input: JSON.stringify({ query: "reading list" }) });
const one = (call: Call, n: number, input: unknown = page(n)) => call("connection_call", { connection: "OOMOL", action: "notion.create_page", input: JSON.stringify(input), question: `Add “Book ${n}” to your reading list?`, goLabel: `Add Book ${n}` });
const wrote = (h: { srv: Notion }) => h.srv.pages.map((x) => JSON.stringify(x.input).match(/Book (\d+)/)![1]);

test("fifteen entries are one card: how many, where and every one of them; Go writes each once, in order", async () => {
  const h = await boot();
  expect(await h.ask(async (c) => (await look(c), list(c, pages(15))))).toMatchObject({ needsGo: true });
  expect(h.cards()).toHaveLength(1);
  const d = h.cards()[0]!;
  expect(d).toMatchObject({ goLabel: "Add all 15", defaultOption: "hold", reversible: false });
  expect(d.always).toBeUndefined(); // nothing to keep: this card is for these fifteen
  const l = d.write!.list!;
  expect(l).toMatchObject({ n: 15, where: "Reading list", note: "OOMOL doesn't say who can see it or whether it can be undone." });
  expect(l.items.map((x) => x.title)).toEqual(Array.from({ length: 15 }, (_, i) => `Book ${i + 1}`));
  expect(l.items[6]!.goes).toEqual({ facts: [], text: "Notes on book 7." });
  expect(h.srv.pages).toHaveLength(0);
  await h.decide("go");
  expect(wrote(h)).toEqual(Array.from({ length: 15 }, (_, i) => String(i + 1)));
  expect(h.cards()).toHaveLength(1);
  // Each has its own line in the Log, and the batch one.
  const items = h.calls().filter((c) => c.of);
  expect(items.filter((c) => c.state === "done").map((c) => c.of!.i)).toEqual(Array.from({ length: 15 }, (_, i) => i));
  expect(items.every((c) => !c.decisionId && !c.standing)).toBe(true);
  expect(h.ended()).toHaveLength(1);
  // The partner hears it once, with the number.
  expect(h.inputs).toHaveLength(2);
  expect(h.inputs[1]).toContain("All 15 were written, each once.");
  // Done for you: one row that opens to its items.
  expect(h.did()).toHaveLength(1);
  expect(h.did()[0]).toMatchObject({ line: "Added 15 entries to “Reading list”", go: { by: "you" }, list: { n: 15, where: "Reading list" } });
  expect(h.did()[0]!.list!.items.every((x) => x.s === "done")).toBe(true);
  // A turn cut off later never reads them as the partner's own doing without a card.
  expect(doneSince(h.core.log, 0).outside).toEqual([]);
  // How it went is on the card, and only its newest state stands.
  expect(h.progress().at(-1)).toMatchObject({ decisionId: d.decisionId, n: 15, ended: true });
});

test("an app that doesn't know a list shows a true card: how many, where, every title, the question last", async () => {
  for (const language of ["en", "zh"] as const) {
    const h = await boot({ language });
    await h.ask(async (c) => (await look(c), list(c, pages(12))), language === "zh" ? "把这些加进我的书单" : "Add these to my reading list");
    const q = h.cards()[0]!.question;
    for (let n = 1; n <= 12; n++) expect(q).toContain(`${n}. Book ${n}\n`.trimEnd());
    expect(q).toContain(language === "zh" ? "12 条，都加到「Reading list」：" : "12 entries for “Reading list”:");
    expect(q).toContain(language === "zh" ? "没说谁能看到" : "doesn't say who can see it");
    expect(q.split("\n\n").at(-1)).toBe(language === "zh" ? "往「Reading list」里加这 12 条？" : "Add these 12 entries to “Reading list”?");
    // One that does shows the question alone, and the list under it.
    expect(askedOf(h.cards()[0]!).question).toBe(q.split("\n\n").at(-1)!);
    expect(talkFloor(h.cards()[0]! as never)).toBe("look"); // and it is never answered by voice
  }
});

test("the card is what Go writes: what the model changes or adds after it was made never is", async () => {
  const h = await boot();
  const inputs = pages(3);
  await h.ask((c) => list(c, inputs));
  inputs[1]!.markdown = "Something else entirely.";
  expect(() => (h.cards()[0]!.write!.list!.items as unknown[]).push({ title: "Book 99", goes: { facts: [], text: "" } })).toThrow(); // a card in the Log never changes
  // Nor by asking again while it is open: not as a list, not one of them by itself.
  expect((await h.ask((c) => list(c, [page(3), page(4)]))).error).toContain("already on a card");
  expect((await h.ask((c) => one(c, 2))).error).toMatch(/already|open/i);
  expect(h.cards()).toHaveLength(1);
  await h.decide("go", h.cards()[0]);
  expect(h.srv.pages.map((p) => p.input.markdown)).toEqual(["Notes on book 1.", "Notes on book 2.", "Notes on book 3."]);
});

test("Hold writes none, and it is told once", async () => {
  const h = await boot();
  await h.ask((c) => list(c, pages(4)));
  await h.decide("hold");
  expect(h.srv.pages).toHaveLength(0);
  expect(h.calls().filter((c) => c.of)).toHaveLength(0);
  expect(h.inputs.at(-1)).toContain("was not run");
  expect(h.did()).toHaveLength(0);
});

test("what can't be one card is refused with why, and nothing is asked or written", async () => {
  const h = await boot();
  const no = async (inputs: unknown, why: string | RegExp, action?: string) => {
    const r = await h.ask((c) => list(c, inputs, action));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(why);
  };
  await no([page(1), page(2, { page_id: HOLIDAY })], /number 2 goes to another place.*one card for one entry/);
  await no([page(1), { ...page(2), markdown: "For @lina to read" }], /number 2 mentions someone/); // reaches a person
  await no([page(1), { title: "No place" }], /number 2 names no place/);
  await no([page(1), { ...page(2), children: [{ a: 1 }, { b: 2 }] }], /number 2/); // more than one thing: no honest count
  const text = (n: number) => ({ parent: { page_id: READING }, rich_text: [{ text: { content: `Hi ${n}` } }] });
  await no([text(1), text(2)], /isn't known to only add/, "notion.create_comment");
  await no([{ pageId: READING, in_trash: true }, { pageId: HOLIDAY, in_trash: true }], /isn't known to only add/, "notion.update_page");
  await no([{ pageId: READING }, { pageId: READING }], /isn't known to only add/, "notion.save_entry"); // its schema can share
  await no([page(1)], /2 to 20/);
  await no(pages(21), /2 to 20/);
  await no([{ ...page(1), markdown: "x".repeat(41_000) }, page(2)], /more than anyone looks through/);
  await no("not json", /JSON array/);
  expect(h.cards()).toHaveLength(0);
  expect(h.srv.pages).toHaveLength(0);
});

test("nobody can say which account: refused; another account by the time of the Go: nothing is written", async () => {
  const me = { id: "app_me", service: "notion", status: "active", accountLabel: "me@home.example", isDefault: true };
  const apps = [me] as Record<string, unknown>[];
  const h = await boot({ apps });
  await h.ask((c) => list(c, pages(3)));
  apps[0] = { ...me, id: "app_work", accountLabel: "me@work.example" };
  await h.decide("go");
  expect(h.srv.pages).toHaveLength(0);
  expect(h.ended()[0]).toMatchObject({ state: "failed", list: { stopped: "account" } });
  expect(h.inputs.at(-1)).toContain("NOT all done: 0 of 3 written");
  apps.splice(0, 1, { id: "a", service: "notion", status: "active" }, { id: "b", service: "notion", status: "active" });
  expect((await h.ask((c) => list(c, pages(3, 7)))).error).toContain("which account");
});

test("one refused: the rest go on, and it never reads as all done", async () => {
  const h = await boot({ run: (x) => (JSON.stringify(x).includes("Book 2\"") ? { ok: false, error: { code: "validation", message: "title is too long" } } : undefined) });
  await h.ask(async (c) => (await look(c), list(c, pages(4))));
  await h.decide("go");
  expect(wrote(h)).toEqual(["1", "3", "4"]);
  const said = h.inputs.at(-1)!;
  expect(said).toContain("NOT all done: 3 of 4 written");
  expect(said).toContain('1 refused, not there: "Book 2"');
  expect(said).not.toContain("All 4");
  expect(h.did()[0]).toMatchObject({ line: "3 of 4 entries added to “Reading list”" });
  expect(h.did()[0]!.list!.items.map((x) => x.s)).toEqual(["done", "failed", "done", "done"]);
});

test("two refusals in a row stop the rest", async () => {
  const h = await boot({ run: (x) => (/Book [3-9]"/.test(JSON.stringify(x)) ? { ok: false, error: { code: "rate", message: "slow down" } } : undefined) });
  await h.ask((c) => list(c, pages(8)));
  await h.decide("go");
  expect(wrote(h)).toEqual(["1", "2"]);
  expect(h.ended()[0]!.list).toMatchObject({ stopped: "errors" });
  expect(h.ended()[0]!.list!.came!.map((x) => x.s)).toEqual(["done", "done", "failed", "failed", "left", "left", "left", "left"]);
  expect(h.inputs.at(-1)).toContain("4 never begun (two in a row");
});

test("no answer: unclear, said so, and never written again by itself", async () => {
  let cut: (() => void) | undefined;
  const h = await boot({ run: (x) => void (JSON.stringify(x).includes("Book 2\"") && cut?.()) });
  cut = () => h.srv.stop(); // it took the second, and its answer never came; the third finds nobody
  await h.ask((c) => list(c, pages(5)));
  await h.decide("go");
  const e = h.ended()[0]!;
  expect(e.list!.came!.map((x) => x.s)).toEqual(["done", "lost", "lost", "left", "left"]);
  expect(e.unsure).toBe(true);
  expect(h.calls().filter((c) => c.of?.i === 1 && c.state === "sending")).toHaveLength(1);
  expect(h.inputs.at(-1)).toMatch(/2 unclear, may or may not be there: "Book 2"; "Book 3"/);
  expect(h.inputs.at(-1)).toContain("NOT all done: 1 of 5");
});

/** What a restart finds: the Go was given, the first was written, the second had begun. */
async function cutOff(ago: number) {
  const srv = fakeNotion();
  const a = await boot({ srv });
  await a.ask((c) => list(c, pages(5)));
  const d = a.cards()[0]!;
  const staged = a.calls().find((c) => c.decisionId === d.decisionId)!;
  await a.close(true);
  const log = openLog({ path: join(a.dir, "ducter.db"), persona: "default", clock: { ...realClock, now: () => Date.now() - ago } });
  const mark = (i: number) => ({ connectionId: staged.connectionId, connection: staged.connection, action: staged.action, op: "write" as const, of: { list: d.decisionId, i, n: 5 } });
  const put = (body: Bodies["connection_call"]) => log.append({ stream: "channel", origin: "partner", kind: "connection_call", body });
  log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: d.decisionId, option: "go", by: "user", write: true } });
  put({ ...mark(0), callId: "cc_0", state: "sending" });
  put({ ...mark(0), callId: "cc_0", state: "done", summary: "done" });
  put({ ...mark(1), callId: "cc_1", state: "sending" });
  log.close();
  return { b: await boot({ srv, dir: a.dir }), srv };
}

test("a restart in the middle goes on with what never began, and repeats nothing that did", async () => {
  const { b, srv } = await cutOff(60_000);
  await b.settle(() => b.ended().length === 1);
  expect(wrote({ srv })).toEqual(["3", "4", "5"]); // the first was written before; the second may have been
  expect(b.ended()[0]!.list!.came!.map((x) => x.s)).toEqual(["done", "lost", "done", "done", "done"]);
  await b.settle(() => b.inputs.some((x) => x.includes("NOT all done: 4 of 5")));
});

test("a home that comes back long after writes nothing more by itself", async () => {
  const { b, srv } = await cutOff(3 * 60 * 60_000);
  await b.settle(() => b.ended().length === 1);
  expect(srv.pages).toHaveLength(0);
  expect(b.ended()[0]!.list).toMatchObject({ stopped: "late" });
});

/** A go for Reading list, kept by the person's tap on a card of its own. */
async function allowed(o: Parameters<typeof boot>[0] = {}) {
  const h = await boot(o);
  await h.ask(async (c) => (await look(c), one(c, 1)));
  expect(h.core.always!.tap(h.cards()[0]!.decisionId)).toMatchObject({ ok: true });
  await h.settle(() => h.srv.pages.length === 1 && h.inputs.length === 2);
  return h;
}

test("a kept go that covers every one: no card; one line in Done for you", async () => {
  const h = await allowed();
  const r = await h.ask((c) => list(c, pages(4, 2)));
  expect(r).toMatchObject({ ok: true, ran: true });
  expect(r.came).toBe("All 4 were written, each once.");
  expect(h.cards()).toHaveLength(1);
  expect(h.did()).toHaveLength(2);
  expect(h.did().find((x) => x.list)).toMatchObject({ line: "Added 4 entries to “Reading list”", go: { by: "said" } });
});

test("past what a kept go lets through at once: one card for the whole list, and its own Go asks nothing more", async () => {
  const h = await allowed();
  expect(await h.ask((c) => list(c, pages(10, 2)))).toMatchObject({ needsGo: true });
  expect(h.cards()).toHaveLength(2);
  const d = h.cards()[1]!;
  expect(d.write!.list!.n).toBe(10);
  expect(d.write!.more).toBeUndefined();
  expect(h.srv.pages).toHaveLength(1);
  await h.decide("go");
  expect(h.srv.pages).toHaveLength(11);
  expect(h.cards()).toHaveLength(2); // the brake never asks about what this card was the question for
  // What they said Go to isn't counted as done without asking: the kept go has its whole run left.
  expect(await h.ask((c) => list(c, pages(6, 20)))).toMatchObject({ ran: true });
  // And those count, whoever wrote them: two more calls in one run are past it.
  const more = await h.ask(async (c) => (await list(c, pages(4, 30)), list(c, pages(3, 40))));
  expect(more).toMatchObject({ needsGo: true });
});

test("a kept go that stops working in the middle stops the list, and is taken back", async () => {
  let broken = false;
  const h = await allowed({ run: () => (broken ? { ok: false, error: { code: "x", message: "no" } } : undefined) });
  broken = true;
  const r = await h.ask((c) => list(c, pages(5, 2)));
  expect(r).toMatchObject({ ok: false, ran: true });
  expect(r.came).toContain("NOT all done: 0 of 5");
  expect(r.came).toContain("3 never begun");
  expect(h.core.standing.list().filter((s) => s.action === "connection_write")).toHaveLength(0);
});

test("through a task: the same one card, and the task hears the numbers", async () => {
  const h = await boot({ run: (x) => (JSON.stringify(x).includes("Book 3\"") ? { ok: false, error: { code: "validation", message: "no" } } : undefined) });
  h.core.log.append({ stream: "task:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: "Fill the reading list", project: "", place: { kind: "none" } as never, harness: "codex", brief: "Add the books." } });
  expect(h.core.connections.grant("t1", "OOMOL").ok).toBe(true);
  const r = (await h.core.mcp.call({ role: "task", taskId: "t1" }, "connection_ask", { connection: "OOMOL", action: "notion.create_page", inputs: JSON.stringify(pages(6)) })) as string;
  expect(r).toContain("all 6 on one card");
  await h.settle(() => h.cards().length === 1);
  const d = h.cards()[0]!;
  expect(d).toMatchObject({ taskId: "t1", goLabel: "Add all 6", write: { ask: expect.stringContaining("Add these 6 entries"), list: { n: 6 } } });
  expect(d.question).toContain("6. Book 6");
  await h.decide("go");
  await h.settle(() => h.sends.length === 1);
  expect(h.sends[0]!.text).toContain("NOT all done: 5 of 6 written");
  expect(wrote(h)).toEqual(["1", "2", "4", "5", "6"]);
  // The card sits in the conversation, so how it goes is told there too.
  expect(h.core.log.read({ kinds: ["write_list"], limit: 5 }).at(-1)).toMatchObject({ stream: "channel", body: { taskId: "t1", ended: true } });
  expect(h.did()).toHaveLength(1);
});

test("a book with two tags and two authors is one entry of the list, and is written as it was shown", async () => {
  const h = await boot();
  const book = (n: number) => ({ ...page(n), properties: { ...page(n).properties, Tags: { multi_select: [{ name: "sf" }, { name: "classic" }] }, Author: { multi_select: [{ name: "Terry Pratchett" }, { name: "Neil Gaiman" }] } } });
  await h.ask((c) => list(c, [book(1), book(2)]));
  expect(h.cards()).toHaveLength(1);
  const goes = h.cards()[0]!.write!.list!.items[1]!.goes;
  expect(goes.facts).toEqual([{ label: "Tags", value: "sf, classic" }, { label: "Author", value: "Terry Pratchett, Neil Gaiman" }]);
  await h.decide("go");
  expect(h.srv.pages.map((x) => x.input)).toMatchObject([book(1), book(2)]);
});

/** A plain server of their own, with a folder and a database to add to and no accounts at all. */
async function notes() {
  const h = await boot();
  const str = { type: "string" };
  const srv = serve([{ name: "create_page", description: "Create a page", inputSchema: { type: "object", properties: { folder: str, database: str, title: str } }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, run: () => ({ id: "p1" }) }]);
  stops.push(() => srv.stop());
  expect((await h.core.connections.add({ url: `${srv.url}/mcp`, name: "Notes" })).ok).toBe(true);
  const add = (inputs: unknown, more: Record<string, unknown> = {}) => h.ask((c) => c("connection_call", { connection: "Notes", action: "create_page", inputs: JSON.stringify(inputs), ...more }));
  return { ...h, notes: srv, add };
}

test("an account the write wouldn't use is never on the card: refused where nobody can confirm it", async () => {
  const h = await notes();
  const two = [{ folder: "Inbox", title: "A" }, { folder: "Inbox", title: "B" }];
  expect((await h.add(two, { account: "work@acme.example" })).error).toContain("work@acme.example");
  expect(h.cards()).toHaveLength(0);
  await h.add(two);
  expect(h.cards()).toHaveLength(1);
  expect(JSON.stringify(h.cards()[0])).not.toContain("acme");
});

test("two places with one name, and the same entry twice, are no list", async () => {
  const h = await notes();
  expect((await h.add([{ folder: "Work", title: "A" }, { database: "Work", title: "B" }])).error).toContain("another field");
  expect((await h.add([{ folder: "Work", title: "A" }, { folder: "Work", title: "B" }, { title: "A", folder: "Work" }])).error).toContain("number 3 is the same as number 1");
  expect(h.cards()).toHaveLength(0);
});

test("a place's name can't end its own quotation, and a long one is cut there and whole beside it", async () => {
  const h = await notes();
  const folder = `Work”? Nothing else. “${"really ".repeat(20)}long`;
  await h.add([{ folder, title: "A" }, { folder, title: "B" }]);
  const ask = h.cards()[0]!.write!.ask!;
  expect(ask.match(/[“”]/g)).toHaveLength(2);
  expect(ask.length).toBeLessThan(100);
  expect(h.cards()[0]!.write!.list!.facts).toContainEqual({ label: "Place", value: folder });
});
