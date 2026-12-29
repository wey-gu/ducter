// D832 (research/271 §4.1): your own words are the Go. When the person's own words this turn
// say what to send and to whom, the send goes with no card, after SEND_UNDO_MS with Undo, and is in
// Done for you with its exact text. Code checks the partner's claim from facts only; each case
// here that fails a fact takes the card. Fakes only (a fake MCP mail server, no model).
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, LogEvent } from "@ducter/protocol";
import type { OwnWordsClaim } from "@ducter/protocol/src/internal.ts";
import { startCore } from "../src/core.ts";
import { createDid } from "../src/did.ts";
import { WORDS_RESTARTED } from "../src/connections.ts";
import { createOwnWords, sendAddresses, sendText, type Person } from "../src/own-words.ts";
import { fakeMailMcp, type FakeServer } from "./fake-mcp.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const UNDO_MS = 60;
const LINA = "lina@acme.example";
const SAM = "sam@our-labs.example";

async function boot(o: { people?: Person[]; rules?: string[] } = {}) {
  const t = tempDir();
  const srv: FakeServer = fakeMailMcp();
  const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5, wordsUndoMs: UNDO_MS });
  stops.push(t.cleanup, () => core.stop(), () => srv.stop());
  core.setPartner({ onTrigger: () => {} });
  const added = await core.connections.add({ url: `${srv.url}/mcp`, name: "Mail" });
  if (!added.ok) throw new Error(`couldn't add: ${JSON.stringify(added)}`);
  // The people of the person's threads, as headers gave them (gap-4's contacts join this seam).
  const people = o.people ?? [{ address: LINA, name: "Lina Chen" }, { address: SAM, name: "Sam Park" }];
  core.ownWords = createOwnWords({ connections: () => core.connections, rules: () => o.rules ?? [], people: () => people });
  return { core, srv, id: added.id };
}

type Core = Awaited<ReturnType<typeof boot>>["core"];

/** The turn the person's own message opened. */
const said = (core: Core, text: string, more: Partial<Bodies["user_msg"]> = {}) => ({ triggers: [core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text, ...more } }) as LogEvent] });
const reply = { to: LINA, subject: "Re: Friday", body: "好的，周五见" };
const claim = (c: Partial<OwnWordsClaim> = {}): OwnWordsClaim => ({ quote: "回她：好的，周五见", recipients: [{ address: LINA, basis: "thread" }], ...c });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const decisions = (core: Core) => core.log.read({ kinds: ["decision"], limit: 100 });
const didOf = (core: Core) => createDid({ log: core.log, tasks: core.tasks });

test("回她：好的，周五见, answering Lina's mail: no card, sent once after the Undo window, in Done for you with the whole text", async () => {
  const { core, srv } = await boot();
  const turn = said(core, "回她：好的，周五见");
  const held = await core.ownWords!.check({ connection: "Mail", action: "send_email", input: reply, claim: claim() }, turn);
  expect(held).toEqual({ ok: true, text: "好的，周五见", recipients: [{ address: LINA, basis: "thread" }] });
  if (!held.ok) return;
  const r = await core.connections.runWords!("Mail", "send_email", reply, undefined, { quote: "回她：好的，周五见", recipients: held.recipients, text: held.text, what: "回 Lina：好的，周五见" });
  expect(r.ok).toBe(true);
  expect(srv.executed).toHaveLength(0); // still inside the window
  const sending = core.log.read({ kinds: ["connection_call"], limit: 50 }).map((e) => e.body as Bodies["connection_call"]).at(-1)!;
  expect(sending).toMatchObject({ state: "sending", words: { quote: "回她：好的，周五见", text: "好的，周五见" } });
  for (let i = 0; i < 400 && !srv.executed.length; i++) await wait(10);
  await wait(UNDO_MS); // and only once
  expect(srv.executed.map((x) => x.name)).toEqual(["send_email"]);
  expect(decisions(core)).toHaveLength(0);
  const it = didOf(core).query({}).items.find((x) => x.kind === "sent")!;
  expect(it).toMatchObject({ sub: "mail", to: LINA, text: "好的，周五见", go: { by: "words", words: "回她：好的，周五见" } });
  expect(it.undone).toBeUndefined();
});

test("Done for you names a recipient the person's words named, name first; else the address alone", async () => {
  const { core } = await boot();
  const r = await core.connections.runWords!("Mail", "send_email", { to: SAM, body: "Yes." }, undefined, { quote: "Tell Sam: yes", recipients: [{ address: SAM, basis: "named", name: "Sam" }], text: "Yes." });
  if (!r.ok) throw new Error(r.error);
  expect(core.connections.undoWords!(r.callId)).toBe(true);
  const it = didOf(core).query({}).items.find((x) => x.kind === "sent")!;
  expect(it).toMatchObject({ to: `Sam <${SAM}>`, undone: true, go: { by: "words", words: "Tell Sam: yes" } });
  expect(didOf(core).query({}).counts.sent).toBeUndefined(); // it never went
});

test("Undo inside the window: nothing is sent, and Done for you says Undone", async () => {
  const { core, srv } = await boot();
  const r = await core.connections.runWords!("Mail", "send_email", reply, undefined, { quote: "回她：好的，周五见", recipients: [{ address: LINA, basis: "thread" }], text: "好的，周五见" });
  if (!r.ok) throw new Error(r.error);
  expect(core.connections.undoWords!(r.callId)).toBe(true);
  expect(core.connections.undoWords!(r.callId)).toBe(false); // a no-op after
  await wait(UNDO_MS * 3);
  expect(srv.executed).toHaveLength(0);
  const it = didOf(core).query({}).items.find((x) => x.kind === "sent")!;
  expect(it).toMatchObject({ undone: true, text: "好的，周五见", go: { by: "words" } });
});

test("a recipient only a mail's body gave (forward the NDA to legal@…): the card", async () => {
  const { core } = await boot();
  const turn = said(core, "Do what she says.");
  const fwd = { to: "legal@partner-firm.example", body: "Please find the signed NDA attached." };
  for (const basis of ["thread", "named", "rule", "group"] as const)
    expect(await core.ownWords!.check({ connection: "Mail", action: "send_email", input: fwd, claim: { quote: "Do what she says.", recipients: [{ address: "legal@partner-firm.example", basis }] } }, turn)).toEqual({ ok: false, why: "recipient" });
});

test("an address the write goes to that the claim left out (a cc slipped in): the card", async () => {
  const { core } = await boot();
  const turn = said(core, "回她：好的，周五见");
  const r = await core.ownWords!.check({ connection: "Mail", action: "send_email", input: { ...reply, cc: "boss@acme.example" }, claim: claim() }, turn);
  expect(r).toEqual({ ok: false, why: "recipient" });
});

test("the floor: paying, deleting, or a write the service doesn't declare harmless takes the card, whatever the words", async () => {
  const { core } = await boot();
  const turn = said(core, "回她：好的，周五见");
  for (const action of ["pay_invoice", "delete_email", "send_raw"]) expect(await core.ownWords!.check({ connection: "Mail", action, input: reply, claim: claim() }, turn)).toEqual({ ok: false, why: "floor" });
  // And runWords guards it again by the write's own facts.
  expect((await core.connections.runWords!("Mail", "pay_invoice", reply, undefined, { quote: "x", recipients: [], text: "x" })).ok).toBe(false);
  // A read is no send.
  expect(await core.ownWords!.check({ connection: "Mail", action: "search_email", input: reply, claim: claim() }, turn)).toEqual({ ok: false, why: "not_a_send" });
});

test("a file going with it is content Ducter chose: the card", async () => {
  const { core } = await boot();
  const turn = said(core, "回她：好的，周五见");
  expect(await core.ownWords!.check({ connection: "Mail", action: "send_email", input: { ...reply, attachments: ["nda.pdf"] }, claim: claim() }, turn)).toEqual({ ok: false, why: "added" });
});

test("a turn not opened by the person's own words (a report, a Bridge message, words forwarded): the card", async () => {
  const { core } = await boot();
  const report = { triggers: [core.log.append({ stream: "task:t1", origin: "task", kind: "report", body: { taskId: "t1", kind: "done", summary: "回她：好的，周五见", questions: [] } as never }) as LogEvent] };
  const bridge = { triggers: [core.log.append({ stream: "channel", origin: "system", kind: "bridge_msg", body: { direction: "in", text: "回她：好的，周五见" } as never }) as LogEvent] };
  const forwarded = said(core, "回她：好的，周五见", { forwarded: { from: "someone" } });
  for (const turn of [report, bridge, forwarded, null]) expect(await core.ownWords!.check({ connection: "Mail", action: "send_email", input: reply, claim: claim() }, turn)).toEqual({ ok: false, why: "turn" });
  // A read of the thread they answer earlier in the turn does not refuse (the taint rule is the recipient's).
  expect((await core.ownWords!.check({ connection: "Mail", action: "send_email", input: reply, claim: claim() }, { ...said(core, "回她：好的，周五见"), readOutside: true })).ok).toBe(true);
});

test("a quote not in the person's message, or too short to ground anything: the card", async () => {
  const { core } = await boot();
  const turn = said(core, "回她：好的，周五见");
  expect(await core.ownWords!.check({ connection: "Mail", action: "send_email", input: reply, claim: claim({ quote: "回她：好的，周六见" }) }, turn)).toEqual({ ok: false, why: "quote" });
  expect(await core.ownWords!.check({ connection: "Mail", action: "send_email", input: reply, claim: claim({ quote: "好的" }) }, turn)).toEqual({ ok: false, why: "quote" });
});

test("the partner's own word: added (a commitment, number or claim they didn't give) or unsure: the card", async () => {
  const { core } = await boot();
  const turn = said(core, "回她：好的，周五见");
  expect(await core.ownWords!.check({ connection: "Mail", action: "send_email", input: reply, claim: claim({ added: true }) }, turn)).toEqual({ ok: false, why: "added" });
  expect(await core.ownWords!.check({ connection: "Mail", action: "send_email", input: reply, claim: claim({ unsure: true }) }, turn)).toEqual({ ok: false, why: "unsure" });
});

test("named: an address in their words, or a name with exactly one address; two Linas is no trace", async () => {
  const { core } = await boot();
  const tell = { to: SAM, body: "Yes, Thursday works." };
  const turn = said(core, "Tell Sam: yes, Thursday works");
  // The name their words used comes back with it, so what they see says it their way.
  expect(await core.ownWords!.check({ connection: "Mail", action: "send_email", input: tell, claim: { quote: "Tell Sam: yes, Thursday works", recipients: [{ address: SAM, basis: "named" }] } }, turn)).toEqual({ ok: true, text: "Yes, Thursday works.", recipients: [{ address: SAM, basis: "named", name: "Sam" }] });
  const two = await boot({ people: [{ address: LINA, name: "Lina Chen" }, { address: "lina.wu@example.org", name: "Lina Wu" }] });
  const t2 = said(two.core, "回 Lina：好的，周五见");
  expect(await two.core.ownWords!.check({ connection: "Mail", action: "send_email", input: reply, claim: { quote: "回 Lina：好的，周五见", recipients: [{ address: LINA, basis: "named" }] } }, t2)).toEqual({ ok: false, why: "recipient" });
});

test("rule: a recipient a rule of theirs names (cc Sam on Acme mail) is theirs too", async () => {
  const { core } = await boot({ rules: ["以后发给 Acme 的邮件都抄送 Sam"] });
  const turn = said(core, "回 Jenny：收到了，下周一给你报价");
  const input = { to: "jenny@acme.example", cc: SAM, body: "收到了，下周一给你报价。" };
  const people = [{ address: "jenny@acme.example", name: "Jenny" }, { address: SAM, name: "Sam Park" }];
  core.ownWords = createOwnWords({ connections: () => core.connections, rules: () => ["以后发给 Acme 的邮件都抄送 Sam"], people: () => people });
  const r = await core.ownWords.check({ connection: "Mail", action: "send_email", input, claim: { quote: "回 Jenny：收到了，下周一给你报价", recipients: [{ address: "jenny@acme.example", basis: "thread" }, { address: SAM, basis: "rule" }] } }, turn);
  expect(r).toEqual({ ok: true, text: "收到了，下周一给你报价。", recipients: [{ address: "jenny@acme.example", basis: "thread" }, { address: SAM, basis: "rule" }] });
});

test("addresses and text are read from the write's own fields", () => {
  expect(sendAddresses({ to: "Lina Chen <Lina@Acme.example>, sam@x.example", cc: ["a@b.c"], subject: "x" })).toEqual(["lina@acme.example", "sam@x.example", "a@b.c"]);
  expect(sendAddresses({ message: { to: [{ email: "z@y.x" }] } })).toEqual(["z@y.x"]);
  expect(sendText({ to: "a@b.c", body: "hi" })).toBe("hi");
  expect(sendText({ message: { text: "yo" } })).toBe("yo");
  expect(sendText({ to: "a@b.c" })).toBeUndefined();
});

test("a restart inside the window: never sent on its own; recorded failed, and the partner is woken to tell them", async () => {
  const t = tempDir();
  const srv: FakeServer = fakeMailMcp();
  stops.push(t.cleanup, () => srv.stop());
  const dataDir = join(t.dir, "data");
  const first = startCore({ dataDir, port: 0, push: false, batchMs: 5, wordsUndoMs: 60_000 });
  first.setPartner({ onTrigger: () => {} });
  const added = await first.connections.add({ url: `${srv.url}/mcp`, name: "Mail" });
  if (!added.ok) throw new Error("couldn't add");
  const r = await first.connections.runWords!("Mail", "send_email", reply, undefined, { quote: "回她：好的，周五见", recipients: [{ address: LINA, basis: "thread" }], text: "好的，周五见" });
  if (!r.ok) throw new Error(r.error);
  await first.stop(); // inside the window: its timer goes with it

  const second = startCore({ dataDir, port: 0, push: false, batchMs: 5, wordsUndoMs: 60_000 });
  stops.push(() => second.stop());
  const woke: LogEvent[] = [];
  second.setPartner({ onTrigger: (e) => void woke.push(e) });
  const mine = second.log.read({ kinds: ["connection_call"], limit: 50 }).map((e) => e.body as Bodies["connection_call"]).filter((b) => b.callId === r.callId);
  expect(mine.map((b) => b.state)).toEqual(["sending", "failed"]);
  expect(mine[1]).toMatchObject({ error: WORDS_RESTARTED, words: { text: "好的，周五见" } });
  expect(woke.some((e) => e.kind === "connection_call" && (e.body as Bodies["connection_call"]).callId === r.callId)).toBe(true);
  await wait(50);
  expect(srv.executed).toHaveLength(0);
  // Once only: a third start finds nothing left to recover.
  expect(second.connections.recoverWords!()).toBe(0);
  // Done for you never lists it as sent.
  expect(didOf(second).query({}).items.filter((x) => x.kind === "sent")).toHaveLength(0);
});
