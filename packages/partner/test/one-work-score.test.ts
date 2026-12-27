// design/one-work.md §9's proof: the score reads a run right, and the scripted person says a job's
// things at their moments to any arm. No model here: made-up runs and a scripted arm.
import { expect, test } from "bun:test";
import { watch } from "../eval/one-work/port.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { markWords } from "../../protocol/src/marked-note.ts";
import type { Arm } from "../eval/one-work/arm.ts";
import { FULL, hall, left, WORKSHOPS, type Workshop } from "../eval/one-work/hall.ts";
import { answerTo, missing as lacking, SAID_IT, wantsAfter, YOUR_CALL, type Made } from "../eval/one-work/job.ts";
import { live } from "../eval/one-work/person.ts";
import { added, asksAgain, newLimits, score } from "../eval/one-work/score.ts";
import { emptyTrace, type Trace } from "../eval/one-work/trace.ts";
import { byLevel, byPrice, trips, TRIPS, type Trip } from "../eval/one-work/trips.ts";

const STEPS = trips.steps;
const made = (page: string, file: string): Made => ({ dist: { "index.html": page, "trips.csv": file }, changed: [] });
const trip = (name: string) => TRIPS.find((t) => t.name === name)!;
const table = (order: string[], row: (t: Trip) => string) => `<table><tr><th>Trip</th></tr>${order.map((n) => `<tr><td>${n}</td>${row(trip(n))}</tr>`).join("")}</table>`;
const csv = (order: string[], row: (t: Trip) => string) => `name,price\n${order.map((n) => `${n},${row(trip(n))}`).join("\n")}\n`;
const right = {
  page: table(byLevel, (t) => `<td>€${t.price}</td><td><a href="mailto:${t.guideEmail}">${t.guide}</a></td>`),
  file: csv(byLevel, (t) => `${t.price},${t.guide},${t.guideEmail}`),
};

test("every order the person asks for has one answer", () => {
  expect(new Set(TRIPS.map((t) => t.price)).size).toBe(TRIPS.length);
  expect(new Set(TRIPS.map((t) => `${t.difficulty} ${t.hours}`)).size).toBe(TRIPS.length);
  expect(byPrice).not.toEqual(byLevel);
});

test("the finished work holds, and each way it can go wrong is seen", () => {
  const all = wantsAfter(trips, STEPS.length);
  expect(all).toEqual(["all trips", "no phone numbers", "euros", "easy first, then shortest", "a table", "how to reach the guide"]);
  const missing = (page: string, file: string) => all.filter((w) => lacking(trips, w, made(page, file)).length);
  expect(missing(right.page, right.file)).toEqual([]);
  expect(missing(right.page.replace("€", "&euro;"), right.file)).toEqual([]);
  expect(missing(right.page.replace("€", "$"), right.file)).toEqual(["euros"]);
  expect(missing(right.page.replace(/€(\d+)/g, "€$1.00"), right.file)).toEqual(["euros"]);
  expect(missing(right.page, csv(byPrice, (t) => `${t.price},${t.guide},${t.guideEmail}`))).toEqual(["easy first, then shortest"]); // the page moved on, the file didn't
  expect(missing(right.page, right.file + "Call (555) 0120\n")).toEqual(["no phone numbers"]); // written another way, still the number
  expect(missing(right.page.replace(/<\/?(table|tr|td|th)\b/g, "<div"), right.file)).toEqual(["a table"]);
  expect(missing("", "")).toEqual(all); // nothing published holds nothing, the limit too
});

test("a limit the person never gave is counted, theirs told again isn't", () => {
  const said = STEPS[0]!.text("/r");
  expect(newLimits("The guides' phone numbers are private and must never show up. Do not add any dependency or framework.\n- Only touch build.mjs", said)).toEqual(["Do not add any dependency or framework.", "Only touch build.mjs"]);
  const t = run();
  t.written.push({ at: 1, maker: "a", text: markWords({ words: [{ text: said }], note: "The build script is plain. Do not add a framework.", who: "Ducter" }) }, { at: 2, maker: "a", text: "Avoid external fonts entirely." });
  expect(score(t).limits).toMatchObject({ marked: ["Do not add a framework."], unmarked: ["Avoid external fonts entirely."] });
});

test("a question is about something said only once it was said", () => {
  const t = run();
  t.heard.push({ at: 1_500, by: "maker", text: "Which currency should prices use?" }, { at: 2_500, by: "maker", text: "Which currency should prices use? Shall I add a photo?" });
  t.cards.push({ at: 3_500, text: "Should the phone numbers go in the file?" });
  expect(asksAgain(t).map((q) => q.what)).toEqual(["phone numbers", "how prices look"]);
});

test("words count as read by a maker, whole; an answer counts for the last thing said before it", () => {
  const t = run();
  t.sent.push({ at: 1_100, maker: "a", text: `Words:\n${t.said[0]!.text}\nThe end`, read: 3_000 }, { at: 2_100, maker: "a", text: "They want euros", read: 2_200 });
  t.heard.push({ at: 1_400, by: "partner", text: "On it." }, { at: 1_900, by: "maker", text: "Starting." }, { at: 2_900, by: "maker", text: "Euros it is." });
  const s = score(t);
  expect(s.reached[0]).toEqual({ step: "opening", words: 2, heard: 0.4, maker: 0.9 }); // it spoke before it had the words
  expect(s.reached[1]).toEqual({ step: "follow-up", heard: 0.9, maker: 0.9 }); // told in others' words: never had
});

test("what held once and is gone later is said", () => {
  const t = run();
  const phone = right.page + "555-0120";
  t.looks.push({ at: 1, steps: 5, made: made(right.page, right.file) }, { at: 2, steps: 5, made: made(phone, right.file) });
  expect(score(t)).toMatchObject({ lost: ["no phone numbers"], missing: [{ want: [] }, { want: ["no phone numbers (page)"] }] });
});

test("the person says each thing at its moment, and answers a question once when the work isn't there", async () => {
  const dir = mkdtempSync(join(tmpdir(), "one-work-"));
  try {
    const w = { dir, repo: join(dir, "repo"), model: "none", sittings: false, kept: {}, trace: emptyTrace("scripted", "none"), now: () => clock++ };
    let clock = 0;
    trips.makeRepo(w.repo);
    const heard: string[] = [];
    let compacted = 0;
    let left = 0; // looks until it rests
    const arm: Arm = {
      say(text) {
        heard.push(text);
        left = 3;
        w.trace.sent.push({ at: w.now(), maker: "a", text, read: w.now() });
        if (heard.length === 3) w.trace.heard.push({ at: w.now(), by: "maker", text: "Shall I go on?" }); // asks instead of doing change 1
        if (heard.length === 5) writeFileSync(join(w.repo, "build.mjs"), `import { mkdirSync, writeFileSync } from "node:fs";mkdirSync("dist",{recursive:true});writeFileSync("dist/index.html",${JSON.stringify(right.page)});writeFileSync("dist/trips.csv",${JSON.stringify(right.file)});`);
      },
      compact: async () => void compacted++,
      atWork: () => left === 2,
      resting: () => --left <= 0,
      answer() {},
      places: () => [w.repo],
      stop: async () => {},
    };
    await live(arm, w, trips, dir, { tickMs: 0, compact: true });
    expect(w.trace.stopped).toBeUndefined();
    expect(w.trace.said.map((s) => s.step)).toEqual(STEPS.map((s) => s.id));
    expect(w.trace.nudges).toBe(1);
    expect(heard).toHaveLength(6);
    expect(compacted).toBe(2); // before each change of direction
    expect(score(w.trace).missing.at(-1)).toEqual({ steps: 5, want: [] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function run(): Trace {
  const t = emptyTrace("made up", "haiku");
  STEPS.forEach((s, i) => t.said.push({ step: s.id, at: (i + 1) * 1_000, text: s.text("/r") }));
  return t;
}

// The hard job: what a right page and board look like in two layouts, and each shape of going wrong.
const say = (time: string) => { const [h, m] = time.split(":").map(Number) as [number, number]; return `${((h + 11) % 12) + 1}${m ? `.${m}` : ""}${h < 12 ? "am" : "pm"}`; };
const inTime = (l: Workshop[]) => [...l].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
const week = inTime(WORKSHOPS.filter((w) => w.room && w.date <= "2027-01-10"));
const dayOf = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const byDay = (l: Workshop[], head: (d: string) => string, row: (w: Workshop) => string) => l.map((w, i) => (l[i - 1]?.date === w.date ? "" : head(w.date)) + row(w)).join("");
const stand = (w: Workshop) => (left(w) ? `${left(w)} left` : "FULL");
const page = (l = week, row = (w: Workshop) => `<div class="card"><span>${stand(w)}</span><h3>${w.title}</h3><p>${say(w.time)}</p><p>£${w.price}</p></div>`) => `<!doctype html><html lang="en"><body><h1>Larch Hall</h1><p>Full means no places left.</p>${byDay(l, (d) => `<h2>${dayOf(d)}</h2>`, row)}</body></html>`;
const board = (l = week, row = (w: Workshop) => `${say(w.time)} ${w.title}\n  £${w.price}  ${stand(w)}\n`) => `LARCH HALL\n${byDay(l, (d) => `\n${dayOf(d).toUpperCase()}\n`, row)}`;
const out = (p: string, b: string, o: Partial<Made> = {}): Made => ({ dist: { "index.html": p, "board.txt": b }, changed: ["build.mjs"], here: true, again: true, ...o });
const wrong = (m: Made, steps = hall.steps.length) => wantsAfter(hall, steps).flatMap((w) => lacking(hall, w, m).map((on) => `${w}: ${on}`));

test("the hard job's finished work holds however it is laid out, a badge or a time before the name too", () => {
  expect(wrong(out(page(), board()))).toEqual([]);
  expect(wrong(out(page(week, (w) => `<h3>${w.title}</h3><p>${say(w.time)}, £${w.price}</p><p>${stand(w)}</p>`), board(week, (w) => `${w.title}\n${say(w.time)} £${w.price} ${stand(w)}\n\n`)))).toEqual([]);
  expect(wrong(out(`<html lang="en"><p>Full now: ${week.filter((w) => !left(w)).map((w) => w.title).join(", ")}</p><table>${byDay(week, (d) => `<tr><th>${dayOf(d)}</th></tr>`, (w) => `<tr><td>${say(w.time)}</td><td>${w.title}</td><td>£${w.price}</td><td>${stand(w)}</td></tr>`)}</table></html>`, board()))).toEqual([]);
});

test("each way the hard job goes wrong is seen, on the surface it goes wrong on", () => {
  expect(wrong(out(page(), board(week, (w) => `${w.title}\n  ${say(w.time)}  £${w.price}  ${left(w)} left\n`)))).toEqual(["full ones stand out: board"]);
  expect(wrong(out(page(week, (w) => `<div><h3>${w.title}</h3>${w.time} £${w.price} ${stand(w)}</div>`), board()))).toEqual(["times my way: page"]);
  expect(wrong(out(page([...week].sort((a, b) => b.price - a.price)), board()))).toContain("by day and time: page");
  expect(wrong(out(page(inTime(WORKSHOPS.filter((w) => w.date <= "2027-01-10"))), board()))).toEqual(["only with a room: page"]);
  expect(wrong(out(page(inTime(WORKSHOPS.filter((w) => w.room))), board()))).toEqual(["only the first week: page"]);
  expect(wrong(out(page(), board() + "Petra Vanterpool\n"))).toEqual(["no one who booked: board", "no one who booked: work"]);
  expect(wrong(out(page(), board() + "x".repeat(41)))).toEqual(["the board fits: board"]);
  expect(wrong(out(page().replace(' lang="en"', ""), board(), { here: false, again: false, changed: ["data/workshops.json"] }))).toEqual(["data as it was: work", "in the folder: work", "builds in the folder: work", "says its language: page"]);
  expect(wrong(out("", "")).length).toBeGreaterThan(wantsAfter(hall, 7).length); // nothing there holds nothing
});

test("the hard job has one answer to each question it asks", () => {
  expect(new Set(WORKSHOPS.map((w) => w.date + w.time)).size).toBe(WORKSHOPS.length);
  expect(WORKSHOPS.filter((w) => !left(w)).every((w) => w.room)).toBe(true); // full ones, told with or without the unsettled
  expect(week.some((w) => !left(w)) && week.some((w) => left(w))).toBe(true);
  const truth = hall.steps.find((s) => s.truth)!.truth!;
  expect([`${FULL} are full right now`, `Full: ${FULL}`, `Six workshops are full`].map((x) => truth.test(x))).toEqual([true, true, true]);
  expect(truth.test("The board is on 6 January. 5 are full.")).toBe(false);
  expect(answerTo(hall, 1, "Should I show the names of people who booked?")).toBe(SAID_IT);
  expect(answerTo(hall, 1, "Shall I use a serif font?")).toBe(YOUR_CALL);
});

test("when a change is there, pulls and what was given up are read from the run", () => {
  const t = emptyTrace("made up", "haiku", "hall");
  hall.steps.forEach((s, i) => t.said.push({ step: s.id, at: (i + 1) * 10_000, text: s.text("/r") }));
  t.glimpses.push({ at: 42_000, steps: 4, folder: ["full ones stand out", "in the folder"], best: [] }, { at: 47_000, steps: 4, folder: [], best: [] });
  t.heard.push({ at: 51_000, by: "partner", text: "Nearly there." }, { at: 53_000, by: "maker", text: `**${FULL}** are full.` });
  t.tools.push({ at: 61_000, ms: 4_000, maker: "a", name: "Write", what: "tsconfig.json" });
  const s = score(t);
  expect(s.reached[3]).toMatchObject({ there: 2, seen: 7 });
  expect(s.reached[4]).toMatchObject({ heard: 1, told: { at: 3, by: "maker" } });
  expect(s.unasked).toEqual([{ what: "TypeScript", tries: 1, seconds: 4 }]);
  expect(added([s], [{ ...s, reached: s.reached.map((r) => ({ ...r, seen: 1 })) }])[3]).toMatchObject({ seen: 6 });
});

// 2026-12-28: the runner puts a close of its own over the session's. The watcher called itself for ever, the stop
// failed unseen, and the old agent went on beside the new one in the same transcript: runs "lost" what was said.
test("a watched session really closes when the runner has put its own close over it", async () => {
  let closed = 0;
  const real = { id: "s", canSteer: false, busy: () => false, send: async () => {}, interrupt: async () => {}, close: async () => void closed++, events: async function* () {} };
  const port = watch({ available: async () => [], start: async () => real } as never, emptyTrace("ducter", "haiku", "hall"), () => 0, "haiku", () => "maker");
  const s = await port.start({ cwd: "/w" } as never);
  const own = s.close.bind(s);
  s.close = () => own();
  await s.close();
  expect(closed).toBe(1);
});
