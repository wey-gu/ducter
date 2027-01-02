// D1315: a task that turned out too heavy for the computer it is on. Two ways in:
//  - that computer held one of its programs back so that Ducter could answer (home-first.ts): the task
//    hears it once, with what was measured and which of the person's other computers has room;
//  - the task says so itself, with its saved progress (checkpoint's `needs_room`).
// Ducter moves it there itself only where nothing of the person's stands against it: no folder or branch to
// carry out of the computer, not where they said it should run, an agent there that can take it. Everything else
// goes to the partner as one fact; moving is then its task_switch, with the same questions as ever. No new card.
import type { Bodies } from "@ducter/protocol";
import type { LogStore, Runner, SlowedProgram } from "@ducter/protocol/src/internal.ts";
import { NO_ROOM_SUFFIX, BODY_NOTE_PREFIX, type Loadout, type RoomElsewhere } from "./loadout.ts";
import type { CoreRegistry } from "./registry.ts";

const gb = (b: number) => (b >= 10 * 2 ** 30 ? `${Math.round(b / 2 ** 30)} GB` : `${(b / 2 ** 30).toFixed(1)} GB`);
const withRoom = (r: RoomElsewhere) => (r.free.length ? `The user's other computers with room now: ${r.free.map((c) => `${c.name}${c.memFree !== undefined ? ` (${gb(c.memFree)} memory free)` : ""}`).join(", ")}.` : "None of the user's other computers is known to have room for it now.");

/** What a task hears when one of its programs is held back. */
export function slowedNote(p: SlowedProgram, r: RoomElsewhere | undefined): string {
  const where = r?.here.name ?? "the computer you run on";
  return (
    `From Ducter, about where you work: your program ${p.what}${p.unit ? ` (${p.unit})` : ""} reads and writes the disk of ${where} (${gb(p.memTotal)} memory) so hard, ${gb(p.perS * 60)} a minute, that Ducter there could no longer answer. ` +
    `Ducter now pauses it a few seconds at a time, so it goes on, much slower, and nothing of it is lost; that ends by itself once there is room. ` +
    `A program that reads this much usually has too little memory and reads the same files again and again: then it won't get done here. ${r ? withRoom(r) : ""} ` +
    `If the work fits here in a smaller form (fewer jobs at once, one part at a time), do that. ` +
    (r?.free.length ? `If it doesn't, stop the program yourself and call checkpoint with where you stand and needs_room: true: Ducter sees to it that this task goes on where there is room, or tells your partner. ` : "") +
    `This needs no reply and no mention to the user.`
  );
}

const WHY: Record<NonNullable<RoomElsewhere["why"]>, string> = {
  folder: "it works in a folder on that computer, so it can't move",
  branch: "moving a code task pushes its branch",
  browser: "it uses a browser or an app, and what is signed in there may differ",
  chosen: "the user's own choice or rule put it there",
  outside: "it began from somebody else's words",
  bound: "the user said where it may run",
  agent: "its agent and model can't take it on a computer with room",
  none: "no other computer has room now",
};

export interface NoRoom {
  /** What a computer ("local": the home) holds back now. */
  report(device: string, list: SlowedProgram[]): Promise<void>;
  /** A task says that what comes next needs more than its computer has: what it reads back. */
  ask(taskId: string): Promise<string>;
}

export function createNoRoom(o: { log: LogStore; tasks: CoreRegistry; loadout: Pick<Loadout, "elsewhere" | "switchTask">; runner: () => Runner | undefined; /** The answer reaches the task before its session closes to move. */ soon?: (fn: () => void) => void }): NoRoom {
  const now = new Map<string, SlowedProgram[]>();
  const told = new Set<string>();
  const moving = new Set<string>();
  const soon = o.soon ?? ((fn) => void (setTimeout(fn, 1_500) as { unref?: () => void }).unref?.());
  const at = (device: string, p: SlowedProgram) => o.runner()?.taskAt?.(device, p.cwd);

  /** One fact for the partner, once a task: it wakes, and what it does goes its usual ways. */
  const tell = (taskId: string, r: RoomElsewhere | undefined, how: string) => {
    const jobId = `${BODY_NOTE_PREFIX}${taskId}${NO_ROOM_SUFFIX}`;
    if (o.log.read({ stream: "channel", kinds: ["job_status"], limit: 500 }).some((e) => (e.body as Bodies["job_status"]).jobId === jobId)) return;
    const text =
      `this task turned out too heavy for ${r?.here.name ?? "its computer"}${r?.here.memTotal ? ` (${gb(r.here.memTotal)} memory)` : ""}: ${how}. ${r ? withRoom(r) : ""} ` +
      `Ducter didn't move it by itself${r?.why ? `: ${WHY[r.why]}` : ""}. If moving it is right, task_switch with device does it, with its files and conversation and the usual question where one is due. Nothing has failed: say nothing to the user unless they have to decide something.`;
    o.log.append({ stream: "channel", origin: "user", kind: "job_status", body: { jobId, taskId, state: "running", text } as Bodies["job_status"] });
  };

  return {
    async report(device, list) {
      now.set(device, list);
      for (const p of list) {
        const taskId = at(device, p);
        if (!taskId || told.has(taskId)) continue;
        told.add(taskId);
        const r = await o.loadout.elsewhere(taskId).catch(() => undefined);
        const busy = o.runner()?.tellNext?.(taskId, slowedNote(p, r));
        // Nobody there to read it: what it left running is the partner's to know.
        if (!busy) tell(taskId, r, `${p.what}, which it left running, read and wrote ${gb(p.movedB)} and kept Ducter there from answering, so Ducter slows it down`);
      }
    },

    async ask(taskId) {
      const card = o.tasks.get(taskId);
      const r = await o.loadout.elsewhere(taskId).catch(() => undefined);
      if (!card || !r) return "There is no other computer to go on at: do it here in smaller parts, one at a time.";
      if (moving.has(taskId)) return "It is moving already: end your turn now.";
      const device = card.place.device || "local";
      const mine = (now.get(device) ?? now.get(r.here.id) ?? []).find((p) => at(device, p) === taskId);
      // Only what was measured counts: a computer with room is no reason to move.
      if (r.here.room && !mine && !told.has(taskId)) return `${r.here.name} has room now (${r.here.memFree !== undefined ? `${gb(r.here.memFree)} memory free` : "as far as Ducter knows"}): go on here.`;
      if (mine) return `Not yet: ${mine.what}${mine.unit ? ` (${mine.unit})` : ""} was still running here a moment ago, and it doesn't move with you. Stop it, then call checkpoint with needs_room again in half a minute.`;
      if (!r.free.length) return `None of the user's other computers is known to have room now. Do it here in smaller parts, one at a time, or say in your report what it needs.`;
      if (!r.to) {
        tell(taskId, r, "the task says what comes next needs more than that computer has");
        return `Your partner knows now that this needs a computer with more room (Ducter can't move it by itself: ${r.why ? WHY[r.why] : "nothing there can take it"}). Go on with what is light here, or end your turn; if it moves, you go on there with your files and this conversation.`;
      }
      const to = r.to;
      moving.add(taskId);
      soon(() => {
        void o.loadout
          .switchTask(taskId, card.harness, card.model, o.runner(), to.id, undefined, "room")
          .catch((err) => ({ ok: false, message: (err as Error).message }))
          .then(async (res) => {
            moving.delete(taskId);
            if (res.ok) return void told.delete(taskId);
            tell(taskId, { ...r, why: undefined }, `it asked to go on elsewhere and the move to ${to.name} didn't go through (${res.message ?? "no reason given"})`);
            await o.runner()?.send(taskId, `From Ducter: the move to ${to.name} didn't go through (${res.message ?? "no reason given"}). You are still on ${r.here.name}: go on with what fits here.`, undefined, "ducter", undefined, undefined, { cause: "goes_on" });
          })
          .catch((err) => console.warn(`[no-room] ${taskId}:`, (err as Error).message));
      });
      return `Ducter moves this task to ${to.name}${to.memFree !== undefined ? ` (${gb(to.memFree)} memory free)` : ""} now, with its files and this conversation. End your turn; you go on there.`;
    },
  };
}
