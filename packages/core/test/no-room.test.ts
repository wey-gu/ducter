// D1315: a task that turned out too heavy for its computer: it hears it once with the facts, and when it
// says so Ducter moves it only where nothing of the person's stands against it; else one fact for the partner.
import { expect, test } from "bun:test";
import type { Bodies, DeviceView, LogEvent, Place, RuleView, TaskCard } from "@ducter/protocol";
import type { SlowedProgram, TaskNeeds } from "@ducter/protocol/src/internal.ts";
import { createLoadout, isRuleHint } from "../src/loadout.ts";
import { createNoRoom } from "../src/no-room.ts";
import { slowedOf } from "../src/workers.ts";

const GB = 2 ** 30;
const ID = "tsk1";
const PROGRAM: SlowedProgram = { cwd: `/h/.ducter/scratch/${ID}/repo`, what: "rustc", unit: "build-x.service", movedB: 2.4 * GB, perS: 240 * 2 ** 20, since: "2027-01-02T09:00:00Z", memTotal: 7.6 * GB };

/** A small home and a big worker; the task is on the home unless said. */
function fleet(o: { place?: Place; needs?: TaskNeeds; where?: string; rules?: Partial<RuleView>[]; bigFree?: number; homeFree?: number; agentThere?: boolean; model?: string; untrusted?: boolean; fails?: string; busy?: boolean } = {}) {
  const events: LogEvent[] = [];
  const log = {
    append: (e: object) => (events.push({ seq: events.length + 1, ts: "", persona: "p", ...e } as LogEvent), events.at(-1)),
    read: (q: { stream?: string; kinds?: string[] }) => events.filter((e) => (!q.stream || e.stream === q.stream) && (!q.kinds || q.kinds.includes(e.kind))),
  };
  const place = o.place ?? { kind: "none" as const, device: "local" };
  const card = { taskId: ID, title: "Check the crate", place, harness: "codex", ...(o.model ? { model: o.model } : {}), attention: "working", persona: "p" } as TaskCard;
  log.append({ stream: `task:${ID}`, kind: "task_open", origin: "partner", body: { taskId: ID, title: card.title, project: "", place, harness: "codex", brief: "", ...(o.needs ? { needs: o.needs } : {}), ...(o.untrusted ? { untrusted: { source: "issue" } } : {}) } });
  if (o.where) log.append({ stream: `task:${ID}`, kind: "body_selected", origin: "system", body: { taskId: ID, harness: "codex", why: { kind: "default", where: { device: "small", kind: o.where } } } });
  const codex = { harness: "codex", installed: true, loggedIn: true, canBePartner: true };
  const dv = (id: string, name: string, home: boolean, memTotal: number, memFree: number, harnesses: object[]) => ({ id, name, kind: "server", home, state: "awake", platform: "linux", harnesses, abilities: [], resources: { at: "", memTotal, memFree, cores: 8, load: 1, load5: 1 } }) as unknown as DeviceView;
  const devices = [dv("local", "small", true, 7.6 * GB, (o.homeFree ?? 1) * GB, [codex]), dv("w1", "big", false, 64 * GB, (o.bigFree ?? 41) * GB, o.agentThere === false ? [] : [codex])];
  const moves: unknown[] = [];
  const sent: string[] = [];
  const told: string[] = [];
  const runner = {
    moveTask: async (id: string, to: object, harness?: string) => (moves.push({ id, ...to, harness }), o.fails ? { ok: false, message: o.fails } : { ok: true }),
    taskAt: (device: string, cwd: string) => (device === (place as { device?: string }).device && cwd.includes(`/scratch/${ID}/`) ? ID : undefined),
    tellNext: (_id: string, text: string) => (told.push(text), o.busy !== false),
    send: async (_id: string, text: string) => void sent.push(text),
  } as never;
  const rules = (o.rules ?? []).map((r, i) => ({ id: `r${i}`, text: "", match: [], createdAt: "", ...r }));
  const loadout = createLoadout({ log: log as never, tasks: { get: (id: string) => (id === ID ? card : undefined), list: () => [card] } as never, settings: { get: () => ({ brain: { harness: "codex" } }) } as never, rules: { list: () => rules } as never, devices: () => ({ frame: async () => ({ t: "devices", devices, reach: { clients: [] } }) }) as never });
  const later: (() => void)[] = [];
  const noRoom = createNoRoom({ log: log as never, tasks: { get: (id: string) => (id === ID ? card : undefined) } as never, loadout, runner: () => runner, soon: (fn) => void later.push(fn) });
  const facts = () => events.filter((e) => e.kind === "job_status" && (e.body as Bodies["job_status"]).jobId.endsWith("_noroom"));
  return { noRoom, loadout, moves, sent, told, facts, events, go: async () => { for (const f of later.splice(0)) f(); for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)); } };
}

test("its program is held back: the task hears it once, with what was measured and who has room", async () => {
  const f = fleet();
  await f.noRoom.report("local", [PROGRAM]);
  await f.noRoom.report("local", [PROGRAM]);
  expect(f.told).toHaveLength(1);
  for (const part of ["rustc (build-x.service)", "small (7.6 GB memory)", "14 GB a minute", "big (41 GB memory free)", "needs_room: true", "nothing of it is lost"]) expect(f.told[0]).toContain(part);
  expect(f.facts()).toEqual([]); // it reads it itself
  // Another computer's folder of the same name is no task of this one.
  const g = fleet();
  await g.noRoom.report("w1", [PROGRAM]);
  expect(g.told).toEqual([]);
});

test("nobody is at work in the task: the partner gets the one fact, and wakes for it", async () => {
  const f = fleet({ busy: false });
  await f.noRoom.report("local", [PROGRAM]);
  expect(f.facts()).toHaveLength(1);
  expect(isRuleHint(f.facts()[0]!)).toBe(true);
  expect((f.facts()[0]!.body as Bodies["job_status"]).text).toContain("big (41 GB memory free)");
});

test("the task asks and nothing stands against it: Ducter moves it, after the answer, as heavy work", async () => {
  const f = fleet();
  expect(await f.noRoom.ask(ID)).toContain("Ducter moves this task to big (41 GB memory free) now");
  expect(f.moves).toEqual([]);
  expect(await f.noRoom.ask(ID)).toContain("moving already");
  await f.go();
  expect(f.moves).toEqual([{ id: ID, device: "w1", name: "big", homeName: "small", heavy: true, harness: "codex" }]);
  const note = f.events.findLast((e) => e.kind === "job_status")!;
  expect((note.body as Bodies["job_status"]).text).toContain("too heavy for small, so Ducter moved it to big");
  expect(isRuleHint(note)).toBe(false); // known, and nobody is woken
});

test("its program still runs here: not yet, it doesn't move along", async () => {
  const f = fleet();
  await f.noRoom.report("local", [PROGRAM]);
  expect(await f.noRoom.ask(ID)).toContain("Stop it");
  await f.noRoom.report("local", []);
  expect(await f.noRoom.ask(ID)).toContain("moves this task to big");
});

test("never by itself past the person: their folder, a branch, a browser, their pick, their rule, somebody else's words", async () => {
  const cases: [string, Parameters<typeof fleet>[0], string][] = [
    ["a folder", { place: { kind: "folder", device: "local", path: "/h/x" } as Place }, "can't move"],
    ["a branch", { place: { kind: "repo", device: "local", repoPath: "/h/r" } as Place }, "pushes its branch"],
    ["a browser", { place: { kind: "browser", device: "local", profile: "default" } as Place }, "a browser or an app"],
    ["signed in", { needs: { signedIn: true } }, "a browser or an app"],
    ["their pick", { where: "you" }, "the user's own choice"],
    ["their rule puts it here", { rules: [{ device: "small", where: { heavy: true } }] }, "the user's own choice"],
    ["no agent there", { agentThere: false }, "its agent and model"],
  ];
  for (const [what, o, why] of cases) {
    const f = fleet(o);
    expect([what, await f.noRoom.ask(ID)]).toEqual([what, expect.stringContaining("Your partner knows now")]);
    await f.go();
    expect([what, f.moves]).toEqual([what, []]);
    expect([what, f.facts().length]).toEqual([what, 1]);
    expect((f.facts()[0]!.body as Bodies["job_status"]).text).toContain(why);
    await f.noRoom.ask(ID);
    expect(f.facts()).toHaveLength(1); // one fact, not one a try
  }
  // Ruled out for heavy work, or too little free: it isn't even named. Somebody else's words aren't told of the others.
  for (const o of [{ rules: [{ device: "big", where: { heavy: true, avoid: true } }] }, { bigFree: 2 }, { untrusted: true }]) {
    const f = fleet(o);
    const said = await f.noRoom.ask(ID);
    expect(said).toContain("None of the user's other computers");
    expect(said).not.toContain("big");
    expect(f.moves).toEqual([]);
  }
});

test("there is room here as measured: no reason to move; a move that fails is said, and it goes on", async () => {
  const roomy = fleet({ homeFree: 5 });
  expect(await roomy.noRoom.ask(ID)).toContain("small has room now (5.0 GB memory free): go on here");
  const f = fleet({ fails: "big can't be reached right now" });
  await f.noRoom.ask(ID);
  await f.go();
  expect(f.sent[0]).toContain("the move to big didn't go through (big can't be reached right now)");
  expect(f.facts()).toHaveLength(1);
});

test("a worker's word for it is read whole or not at all", () => {
  expect(slowedOf([PROGRAM, { cwd: "/x" }, null, { ...PROGRAM, movedB: "a lot" }])).toEqual([PROGRAM, { ...PROGRAM, movedB: 0 }]);
  expect(slowedOf("x")).toEqual([]);
});
