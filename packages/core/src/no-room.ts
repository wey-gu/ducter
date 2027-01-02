// D1315: a task that turned out too heavy for the computer it is on. Two ways in:
//  - one of its programs kept Ducter there from answering (home-first.ts): the task hears it once, with what was
//    measured and which of the person's other computers has room; nobody there to read it, and its partner does;
//  - the task says so itself, with its saved progress (checkpoint's `needs_room`).
// Nothing moves by itself: the partner gets one fact a stay on a computer, with what stands against a move, and
// decides with task_switch and the same questions as ever. No new card.
import type { Bodies } from "@ducter/protocol";
import type { LogStore, Runner, SlowedProgram } from "@ducter/protocol/src/internal.ts";
import { BODY_NOTE_PREFIX, NO_ROOM_SUFFIX, staysOf, type Loadout, type RoomElsewhere } from "./loadout.ts";

const gb = (b: number) => (b >= 10 * 2 ** 30 ? `${Math.round(b / 2 ** 30)} GB` : `${(b / 2 ** 30).toFixed(1)} GB`);
const withRoom = (r: RoomElsewhere) =>
  r.free.length ? `The user's other computers with room now: ${r.free.map((c) => `${c.name} (${gb(c.memFree)} memory free${c.without ? `, ${c.without} isn't ready there` : ""})`).join(", ")}.` : "None of the user's other computers is known to have room for it now.";

/** What a task hears when one of its programs kept Ducter from answering. */
export function slowedNote(p: SlowedProgram, r: RoomElsewhere | undefined): string {
  const room = r && !r.outside;
  return [
    `From Ducter, about where you work: your program ${p.what}${p.unit ? ` (${p.unit})` : ""} reads and writes the disk of ${r?.here.name ?? "the computer you run on"} (${gb(p.memTotal)} memory) so hard, ${gb(p.perS * 60)} a minute, that Ducter there could no longer answer.`,
    p.unit
      ? "Ducter now pauses it a few seconds at a time, so it goes on, much slower, and nothing of it is lost; that ends by itself once there is room. A program that reads this much usually has too little memory and reads the same files again and again: then it won't get done here."
      : "Ducter does not slow it.",
    `If the work fits here in a smaller form, make it smaller (fewer jobs at once, one part at a time)${p.unit ? "." : ", or run it in a unit of its own (systemd-run --user, with its working directory set), which Ducter can slow down when it has to."}`,
    ...(room ? [withRoom(r)] : []),
    ...(r?.free.length ? ["If it doesn't fit here, stop the program and call checkpoint with where you stand and needs_room: true: your partner decides whether this task goes on elsewhere."] : []),
    "This needs no reply and no mention to the user.",
  ].join(" ");
}

export interface NoRoom {
  /** What kept Ducter on a computer ("local": the home) from answering. */
  report(device: string, list: SlowedProgram[]): Promise<void>;
  /** A task says that what comes next needs more than its computer has: what it reads back. */
  ask(taskId: string): Promise<string>;
}

export function createNoRoom(o: { log: LogStore; loadout: Pick<Loadout, "elsewhere">; runner: () => Runner | undefined }): NoRoom {
  const told = new Set<string>();

  /** One fact for the partner a stay: it wakes, and what it does goes its usual ways. False: it was told on this stay. */
  const tell = async (taskId: string, r: RoomElsewhere | undefined, how: string): Promise<boolean> => {
    const id = (seq: number) => `${BODY_NOTE_PREFIX}${taskId}${NO_ROOM_SUFFIX}_${seq}`;
    const stays = staysOf(o.log, taskId);
    const stay = stays.pop()?.seq ?? 0;
    const against = [...(r?.against ?? []), ...((await o.runner()?.staysBehind?.(taskId).catch(() => [])) ?? [])];
    const facts = new Set(o.log.read({ stream: "channel", kinds: ["job_status"], limit: 5000 }).map((e) => (e.body as Bodies["job_status"]).jobId));
    if (facts.has(id(stay))) return false;
    const before = [...new Set(stays.filter((s) => facts.has(id(s.seq))).map((s) => r?.nameOf(s.device) ?? s.device))];
    const size = [r?.here.memTotal && `${gb(r.here.memTotal)} memory`, r?.here.memFree !== undefined && `${gb(r.here.memFree)} free`].filter(Boolean).join(", ");
    const text = [
      `this task turned out too heavy for ${r?.here.name ?? "its computer"}${size ? ` (${size})` : ""}: ${how}.`,
      ...(r ? [withRoom(r)] : []),
      against.length ? `Against moving it: ${against.join("; ")}.` : "Nothing known stands against moving it.",
      ...(before.length ? [`It was already too heavy for ${before.join(", ")} before, and moved since.`] : []),
      "Ducter moves nothing by itself: you decide. If moving it is right, task_switch with device does it, with the usual question where one is due. Nothing has failed: say nothing to the user unless they have to decide something.",
    ].join(" ");
    o.log.append({ stream: "channel", origin: "user", kind: "job_status", body: { jobId: id(stay), taskId, state: "running", text } as Bodies["job_status"] });
    return true;
  };

  return {
    async report(device, list) {
      for (const p of list) {
        const taskId = o.runner()?.taskAt?.(device, p.cwd);
        const key = taskId && `${taskId} ${staysOf(o.log, taskId).at(-1)?.seq} ${!!p.unit}`;
        if (!key || told.has(key)) continue;
        told.add(key);
        const r = await o.loadout.elsewhere(taskId).catch(() => undefined);
        // Nobody there to read it: what it left running is the partner's to know.
        if (!o.runner()?.tellNext?.(taskId, slowedNote(p, r))) await tell(taskId, r, `${p.what}, which it left running, read and wrote so much that Ducter there couldn't answer; ${p.unit ? "Ducter slows it down" : "Ducter doesn't slow it"}`);
      }
    },

    async ask(taskId) {
      const r = await o.loadout.elsewhere(taskId).catch(() => undefined);
      const smaller = "Do it here in smaller parts, one at a time, or say in your report what it needs.";
      if (!r) return `No other computer of the user's is known to Ducter now. ${smaller}`;
      if (!r.free.length) return `None of the user's other computers is known to have room now. ${smaller}`;
      if (!(await tell(taskId, r, "the task says what comes next needs more than that computer has"))) return `Your partner was told this already while you were on ${r.here.name}, and you are still here. It wasn't told again. ${smaller}`;
      return `Your partner knows now that this needs a computer with more room, and decides whether you go on elsewhere. Until then you stay on ${r.here.name}: go on with what is light, or end your turn. Stop a program that is too heavy here yourself: it wouldn't move with you.`;
    },
  };
}
