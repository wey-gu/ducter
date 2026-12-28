// D835 (research/271 §4.4): the person's contacts as a first-class, read-only source. A name a
// send traces (D832's `named` basis) resolves through the store: one card with that name passes,
// two people of that name is no trace (the card: the partner asks which). Reads only, cached with
// a refresh; writing a contact stays connection_call. Fakes only (a fake MCP contacts server, a
// fixture feed file in a scratch dir; never the real Contacts app).
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import type { Bodies, LogEvent } from "@ducter/protocol";
import type { OwnWordsClaim } from "@ducter/protocol/src/internal.ts";
import { startCore } from "../src/core.ts";
import { createOwnWords, type Person } from "../src/own-words.ts";
import { createContacts, MAC_CONTACTS_FILE, macContactsSource, type Contact, type ContactsSource } from "../src/contacts.ts";
import { fakeMailMcp, fakeOpenConnectorV2, type FakeServer } from "./fake-mcp.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const LINA = "lina.chen@acme.example";
const LINA_WU = "lina.wu@example.org";
const MIA = "mia@old.example";
const SAM = "sam@our-labs.example";

/** A static read-only source over cards in the test (as the Mac feed's file would hold them). */
const cards = (...list: Contact[]): ContactsSource => ({
  id: "test",
  title: "Cards",
  kind: "mac",
  async all() {
    return list;
  },
});

const store = async (list: Contact[]) => {
  const t = tempDir();
  stops.push(t.cleanup);
  const c = createContacts({ dataDir: t.dir, sources: () => [cards(...list)] });
  await c.refresh();
  return c;
};

/** Core with a mail connection and own-words tracing names through `contacts` (D835's seam). */
async function boot(o: { people?: Person[] } = {}) {
  const t = tempDir();
  const srv: FakeServer = fakeMailMcp();
  const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5 });
  stops.push(t.cleanup, () => core.stop(), () => srv.stop());
  core.setPartner({ onTrigger: () => {} });
  const added = await core.connections.add({ url: `${srv.url}/mcp`, name: "Mail" });
  if (!added.ok) throw new Error(`couldn't add: ${JSON.stringify(added)}`);
  const people = o.people ?? [];
  core.ownWords = createOwnWords({ connections: () => core.connections, rules: () => [], people: () => people });
  return { core, srv, id: added.id };
}

const said = (core: ReturnType<typeof startCore>, text: string) => ({ triggers: [core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } }) as LogEvent] });
const reply = { to: LINA, subject: "Re: Friday", body: "好的，周五见" };

test("two Linas: find returns both cards, and a send in the person's own words takes the card", async () => {
  const c = await store([
    { id: "1", name: "Lina Chen", addresses: [LINA] },
    { id: "2", name: "Lina Wu", addresses: [LINA_WU] },
    { id: "3", name: "Sam Park", addresses: [SAM] },
  ]);
  expect(c.find("Lina").map((x) => x.name)).toEqual(["Lina Chen", "Lina Wu"]);
  expect(c.find("Lina Wu")).toHaveLength(1); // the whole name is one person
  expect(c.people()).toEqual([{ address: LINA, name: "Lina Chen" }, { address: LINA_WU, name: "Lina Wu" }, { address: SAM, name: "Sam Park" }]);

  const { core } = await boot();
  core.ownWords = createOwnWords({ connections: () => core.connections, rules: () => [], people: () => [], contacts: () => c.people() });
  const turn = said(core, "给 Lina 发个消息：好的，周五见");
  for (const to of [LINA, LINA_WU])
    expect(await core.ownWords.check({ connection: "Mail", action: "send_email", input: { ...reply, to }, claim: { quote: "给 Lina 发个消息：好的，周五见", recipients: [{ address: to, basis: "named" }] } as OwnWordsClaim }, turn)).toEqual({ ok: false, why: "recipient" });
  // An address their words give outright still passes: it is their own fact, not a guess between two.
  const given = `发到 ${LINA}：好的，周五见`;
  expect((await core.ownWords.check({ connection: "Mail", action: "send_email", input: reply, claim: { quote: given, recipients: [{ address: LINA, basis: "named" }] } as OwnWordsClaim }, { triggers: [core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: given } }) as LogEvent] })).ok).toBe(true);
});

test("one Lina: find returns the one card, and the send in the person's own words passes, named their way", async () => {
  const c = await store([
    { id: "1", name: "Lina Chen", addresses: [LINA] },
    { id: "3", name: "Sam Park", addresses: [SAM] },
  ]);
  expect(c.find("Lina")).toHaveLength(1);
  const { core } = await boot();
  core.ownWords = createOwnWords({ connections: () => core.connections, rules: () => [], people: () => [], contacts: () => c.people() });
  const turn = said(core, "给 Lina 发个消息：好的，周五见");
  expect(await core.ownWords.check({ connection: "Mail", action: "send_email", input: reply, claim: { quote: "给 Lina 发个消息：好的，周五见", recipients: [{ address: LINA, basis: "named" }] } as OwnWordsClaim }, turn)).toEqual({ ok: true, text: "好的，周五见", recipients: [{ address: LINA, basis: "named", name: "Lina" }] });
  // A name nobody's card holds is no trace either: the partner asks, never guesses.
  expect(await core.ownWords.check({ connection: "Mail", action: "send_email", input: { ...reply, to: MIA }, claim: { quote: "给 Mia 发个消息：好的，周五见", recipients: [{ address: MIA, basis: "named" }] } as OwnWordsClaim }, said(core, "给 Mia 发个消息：好的，周五见"))).toEqual({ ok: false, why: "recipient" });
});

test("finds an address, a whole name, one word of it, and nothing that isn't there", async () => {
  const c = await store([{ id: "1", name: "Mia Chen", addresses: [MIA, "mia.chen@new.example"], phones: ["+1 555 0104"], address: "12 Old Lane, Springfield", note: "met at the fair; likes tea" }]);
  expect(c.find(MIA)).toHaveLength(1);
  expect(c.find("mia chen")).toHaveLength(1);
  expect(c.find("Chen")).toHaveLength(1);
  expect(c.find("Mia")).toHaveLength(1);
  expect(c.find("Noah")).toHaveLength(0);
  expect(c.find("")).toHaveLength(0);
  const card = c.find("Mia")[0]!;
  expect(card).toMatchObject({ addresses: [MIA, "mia.chen@new.example"], phones: ["+1 555 0104"], address: "12 Old Lane, Springfield", note: "met at the fair; likes tea" });
});

test("cached: a refresh reads the source, the cache stands on its own across a restart, and a fresh cache isn't read again", async () => {
  const t = tempDir();
  stops.push(t.cleanup);
  let reads = 0;
  const one: Contact[] = [{ id: "1", name: "Lina Chen", addresses: [LINA] }];
  const counting: ContactsSource = { id: "test", title: "Cards", kind: "mac", async all() { reads++; return one; } };
  const first = createContacts({ dataDir: t.dir, sources: () => [counting], now: () => 1_000 });
  await first.refresh();
  expect(reads).toBe(1);
  expect(first.list()).toHaveLength(1);
  await first.refresh(); // an explicit refresh reads again
  expect(reads).toBe(2);

  // A restart (a new store on the same dataDir) reads the cache and nothing else.
  const second = createContacts({ dataDir: t.dir, sources: () => [counting], now: () => 2_000 });
  expect(second.list()).toHaveLength(1);
  expect(reads).toBe(2);
  // Fresh cache: refreshIfStale is a no-op; past the TTL it reads.
  let now = 2_000;
  const third = createContacts({ dataDir: t.dir, sources: () => [counting], now: () => now });
  await third.refreshIfStale();
  expect(reads).toBe(2);
  now += 31 * 60_000;
  await third.refreshIfStale();
  expect(reads).toBe(3);
});

test("Google Contacts through the person's connection: read once through the broker (a logged read), pages followed, never a write", async () => {
  const t = tempDir();
  const APPS = [{ id: "app-contacts", service: "googlecontacts", status: "active", displayName: "wei@work.example", accountLabel: "wei@work.example" }];
  const people = (page: number) => ({
    ...(page === 1 ? { nextPageToken: "p2" } : {}),
    contacts:
      page === 1
        ? [{ resourceName: "people/1", names: [{ displayName: "Lina Chen", givenName: "Lina" }], emailAddresses: [{ value: LINA }], phoneNumbers: [{ value: "+1 555 0101" }] }]
        : [
            { resourceName: "people/2", names: [{ displayName: "Lina Wu", givenName: "Lina" }], emailAddresses: [{ value: LINA_WU }] },
            { resourceName: "people/3", names: [{ displayName: "Mia Chen", givenName: "Mia" }], emailAddresses: [{ value: MIA }, { value: "mia.chen@new.example" }], phoneNumbers: [{ value: "+1 555 0104" }], addresses: [{ formattedValue: "12 Old Lane, Springfield" }], note: "met at the fair; likes tea" },
          ],
  });
  const srv = fakeOpenConnectorV2([{ id: "googlecontacts.list_contacts", operationType: "read", run: (input) => (input && typeof (input as Record<string, unknown>).pageToken === "string" ? people(2) : people(1)) }], undefined, { apps: APPS });
  const mail: FakeServer = fakeMailMcp();
  const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5 });
  stops.push(t.cleanup, () => core.stop(), () => srv.stop(), () => mail.stop());
  core.setPartner({ onTrigger: () => {} });
  const mailAdded = await core.connections.add({ url: `${mail.url}/mcp`, name: "Mail" });
  if (!mailAdded.ok) throw new Error("couldn't add mail");
  const added = await core.connections.add({ url: `${srv.url}/mcp`, name: "OC" });
  if (!added.ok) throw new Error("couldn't add");
  expect(core.contacts!.sources()).toEqual([{ id: `conn:${added.id}`, title: "Google Contacts", kind: "connection", state: "ok" }]);

  await core.contacts!.refresh();
  expect(core.contacts!.find("Lina").map((c) => c.name)).toEqual(["Lina Chen", "Lina Wu"]);
  expect(core.contacts!.find(MIA)).toMatchObject([{ name: "Mia Chen", addresses: [MIA, "mia.chen@new.example"], phones: ["+1 555 0104"], address: "12 Old Lane, Springfield", note: "met at the fair; likes tea" }]);
  // Reads are logged like account reads (the watch stream); nothing ever wrote.
  const calls = core.log.read({ kinds: ["connection_call"], limit: 50 }).map((e) => e.body as Bodies["connection_call"]);
  expect(calls.filter((c) => c.op === "write")).toEqual([]);
  expect(calls.filter((c) => c.action === "googlecontacts.list_contacts" && c.state === "done").length).toBeGreaterThanOrEqual(2); // two pages
  // own-words traces a name through the same store (the core seam, D835).
  core.ownWords = createOwnWords({ connections: () => core.connections, rules: () => [], people: () => [], contacts: () => core.contacts!.people() });
  const turn = { triggers: [core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "回 Lina：好的，周五见" } }) as LogEvent] };
  expect(await core.ownWords.check({ connection: "Mail", action: "send_email", input: reply, claim: { quote: "回 Lina：好的，周五见", recipients: [{ address: LINA, basis: "named" }] } as OwnWordsClaim }, turn)).toEqual({ ok: false, why: "recipient" });
});

test("macOS Contacts through the Mac app's feed file: read from the file, a card's own fields only", async () => {
  const t = tempDir();
  stops.push(t.cleanup);
  const feed = macContactsSource(join(t.dir, "data"));
  expect(await feed.all()).toEqual([]); // no file yet: nothing, never a guess
  feed.replace([{ id: "ab1", name: "Lina Chen", addresses: [LINA], note: "旧同事" }, { id: "ab2", name: "Sam Park", addresses: [SAM] }]);
  expect(readFileSync(join(t.dir, "data", MAC_CONTACTS_FILE), "utf8")).toContain("Lina Chen");
  const c = createContacts({ dataDir: join(t.dir, "data"), sources: () => [feed] });
  await c.refresh();
  expect(c.find("Lina")).toEqual([{ id: "ab1", name: "Lina Chen", addresses: [LINA], note: "旧同事" }]);
  // The feed's own store is only ever read: a card with no name still finds by address.
  expect(c.find(SAM)).toHaveLength(1);
});
