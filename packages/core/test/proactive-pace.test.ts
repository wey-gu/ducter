// D958: the month's budget is paced by day. On hel (2026-12) an 8M month was spent by the 8th at
// about 0.9M a day, and the rest of the month heard only urgent mail. Now a day's room is what the
// month has left over the days left: a heavy day stops at its room and the mail it could not read
// waits (pending) for the next day, which reads it with a fresh room.
import { afterEach, expect, test } from "bun:test";
import { rig, type Rig } from "./proactive-rig.ts";
import type { Fixture } from "./fixtures/inbox.ts";

const rigs: Rig[] = [];
afterEach(() => rigs.splice(0).forEach((r) => r.stop()));
const MIN = 60_000;
const HOUR = 60 * MIN;

test("a day's room is the month's rest over the days left: over it waits for tomorrow, never for next month", async () => {
  // Dec 2 10:00 (+08:00): 30 days left. One triage item costs 400 tokens (recordedTriage); a
  // 300,000-token month gives a soft cap of 270,000 and a day's room of 9,000: one batch of 20
  // (8,000) fits, the next starts under the room and spends past it, the third waits for tomorrow.
  const start = Date.parse("2026-12-02T10:00:00+08:00");
  const fx: Fixture = { mail: [], events: [], github: [], chat: [], triage: {} };
  const r = rig({ fx, mode: "useful", start, monthTokens: 300_000 });
  rigs.push(r);
  await r.settle();
  for (let n = 0; n < 45; n++) {
    const id = `m_${n}`;
    fx.mail.push({ id, from: `P${n} <p${n}@example.org>`, to: ["wey@example.com"], subject: `ask ${n}`, snippet: "…", date: new Date(start + 5 * MIN).toISOString() });
    fx.triage[id] = { person: true, needsAnswer: true, facts: [{ type: "ask", what: `ask ${n}` }] };
  }
  await r.advance(30 * MIN);
  const readToday = fx.mail.filter((m) => r.triage.seen.includes(m.id)).length;
  expect(readToday).toBeGreaterThan(0);
  expect(readToday).toBeLessThan(45); // the day's room stopped it, well before the month's cap
  expect(r.p.look("conn_oo")!.budgetPct).toBeLessThan(50);
  await r.advance(24 * HOUR); // tomorrow: a fresh room reads what waited
  expect(fx.mail.filter((m) => r.triage.seen.includes(m.id)).length).toBeGreaterThan(readToday);
});
