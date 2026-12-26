// D1021: 拿文件 / Bring files, the home's side. A task needs files that are on another of the
// person's computers (a skill folder, a hand-over note, a git bundle): it calls bring_files with
// where they are; Ducter looks there (they exist, how big, none of them a key or an agent's own
// folder), asks the person on one card, and on their Go reads them there, keeps them in the
// home's media store and sends them to the task as a message, which writes them on the task's own
// computer and names their paths (the D259 path every file a person sends takes). No ssh, no
// shared folder, no path the person has to find. Who judges what (principle 21): the model says
// which files the work needs and where; code checks they are there, that both computers are the
// person's own, that none is on the never-list, and only the person's own tap brings them.
import type { Bodies } from "@ducter/protocol";
import { isOldOp, type LogStore, type WorkerLinks } from "@ducter/protocol/src/internal.ts";
import type { MediaRef } from "@ducter/protocol/src/media.ts";
import type { KeyComputer } from "@ducter/protocol/src/key-copy.ts";
import { BRING_LIMITS, BRING_WORDS, bytesWords, type BringFilesAsk, type BringItem } from "@ducter/protocol/src/bring-files.ts";
import { bringOps } from "@ducter/runner/src/bring-files.ts";
import type { CoreMcpHub } from "./mcp.ts";
import type { Decisions } from "./decisions.ts";
import type { CoreRegistry } from "./registry.ts";

/** Calls an op on a computer ("local" = the home itself). */
export type BringCall = (device: string, op: string, args: object, timeoutMs?: number) => Promise<unknown>;

export interface BringFiles {
  isBringAsk(decisionId: string): boolean;
  /** The person's answer on the card: Go brings them (and tells the task where they are), Hold doesn't. */
  answer(decisionId: string, option: "go" | "hold"): Promise<void>;
}

type Looked = { ok: true; item: BringItem } | { ok: false; path: string; why: string };

const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const offline = (err: unknown) => !!(err as { offline?: boolean })?.offline || /not connected|offline/i.test(String((err as Error)?.message ?? err));

/** How an op is called on one of the person's computers: here itself, or over a worker's link. */
export function computerCall(workers: () => WorkerLinks | undefined): BringCall {
  return async (device, op, args, timeoutMs = 30_000) => {
    if (device === "local") {
      const fn = (bringOps as Record<string, (a: object) => unknown>)[op];
      if (!fn) throw new Error(`unknown op ${op}`);
      return fn(args);
    }
    const link = workers()?.link(device);
    if (!link) throw Object.assign(new Error(`${device} isn't one of your computers`), { notPaired: true });
    if (!link.online()) throw Object.assign(new Error(`${link.name} is not connected`), { offline: true });
    return link.call(op, args, timeoutMs);
  };
}

export function createBringFiles(o: {
  log: LogStore;
  decisions: Decisions;
  tasks: CoreRegistry;
  mcp: CoreMcpHub;
  workers: () => WorkerLinks | undefined;
  homeName: () => string;
  computers: () => { id: string; name: string; online: boolean }[];
  lang: () => string;
  /** The home's media store (a file in, its ref out). */
  media: () => { put(bytes: Uint8Array, o?: { name?: string; from?: { taskId: string }; files?: boolean; sent?: boolean }): MediaRef } | undefined;
  /** Sends the task a message with files (the runner's send). */
  send: (taskId: string, text: string, media: MediaRef[]) => Promise<unknown>;
  /** Test seam: how an op is called on a computer. */
  call?: BringCall;
}): BringFiles {
  const { log, decisions, tasks } = o;
  const lang = (): "zh" | "en" => (o.lang().toLowerCase().startsWith("zh") ? "zh" : "en");

  const call: BringCall = o.call ?? computerCall(o.workers);

  /** A computer by what the model called it: the home's name, a worker's id or name (or part of it). */
  const resolve = (said: string): KeyComputer | undefined => {
    const s = clip(said, 80).toLowerCase();
    if (!s) return undefined;
    const home = o.homeName();
    if (s === "local" || s === "home" || s === home.toLowerCase()) return { device: "local", name: home };
    const ws = o.computers();
    const w = ws.find((c) => c.id.toLowerCase() === s || c.name.toLowerCase() === s) ?? ws.find((c) => c.name.toLowerCase().includes(s) || s.includes(c.name.toLowerCase()));
    return w ? { device: w.id, name: w.name } : undefined;
  };
  const nameOf = (device: string) => (device === "local" ? o.homeName() : (o.computers().find((c) => c.id === device)?.name ?? device));
  const allNames = () => [o.homeName(), ...o.computers().map((c) => c.name)];

  const questionOf = (a: BringFilesAsk, task: string) => {
    const w = BRING_WORDS[lang()];
    const items = a.items.map((it) => w.item(it.name, bytesWords(it.bytes, lang()), it.files)).join(w.sep);
    return `${w.title(task, a.from.name, a.to.name)} ${items}。${w.note}`.replace("。。", "。").replace(/\.。/, ".");
  };

  const bringOf = (decisionId: string): BringFilesAsk | undefined => decisions.get(decisionId)?.bring;
  const running = new Set<string>();

  o.mcp.registerWhen(
    "task",
    "bring_files",
    "Bring files or folders you need from another of the person's computers to the one you run on (a skill folder, a hand-over note, a git bundle), by their full paths there. The person okays it on one card; they come as a new message naming where they are here. Never ssh, copy over the network yourself or ask the person for a path or a shared folder.",
    {
      type: "object",
      properties: {
        from: { type: "string", description: "The computer they are on, by the name Ducter knows it by: MacBook Pro M3" },
        paths: { type: "array", items: { type: "string" }, description: "Full paths there (start with / or ~): ~/skills/cycle-maintenance, ~/work/8182.bundle" },
        why: { type: "string", description: "Why you need them, one line" },
      },
      required: ["from", "paths"],
    },
    async (args, ctx) => {
      const taskId = ctx.taskId!;
      const card = tasks.get(taskId);
      if (!card) throw new Error("this task isn't known to Ducter");
      const device = (card.place as { device?: string } | undefined)?.device || "local";
      const from = resolve(String(args.from ?? ""));
      if (!from) return `"${clip(args.from, 80)}" isn't one of the person's computers. They are: ${allNames().join(", ")}. Call bring_files again with one of these names.`;
      if (from.device === device) return `Those are on this computer already (${from.name}): read them where they are, and copy them into your own folder first if you will change them.`;
      const paths = (Array.isArray(args.paths) ? (args.paths as unknown[]) : [args.paths]).map((p: unknown) => clip(p, 1000)).filter(Boolean);
      if (!paths.length) return "Say which files: their full paths on that computer.";
      if (paths.length > BRING_LIMITS.paths) return `At most ${BRING_LIMITS.paths} paths in one call (a folder counts as one): bring a folder that holds them, or call again for the rest.`;
      let looks: Looked[];
      try {
        looks = ((await call(from.device, "files_look", { paths }, 60_000)) as { looks?: Looked[] })?.looks ?? [];
      } catch (err) {
        if (offline(err)) return `${from.name} isn't connected to Ducter right now, so nothing can come from it. Report blocked saying which files you need from ${from.name}; Ducter tells you when it is back.`;
        if (isOldOp(err)) return `The Ducter on ${from.name} is too old to bring files. Report needs_input asking the person to update Ducter on ${from.name} (one line), then call bring_files again.`;
        return `Ducter couldn't look on ${from.name}: ${clip((err as Error).message, 200)}.`;
      }
      const ok = looks.filter((l): l is Extract<Looked, { ok: true }> => l.ok).map((l) => l.item);
      const refused = looks.filter((l): l is Extract<Looked, { ok: false }> => !l.ok);
      const refusedWords = refused.map((r) => `${r.path} (${r.why})`).join("; ");
      if (!ok.length) return `Nothing to bring from ${from.name}: ${refusedWords}. Check the paths (a full path there), or carry on without them.`;
      const total = ok.reduce((n, it) => n + it.bytes, 0);
      if (total > BRING_LIMITS.total) return `Together that is over ${BRING_LIMITS.total / 1024 / 1024} MB: bring fewer at a time.`;
      // One open card for this task at a time: a second call while it waits waits on the same card.
      const open = tasks.pendingDecisions(taskId).find((id) => decisions.isPending(id) && bringOf(id));
      if (open) return "The person has a card open already for files this task asked for. Wait for it: they come as a new message. Carry on with what doesn't need them, or end your turn.";
      const why = clip(args.why, 300);
      const w = BRING_WORDS[lang()];
      const ask: BringFilesAsk = { from, to: { device, name: nameOf(device) }, items: ok, ...(why ? { why } : {}), labels: { go: w.go, hold: w.hold } };
      const q = { id: "bring-files", text: questionOf(ask, card.title || "this task"), blocking: true, reversible: true, bring: ask };
      const body: Bodies["report"] = { taskId, state: "needs_input", summary: `Needs files from ${from.name}: ${ok.map((i) => i.name).join(", ")}.`, questions: [q], evidence: [] };
      log.append({ persona: card.persona, stream: `task:${taskId}`, origin: "task", kind: "report", body });
      tasks.setState(taskId, "needs_you", (card.residency as never) ?? "hot");
      return (
        `Asked the person on a card to bring ${ok.map((i) => i.name).join(", ")} from ${from.name}.` +
        (refused.length ? ` Not asked: ${refusedWords}.` : "") +
        " They come as a new message naming where they are on this computer. Until then carry on with what doesn't need them, or end your turn (no report needed); don't ask for them again."
      );
    },
    (ctx) => {
      const c = ctx.taskId ? tasks.get(ctx.taskId) : undefined;
      return !!c && c.place.kind !== "browser";
    },
  );

  return {
    isBringAsk: (decisionId) => !!bringOf(decisionId),
    async answer(decisionId, option) {
      const d = decisions.get(decisionId);
      const a = d?.bring;
      if (!a || !d.taskId) throw new Error("that isn't a bring card");
      if (!decisions.isPending(decisionId)) throw new Error("that card was answered already");
      if (option === "hold") {
        decisions.decide(decisionId, "hold");
        return;
      }
      if (running.has(decisionId)) return;
      running.add(decisionId);
      try {
        const store = o.media();
        if (!store) throw new Error("the home's file store isn't ready");
        const refs: MediaRef[] = [];
        const failed: string[] = [];
        for (const it of a.items) {
          try {
            const r = (await call(a.from.device, "files_pack", { path: it.path }, 5 * 60_000)) as { name?: string; data?: string };
            const bytes = new Uint8Array(Buffer.from(String(r?.data ?? ""), "base64"));
            refs.push(store.put(bytes, { name: String(r?.name || it.name), from: { taskId: d.taskId }, files: true, sent: true }));
          } catch (err) {
            failed.push(`${it.name} (${offline(err) ? `${a.from.name} isn't connected` : clip((err as Error).message, 160)})`);
          }
        }
        const tars = a.items.some((it) => it.kind === "dir");
        const text =
          (refs.length
            ? `The person brought these from ${a.from.name} for you: copies, the originals there are unchanged.` + (tars ? " A .tar is a folder: unpack it where you need it (tar -xf <its path> -C <folder>)." : "")
            : `Nothing could be brought from ${a.from.name}.`) + (failed.length ? ` Not brought: ${failed.join("; ")}.` : "");
        // Answered first, so the card is gone when the message wakes the task.
        decisions.decide(decisionId, "go", undefined, { brought: true });
        await o.send(d.taskId, text, refs);
      } finally {
        running.delete(decisionId);
      }
    },
  };
}
