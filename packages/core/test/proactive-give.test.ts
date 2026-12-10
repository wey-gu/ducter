// D958: what the accounts bring is the first partner's until the person gives a kind of it to
// another partner, asked once at the moment it first happens. The model judges whose a find is (in
// the judge's one call); code routes only a kind the person gave, so nothing is moved silently.
import { afterEach, expect, test } from "bun:test";
import { words, type Bodies } from "@ducter/protocol";
import type { FindJudge } from "../src/proactive/judge.ts";
import { busyWeek } from "./fixtures/inbox.ts";
import { rig, type Rig } from "./proactive-rig.ts";

const rigs: Rig[] = [];
afterEach(() => rigs.splice(0).forEach((r) => r.stop()));
const DOBBY: { id: string; name: string; about: string; looksOut?: string[] } = { id: "p2", name: "多比", about: "出行、家里的事" };

/** Keeps everything; says every find is 多比's 出行 (given once the person gave it). */
const seen: { partners?: unknown }[] = [];
const judge: FindJudge = async (cands, ctx) => {
  seen.push({ partners: ctx.partners });
  const given = ctx.partners?.find((p) => p.id === "p2")?.given.includes("出行") ?? false;
  return { verdicts: cands.map((c) => ({ key: c.key, keep: true, text: words(c.words, ctx.lang), ...(c.owner ? {} : { for: "p2", about: "出行", ...(given ? { given: true } : {}) }) })), tokens: 10 };
};

const asks = (r: Rig) => r.log.read({ stream: "channel", kinds: ["decision"] }).map((e) => e.body as Bodies["decision"]).filter((b) => b.question.includes("多比"));
const finds = (r: Rig, stream: string) => r.log.read({ stream, kinds: ["finds"] }).flatMap((e) => (e.body as Bodies["finds"]).finds);

test("the first partner says it and asks once; after a yes the kind is the other partner's, in its own conversation", async () => {
  const r = rig({ mode: "useful", fx: busyWeek(), partners: [DOBBY], judge });
  rigs.push(r);
  await r.settle();
  await r.p.morning();
  // The model was told who else is there and what each looks after.
  expect(seen.some((s) => JSON.stringify(s.partners).includes("出行、家里的事"))).toBe(true);
  // Said by the first partner; nothing in 多比's conversation yet.
  expect(finds(r, "channel").length).toBeGreaterThan(0);
  expect(finds(r, "channel:p2")).toHaveLength(0);
  // Asked once, in the person's language, however many finds fit.
  const q = asks(r);
  expect(q).toHaveLength(1);
  expect(q[0]!.question).toBe("这类出行的事，以后让多比跟你说？");
  r.decisions.decide(q[0]!.decisionId, "go");
  await r.settle();
  // The next morning's finds (judged again) go to 多比, and the question is not asked again.
  await r.advance(24 * 3_600_000, 30 * 60_000);
  await r.p.morning();
  expect(finds(r, "channel:p2").length).toBeGreaterThan(0);
  expect(asks(r)).toHaveLength(1);
  // The yes is on 多比's record (its page's 它替你留意).
  expect(DOBBY.looksOut).toEqual(["出行"]);
});

test("one partner: nothing new (no partners in the judge's prompt, no question)", async () => {
  seen.length = 0;
  const r = rig({ mode: "useful", fx: busyWeek(), judge });
  rigs.push(r);
  await r.settle();
  await r.p.morning();
  expect(seen.every((s) => s.partners === undefined)).toBe(true);
  expect(r.log.read({ stream: "channel", kinds: ["decision"] }).some((e) => (e.body as Bodies["decision"]).question.includes("以后让"))).toBe(false);
});

test("the model's word on whose it is: only a partner offered, only with a kind, never for another partner's own material", async () => {
  const { modelJudge } = await import("../src/proactive/judge.ts");
  const cand = (key: string, owner?: string) => ({ key, kind: "coming_up", cost: 80, urgent: false, words: { zh: "明早 8 点的航班", en: "Flight at 8 tomorrow" }, how: [{ src: "mail", what: "itinerary", at: "2026-11-10T00:00:00Z" }], facts: [], ...(owner ? { owner } : {}) }) as never;
  const answer = JSON.stringify([
    { key: "a", keep: true, text: "明早 8 点的航班", for: "p2", about: "出行" },
    { key: "b", keep: true, text: "明早 8 点的航班", for: "p9", about: "出行" },
    { key: "c", keep: true, text: "明早 8 点的航班", for: "p2" },
    { key: "d", keep: true, text: "明早 8 点的航班", for: "p2", about: "出行", given: true },
  ]);
  const j = modelJudge(async () => ({ text: answer, tokens: 1 }));
  const r = await j([cand("a"), cand("b"), cand("c"), cand("d", "p2")], { lang: "zh", today: "2026-11-10", bars: {}, partners: [{ id: "p2", about: "出行", given: [], kept: [] }] });
  const by = new Map(r.verdicts.map((v) => [v.key, v]));
  expect(by.get("a")!.for).toBe("p2");
  expect(by.get("a")!.about).toBe("出行");
  expect(by.get("b")!.for).toBeUndefined(); // not a partner it was offered
  expect(by.get("c")!.for).toBeUndefined(); // no kind to ask about
  expect(by.get("d")!.for).toBeUndefined(); // already that partner's own material
});

test("a kind taken back on the partner's page is the first partner's again, and is not asked about again", async () => {
  const mine = { ...DOBBY, looksOut: ["出行"] };
  const r = rig({ mode: "useful", fx: busyWeek(), partners: [mine], judge });
  rigs.push(r);
  await r.settle();
  await r.p.morning(); // given: routed to 多比, nothing asked
  expect(finds(r, "channel:p2").length).toBeGreaterThan(0);
  expect(asks(r)).toHaveLength(0);
  mine.looksOut = []; // the person taps it away on 多比's page
  await r.advance(24 * 3_600_000, 30 * 60_000);
  await r.p.morning();
  expect(asks(r)).toHaveLength(0);
});
