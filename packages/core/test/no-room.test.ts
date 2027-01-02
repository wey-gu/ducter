// D1315: a task that turned out too heavy for its computer: it hears it once with the facts, and when it says
// so (or isn't there to hear it) its partner gets one fact a stay, and decides. Nothing moves by itself.
import { expect, test } from "bun:test";
import type { Bodies, DeviceView, LogEvent, Place, RuleView, TaskCard } from "@ducter/protocol";
import type { SlowedProgram, TaskNeeds } from "@ducter/protocol/src/internal.ts";
import { createLoadout, isRuleHint } from "../src/loadout.ts";
import { createNoRoom } from "../src/no-room.ts";
import { slowedOf } from "../src/workers.ts";

const GB = 2 ** 30;
const ID = "tsk1";
const PROGRAM: SlowedProgram = { cwd: `/h/.ducter/scratch/${ID}/repo`, what: "rustc", unit: "build-x.service", perS: 240 * 2 ** 20, since: "2027-01-02T09:00:00Z", memTotal: 7.6 * GB };

/** A small home and a big worker; the task is on the home unless said. */
function fleet(o: { place?: Place; needs?: TaskNeeds; where?: string; rules?: Partial<RuleView>[]; bigFree?: number; homeFree?: number; agentThere?: boolean; untrusted?: boolean; busy?: boolean; stays?: string[] } = {}) {
  const events: LogEvent[] = [];
  const log = {
    append: (e: object) => (events.push({ seq: events.length + 1, ts: "", persona: "p", ...e } as LogEvent), events.at(-1)),
    read: (q: { stream?: string; kinds?: string[] }) => events.filter((e) => (!q.stream || e.stream === q.stream) && (!q.kinds || q.kinds.includes(e.kind))),
  };
  const place = o.place ?? { kind: "none" as const, device: "local" };
  const card = { taskId: ID, title: "Check the crate", place, harness: "codex", attention: "working", persona: "p" } as TaskCard;
  log.append({ stream: `task:${ID}`, kind: "task_open", origin: "partner", body: { taskId: ID, title: card.title, project: "", place, harness: "codex", brief: "", ...(o.needs ? { needs: o.needs } : {}), ...(o.untrusted ? { untrusted: { source: "issue" } } : {}) } });
  if (o.where) log.append({ stream: `task:${ID}`, kind: "body_selected", origin: "system", body: { taskId: ID, harness: "codex", why: { kind: "default", where: { device: "small", kind: o.where } } } });
  const codex = { harness: "codex", installed: true, loggedIn: true, canBePartner: true };
  const dv = (id: string, name: string, home: boolean, memTotal: number, memFree: number, harnesses: object[]) => ({ id, name, kind: "server", home, state: "awake", platform: "linux", harnesses, abilities: [], resources: { at: "", memTotal, memFree, cores: 8, load: 1, load5: 1 } }) as unknown as DeviceView;
  const devices = [dv("local", "small", true, 7.6 * GB, (o.homeFree ?? 1) * GB, [codex]), dv("w1", "big", false, 64 * GB, (o.bigFree ?? 41) * GB, o.agentThere === false ? [] : [codex])];
  const moves: unknown[] = [];
  const told: string[] = [];
  const runner = {
    moveTask: async (id: string) => (moves.push(id), { ok: true }),
    staysBehind: async () => o.stays ?? [],
    taskAt: (device: string, cwd: string) => (device === (place as { device?: string }).device && cwd.includes(`/scratch/${ID}/`) ? ID : undefined),
    tellNext: (_id: string, text: string) => (told.push(text), o.busy !== false),
  } as never;
  const rules = (o.rules ?? []).map((r, i) => ({ id: `r${i}`, text: "", match: [], createdAt: "", ...r }));
  const loadout = createLoadout({ log: log as never, tasks: { get: (id: string) => (id === ID ? card : undefined), list: () => [card] } as never, settings: { get: () => ({ brain: { harness: "codex" } }) } as never, rules: { list: () => rules } as never, devices: () => ({ frame: async () => ({ t: "devices", devices, reach: { clients: [] } }) }) as never });
  const noRoom = createNoRoom({ log: log as never, loadout, runner: () => runner });
  const facts = () => events.filter(isRuleHint).map((e) => (e.body as Bodies["job_status"]).text);
  /** It is on another computer from here on. */
  const moved = (device: string, why: object = { kind: "you", where: { device, kind: "you" } }) => {
    card.place = { ...card.place, device } as Place;
    log.append({ stream: `task:${ID}`, kind: "task_open", origin: "user", body: { taskId: ID, title: card.title, project: "", place: card.place, harness: "codex", brief: "" } });
    log.append({ stream: `task:${ID}`, kind: "body_selected", origin: "user", body: { taskId: ID, harness: "codex", why } });
  };
  return { noRoom, moves, told, facts, log, moved };
}

test("its unit is held back: the task hears it once a stay, with what was measured and who has room", async () => {
  const f = fleet();
  await f.noRoom.report("local", [PROGRAM]);
  await f.noRoom.report("local", [PROGRAM]);
  expect(f.told).toHaveLength(1);
  for (const part of ["rustc (build-x.service)", "small (7.6 GB memory)", "14 GB a minute", "big (41 GB memory free)", "needs_room: true", "nothing of it is lost", "your partner decides"]) expect(f.told[0]).toContain(part);
  expect(f.facts()).toEqual([]); // it reads it itself
  f.moved("w1");
  f.moved("local");
  await f.noRoom.report("local", [PROGRAM]);
  expect(f.told).toHaveLength(2);
  // Another computer's folder of the same name is no task of this one.
  const g = fleet();
  await g.noRoom.report("w1", [PROGRAM]);
  expect(g.told).toEqual([]);
});

test("a command under its agent: said as it is, Ducter does not slow it", async () => {
  const f = fleet();
  const { unit: _, ...command } = PROGRAM;
  await f.noRoom.report("local", [command]);
  for (const part of ["Ducter does not slow it", "make it smaller", "systemd-run --user"]) expect(f.told[0]).toContain(part);
  expect(f.told[0]).not.toContain("pauses it a few seconds");
});

test("nobody is at work in the task: the partner gets the one fact, and wakes for it", async () => {
  const f = fleet({ busy: false });
  await f.noRoom.report("local", [PROGRAM]);
  expect(f.facts()).toHaveLength(1);
  for (const part of ["rustc, which it left running", "big (41 GB memory free)"]) expect(f.facts()[0]).toContain(part);
});

test("the task asks: the partner gets one fact a stay and decides; nothing moves, and a repeat is told the truth", async () => {
  const f = fleet();
  const said = await f.noRoom.ask(ID);
  expect(said).toContain("Your partner knows now");
  expect(said).not.toContain("with your files");
  expect(f.facts()).toHaveLength(1);
  for (const part of ["too heavy for small (7.6 GB memory, 1.0 GB free)", "big (41 GB memory free)", "Nothing known stands against moving it", "you decide", "task_switch"]) expect(f.facts()[0]).toContain(part);
  const again = await f.noRoom.ask(ID);
  expect(again).toContain("was told this already");
  expect(again).toContain("It wasn't told again");
  expect([f.facts().length, f.moves]).toEqual([1, []]);
  // On another computer it is a new stay: told again, with where it was too heavy before.
  f.moved("w1");
  f.moved("local");
  expect(await f.noRoom.ask(ID)).toContain("Your partner knows now");
  expect(f.facts()).toHaveLength(2);
  expect(f.facts()[1]).toContain("It was already too heavy for small before");
});

test("the fact says what stands against a move", async () => {
  const cases: [Parameters<typeof fleet>[0], string][] = [
    [{ place: { kind: "folder", device: "local", path: "/h/x" } as Place }, "can't move"],
    [{ place: { kind: "repo", device: "local", repoPath: "/h/r" } as Place }, "pushes its branch"],
    [{ place: { kind: "browser", device: "local", profile: "default" } as Place }, "a browser, an app or a phone"],
    [{ needs: { signedIn: true } }, "a browser, an app or a phone"],
    [{ where: "you" }, "the user chose small"],
    [{ where: "signed_in" }, "signed in to"],
    [{ rules: [{ device: "small", where: { heavy: true } }] }, "a rule of the user's"],
    [{ untrusted: true }, "somebody else's words"],
    [{ agentThere: false }, "big (41 GB memory free, codex isn't ready there)"],
    [{ stays: ["its clone app stays behind with 2 files not committed"] }, "its clone app stays behind with 2 files not committed"],
  ];
  for (const [o, why] of cases) {
    const f = fleet(o);
    // A later change of model says nothing of where: the pick still holds.
    f.log.append({ stream: `task:${ID}`, kind: "body_selected", origin: "user", body: { taskId: ID, harness: "codex", model: "x", why: { kind: "you", from: "codex" } } });
    expect(await f.noRoom.ask(ID)).toContain("Your partner knows now");
    expect([why, f.facts()]).toEqual([why, [expect.stringContaining(why)]]);
    expect(f.moves).toEqual([]);
  }
  // Ruled out for heavy work, or too little free: it isn't named, and there is nothing to decide.
  for (const o of [{ rules: [{ device: "big", where: { heavy: true, avoid: true } }] }, { bigFree: 2 }]) {
    const f = fleet(o);
    expect(await f.noRoom.ask(ID)).toContain("None of the user's other computers");
    expect(f.facts()).toEqual([]);
  }
  // Somebody else's words aren't told of the user's other computers.
  const out = fleet({ untrusted: true });
  await out.noRoom.report("local", [PROGRAM]);
  expect(out.told[0]).not.toContain("big");
});

test("a worker's word for it is read whole or not at all", () => {
  expect(slowedOf([PROGRAM, { cwd: "/x" }, null, { ...PROGRAM, perS: "a lot" }])).toEqual([PROGRAM, { ...PROGRAM, perS: 0 }]);
  expect(slowedOf("x")).toEqual([]);
});
