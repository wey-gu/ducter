// D815: 说一声就改 / Change a setting by saying it. The partner's one verb over the settings in
// Find a setting's index (protocol setting-talk.ts names how each id goes). This file holds what the
// home can set by talk: what each setting is, what it is now and what it takes, as plain facts for
// the model (it picks by meaning, never a phrase list), and the one write: the settings store's
// own set, the same call the Settings UI's settings_set makes. Code guards only the invariants:
// a value outside the setting's own choices changes nothing; a change on D61's floor (letting
// something in) is a card the person taps, never applied from words; a setting that needs a
// sign-in, a key or a pairing is never changed here and the line under the reply opens it instead.
import type { Bodies, LogEvent, PeersSettings, Settings, SettingsPatch, StandingView } from "@ducter/protocol";
import { DEFAULT_AFTER_CHOICES, DEFAULT_PROACTIVE_BUDGET } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { channelOf, DEFAULT_PARTNER } from "@ducter/protocol/src/partners.ts";
import { DEVICE_VALUES, SETTING_TALK } from "@ducter/protocol/src/setting-talk.ts";
import type { SettingsStore } from "./settings.ts";
import type { RulesStore } from "./rules.ts";
import type { StandingStore } from "./standing.ts";

/** One setting the home can change by talk: what it is (for the model), now, its choices, the patch. */
interface Settable {
  what: string;
  now(s: Settings): string;
  values: string;
  patch(v: string, s: Settings): SettingsPatch | undefined;
  /** D61's floor: this change lets something in, so it is a card the person taps. */
  floor?(p: SettingsPatch, s: Settings): boolean;
  /** The floor card's words: the question and what Go does, zh and en. */
  card?: { zh: [string, string]; en: [string, string] };
  /** The patch that puts today's value back (Undo). */
  undo(s: Settings): SettingsPatch;
  /** It can't change right now, and why (memory held off for this run). */
  held?(s: Settings): string | undefined;
}

const ON = ["on", "true", "yes", "1"];
const OFF = ["off", "false", "no", "0", "none"];
const bool = (v: string): boolean | undefined => (ON.includes(v) ? true : OFF.includes(v) ? false : undefined);
const onOff = (b: boolean | undefined) => (b ? "on" : "off");

/** "23:00-08:00", "23:00 to 8:00", "23-8": two clock times; undefined when it isn't. */
/** A floor card's words when the setting names none, and its hold label (D292: a table, not a branch). */
const CARD_WORDS = { zh: ["改这个设置？", "改"], en: ["Change this setting?", "Change it"] } as const;
const HOLD_LABEL = { zh: "先不要", en: "Not now" } as const;
/** D1073: the card for a never-rule the person said to drop: its question (the rules named) and Go. */
const RULE_CARD = {
  zh: { ask: (names: string[]) => `删掉${names.map((n) => `「${n}」`).join("、")}？这是你定的「不用」，删了以后它可能又会被用上。`, go: "删掉" },
  en: { ask: (names: string[]) => `Remove ${names.map((n) => `“${n}”`).join(", ")}? It is a “never” you set; once it's gone, that agent may be used for this work again.`, go: "Remove" },
} as const;

export function parseRange(v: string): { start: string; end: string } | undefined {
  const m = v.match(/^\s*(\d{1,2})(?::(\d{2}))?\s*(?:-|–|—|~|to)\s*(\d{1,2})(?::(\d{2}))?\s*$/i);
  if (!m) return undefined;
  const hh = (h: string, mm?: string) => {
    const H = Number(h);
    const M = Number(mm ?? "0");
    return H <= 23 && M <= 59 ? `${String(H).padStart(2, "0")}:${String(M).padStart(2, "0")}` : undefined;
  };
  const start = hh(m[1]!, m[2]);
  const end = hh(m[3]!, m[4]);
  return start && end && start !== end ? { start, end } : undefined;
}

const BUDGETS: Record<string, number> = { sparing: 2_000_000, usual: 4_000_000, generous: 8_000_000, unlimited: 0 };
const budgetWord = (n: number) => (n === 0 ? "unlimited" : n <= 2_000_000 ? "sparing" : n <= 4_000_000 ? "usual" : "generous");
const PROACTIVE = ["urgent", "three", "useful", "off"] as const;

/** The home's settings that change by talk, by Find a setting's id. */
export const SETTABLE: Record<string, Settable> = {
  notify: {
    what: "notifications on their phone and Mac",
    now: (s) => onOff(s.notify),
    values: "on | off",
    patch: (v) => (bool(v) === undefined ? undefined : { notify: bool(v)! }),
    undo: (s) => ({ notify: s.notify }),
  },
  quiet: {
    what: "quiet hours: no notifications between two times; what came is told after",
    now: (s) => (s.quiet ? `${s.quiet.start}-${s.quiet.end}` : "off"),
    values: "HH:MM-HH:MM | off",
    patch: (v, s) => {
      if (OFF.includes(v)) return { quiet: null };
      const r = parseRange(v);
      return r ? { quiet: { ...r, tz: s.quiet?.tz ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC") } } : undefined;
    },
    undo: (s) => ({ quiet: s.quiet ? { ...s.quiet } : null }),
  },
  proactive: {
    what: "telling them what it notices on its own: urgent = only urgent things, three = up to 3 a day, useful = whenever useful, off = only when they ask",
    now: (s) => s.proactive ?? "three",
    values: PROACTIVE.join(" | "),
    patch: (v) => ((PROACTIVE as readonly string[]).includes(v) ? { proactive: v as (typeof PROACTIVE)[number] } : undefined),
    undo: (s) => ({ proactive: s.proactive ?? "three" }),
  },
  budget: {
    what: "how much noticing things may spend a month (sparing 2M, usual 4M, generous 8M tokens, or unlimited)",
    now: (s) => budgetWord(s.proactiveBudget ?? DEFAULT_PROACTIVE_BUDGET),
    values: Object.keys(BUDGETS).join(" | "),
    patch: (v) => (v in BUDGETS ? { proactiveBudget: BUDGETS[v]! } : undefined),
    undo: (s) => ({ proactiveBudget: s.proactiveBudget ?? DEFAULT_PROACTIVE_BUDGET }),
  },
  wait: {
    what: "how long a question with a default waits for them before the default goes ahead (minutes)",
    now: (s) => String(s.defaultAfterMin),
    values: DEFAULT_AFTER_CHOICES.join(" | "),
    patch: (v) => {
      const n = Number(v.replace(/\s*(m|min|minutes?)$/i, ""));
      return (DEFAULT_AFTER_CHOICES as readonly number[]).includes(n) ? { defaultAfterMin: n } : undefined;
    },
    undo: (s) => ({ defaultAfterMin: s.defaultAfterMin }),
  },
  memory: {
    what: "remembering things in their Nowledge Mem (off: no recall and no saving)",
    now: (s) => onOff(s.memory),
    values: "on | off",
    patch: (v) => (bool(v) === undefined ? undefined : { memory: bool(v)! }),
    undo: (s) => ({ memory: s.memory }),
    held: (s) => (s.memoryPinned ? "memory is held off for this run by how Ducter was started; it can't be turned on here" : undefined),
  },
  handoff: {
    what: "when an AI agent's usage limit runs out, hand the task to another signed-in agent at once instead of waiting",
    now: (s) => onOff(s.limitHandoff),
    values: "on | off",
    patch: (v) => (bool(v) === undefined ? undefined : { limitHandoff: bool(v)! }),
    undo: (s) => ({ limitHandoff: !!s.limitHandoff }),
  },
  autoupdate: {
    what: "update Ducter and its computers by themselves at night",
    now: (s) => onOff(s.autoUpdate),
    values: "on | off",
    patch: (v) => (bool(v) === undefined ? undefined : { autoUpdate: bool(v)! }),
    undo: (s) => ({ autoUpdate: !!s.autoUpdate }),
  },
  peers: {
    what: "Agent messaging: their other AI agents (Claude Code, Codex in their terminal) reach you through Nowledge Bridge",
    now: (s) => (s.peers?.reach === "off" ? "off" : "on"),
    values: "on | off",
    // Only the switch: who is trusted or muted stays as it is (the store keeps a list a patch leaves out).
    patch: (v) => (bool(v) === undefined ? undefined : { peers: { reach: bool(v) ? "own" : "off" } as PeersSettings }),
    // Turning it on lets other agents reach the partner: access granted, so the person's tap.
    floor: (p, s) => p.peers?.reach === "own" && s.peers?.reach === "off",
    card: { zh: ["让你的其他 agent 通过 Nowledge Bridge 找到我？", "打开 Agent 通信"], en: ["Let your other agents reach me through Nowledge Bridge?", "Turn on Agent messaging"] },
    undo: (s) => ({ peers: { reach: s.peers?.reach === "off" ? "off" : "own" } as PeersSettings }),
  },
  nightasks: {
    what: "at night, their tasks may ask teammates' partners questions (knowledge only, never to do anything) and leave them a note for the morning, without asking them first; the morning digest says what was asked and learned",
    now: (s) => onOff(s.peers?.knowledgeAsks),
    values: "on | off",
    patch: (v) => (bool(v) === undefined ? undefined : { peers: { knowledgeAsks: bool(v)! } as PeersSettings }),
    // On, messages go out to other people's agents without a tap: the person's own, on a card.
    floor: (p, s) => p.peers?.knowledgeAsks === true && !s.peers?.knowledgeAsks,
    card: { zh: ["夜里让我替你问同事的伙伴？只问问题，不请他们做事。", "打开"], en: ["Let me ask colleagues' partners for you at night? Questions only, never asks to act.", "Turn it on"] },
    undo: (s) => ({ peers: { knowledgeAsks: !!s.peers?.knowledgeAsks } as PeersSettings }),
  },
  handed: {
    what: "inside work they handed over, a task goes on without asking: pushing its own branch, opening its pull request, comments and checks on it, and questions that don't need their call; never a merge, a message to a person, publishing, deleting, spending or keys (\"ask me first\" about one task or everything is without_asking ask_first, not this)",
    now: (s) => onOff(!!s.handedGo),
    values: "on | off",
    patch: (v) => (bool(v) === undefined ? undefined : { handedGo: bool(v)! }),
    undo: (s) => ({ handedGo: !!s.handedGo }),
  },
  standin: {
    what: "when a task asks something they already answered (their own words in the conversation, the run's thread, or a rule they kept), Ducter answers it in their words, labeled, with Take back; never payments, deleting, skipping checks or OKs that must be theirs",
    now: (s) => onOff(!s.standIn?.off),
    values: "on | off",
    patch: (v) => (bool(v) === undefined ? undefined : { standIn: bool(v) ? {} : { off: true as const } }),
    undo: (s) => ({ standIn: s.standIn?.off ? { off: true as const } : {} }),
  },
};

/** D866: what each device's own setting is, for the model (it picks by meaning). */
const DEVICE_WHAT: Record<string, string> = {
  theme: "light or dark look of the screen",
  uilang: "the language of the app's own words on the screen (menus, buttons, Settings); not the language you reply in, which is partner do=set language",
  density: "how close together an opened task's rows are; not the text size",
  readback: "reading your reply aloud after they say a message by voice",
};
/** The words a model may use for a device value, mapped to the value (the clients' own "auto" is system). */
const DEVICE_ALIAS: Record<string, Record<string, string>> = {
  uilang: { auto: "system" },
  readback: Object.fromEntries([...ON.map((v) => [v, "on"]), ...OFF.map((v) => [v, "off"])]),
};

const WHY_WORDS: Record<string, string> = {
  sign_in: "it needs them to sign in",
  key: "it holds a key, password or card",
  pairing: "it pairs a device or an app with them",
  connect: "it connects one of their accounts",
  install: "it installs something",
  device: "each device keeps its own",
  view: "it is a page to look at, not a choice",
};

/** The table every client's Find a setting index must match (protocol setting-talk.ts). */
export const talkIds = () => Object.keys(SETTING_TALK);

export interface SettingTalk {
  /** What can be set: true world state for the model. */
  list(): unknown;
  /**
   * One change said by the person this turn. persona: whose conversation the line goes under. via: the
   * chat app the person wrote it in (user_msg.via), when not a Ducter app.
   */
  change(a: { id: string; value?: string; persona?: string; replyTo?: number; via?: string }): Record<string, unknown>;
  /** 撤销 / Undo on a fresh line: true when it went back. */
  undo(seq: number): boolean;
  /**
   * D1073 (#782): rules the person said to drop this turn. Their words are the go: gone at once, a
   * line under the reply with Undo. A never-rule loosens a limit they set: a card, and only their Go
   * removes it.
   */
  /** D1282: a permission kept on their words, said under the reply as wide as it is, with Take back. */
  kept(a: { standing: StandingView; persona?: string; replyTo?: number }): void;
  removeRules(a: { ids: string[]; persona?: string; replyTo?: number }): Record<string, unknown>;
  stop(): void;
}

export function createSettingTalk(o: {
  settings: SettingsStore;
  log: LogStore;
  decisions: () => { get(id: string): Bodies["decision"] | undefined } | undefined;
  /** The card's words, in the person's language. */
  lang: () => string;
  /** D1073: Your rules, for a removal said in words. */
  rules?: () => RulesStore | undefined;
  standing?: () => Pick<StandingStore, "revoke"> | undefined;
}): SettingTalk {
  const streamOf = (persona?: string) => channelOf(persona && persona !== DEFAULT_PARTNER ? persona : undefined);
  const said = (persona: string | undefined, body: Bodies["setting_said"]) =>
    o.log.append({ stream: streamOf(persona), origin: "partner", kind: "setting_said", ...(persona && persona !== DEFAULT_PARTNER ? { persona } : {}), body });

  // The floor card's Go: the person's own tap applies the patch through the same write.
  const off = o.log.subscribe((e: LogEvent) => {
    if (e.kind !== "decision_resolved") return;
    const r = e.body as Bodies["decision_resolved"];
    if (r.option !== "go" || r.by !== "user") return;
    const card = o.decisions()?.get(r.decisionId);
    if (card?.rulesRemove?.length) {
      const ids = card.rulesRemove;
      queueMicrotask(() => {
        const store = o.rules?.();
        if (!store) return;
        // D1087 (#782): only the rules still there (one may have gone since the card was asked), said
        // under the card with Undo, as a removal said in words is.
        const gone = store.list().filter((x) => ids.includes(x.id));
        gone.forEach((x) => store.remove(x.id));
        if (gone.length)
          o.log.append({ stream: e.stream, origin: "partner", kind: "setting_said", ...(e.persona ? { persona: e.persona } : {}), body: { id: "rules", did: "removed", rules: gone.map((x) => x.text), restore: gone } });
      });
      return;
    }
    if (!card?.setting) return;
    queueMicrotask(() => o.settings.set(card.setting!.patch));
  });

  const list = () => {
    const s = o.settings.get();
    return {
      canSet: Object.entries(SETTABLE).map(([id, x]) => ({ id, what: x.what, now: x.now(s), values: x.values, ...(x.held?.(s) ? { held: x.held(s) } : {}) })),
      eachDevice: Object.entries(DEVICE_VALUES).map(([id, v]) => ({ id, what: DEVICE_WHAT[id] ?? id, values: v.join(" | ") })),
      textSize: "No text size setting. On the Mac, ⌘+ and ⌘− zoom the window; in a browser or on a phone, its own text size. Say so in one line.",
      otherVerb: Object.fromEntries(Object.entries(SETTING_TALK).filter(([, t]) => t.how === "verb").map(([id, t]) => [id, t.verb])),
      onlyInSettings: {
        ids: Object.entries(SETTING_TALK)
          .filter(([, t]) => t.how === "settings")
          .map(([id]) => id)
          .join(", "),
        how: "Not changed by talk (a sign-in, key, pairing or a list to look at). Still call setting_change with its id: a line under your reply opens it on its row. Then one short line, no steps.",
      },
    };
  };

  return {
    list,
    change(a) {
      const id = a.id.trim().toLowerCase();
      const how = SETTING_TALK[id];
      if (!how) return { ok: false, error: `No setting "${a.id}". Pick by meaning from this list; nothing changed.`, ...list() };
      if (how.how === "verb") return { ok: false, error: `${id} is kept by ${how.verb}: use that instead. Nothing changed here.` };
      if (how.how === "settings") {
        said(a.persona, { id, did: "where", ...(a.replyTo !== undefined ? { replyTo: a.replyTo } : {}) });
        return { ok: false, where: true, note: `Not changed by talk: ${WHY_WORDS[how.why ?? "view"]}. A line under your reply opens it in Settings, on its row. Say so in one short line, plainly; no steps.` };
      }
      const value = (a.value ?? "").trim().toLowerCase();
      if (how.how === "device") {
        const vs = DEVICE_VALUES[id] ?? [];
        const v = DEVICE_ALIAS[id]?.[value] ?? value;
        if (!vs.includes(v)) return { ok: false, error: `${id} takes ${vs.join(" | ")}. Nothing changed.` };
        said(a.persona, { id, did: "device", to: v, ...(a.replyTo !== undefined ? { replyTo: a.replyTo } : {}) });
        // The Ducter app the person wrote from changes it on the line's arrival (its own send's id);
        // a chat app has no screen, so every device offers it on the tap.
        if (a.via)
          return { ok: true, changed: false, device: true, note: `Nothing changed yet: they wrote from ${a.via}, which has no screen to change. Each device keeps its own; in the Ducter app the line under your reply makes the one they tap it on ${v}. Say that in one short sentence, as something they can tap; never "is set" or "switched".` };
        return { ok: true, device: true, note: `Done on the screen they wrote from: it is ${v} as your reply arrives, and a line under your reply already says so with Undo. Say it back in one short sentence about this screen in their words, nothing more: no other devices, no line or button, no Settings.` };
      }
      const x = SETTABLE[id]!;
      const s = o.settings.get();
      const held = x.held?.(s);
      if (held) return { ok: false, error: `Not changed: ${held}. Say so in one line.` };
      if (!value) return { ok: false, error: `Say the value: ${x.values}. It is ${x.now(s)} now.` };
      const p = x.patch(value, s);
      if (!p) return { ok: false, error: `${id} takes ${x.values}; "${a.value}" isn't one. It is ${x.now(s)} now. Nothing changed.` };
      const before = x.now(s);
      // Already so: nothing to change, nothing to undo.
      const would = x.now({ ...s, ...(p as Partial<Settings>) } as Settings);
      if (would === before) return { ok: true, already: true, now: before, note: "Already so. Say it in one short line." };
      if (x.floor?.(p, s)) {
        const lang = o.lang().startsWith("zh") ? "zh" : "en";
        const words = x.card?.[lang] ?? CARD_WORDS[lang];
        const decisionId = "d_" + crypto.randomUUID().replaceAll("-", "").slice(0, 10);
        o.log.append({
          stream: streamOf(a.persona),
          origin: "partner", // asked by the partner's own verb, in its conversation
          kind: "decision",
          ...(a.persona && a.persona !== DEFAULT_PARTNER ? { persona: a.persona } : {}),
          body: {
            decisionId,
            question: words[0],
            goLabel: words[1],
            holdLabel: HOLD_LABEL[lang],
            defaultOption: "hold",
            reversible: false,
            setting: { id, patch: p },
          },
        });
        return { ok: true, changed: false, card: true, note: "Nothing changed: it stays as it is. It lets others in, so a card is on screen and only their own tap changes it. Say that in one short sentence, as unchanged until they tap; never \"is on\", \"set to on\" or \"turned on\"." };
      }
      const undo = x.undo(s);
      o.settings.set(p);
      const now = x.now(o.settings.get());
      said(a.persona, { id, did: "set", undo, ...(a.replyTo !== undefined ? { replyTo: a.replyTo } : {}) });
      return { ok: true, was: before, now, note: "Changed through Settings; a line under your reply says so with Undo. Say it back in one short line in their words, nothing more." };
    },
    removeRules(a) {
      const store = o.rules?.();
      if (!store) return { ok: false, error: "Rules aren't kept here. Nothing changed." };
      const all = store.list();
      const ids = [...new Set(a.ids.map((x) => String(x).trim()).filter(Boolean))];
      const unknown = ids.filter((id) => !all.some((r) => r.id === id));
      if (!ids.length || unknown.length)
        return { ok: false, error: `${ids.length ? `No rule ${unknown.join(", ")}` : "Name the rules by id"}: pick them by id from this list. Nothing changed.`, rules: all.map((r) => ({ id: r.id, text: r.text, ...(r.never ? { never: true } : {}) })) };
      const picked = ids.map((id) => all.find((r) => r.id === id)!);
      const nevers = picked.filter((r) => r.never);
      const plain = picked.filter((r) => !r.never);
      for (const r of plain) store.remove(r.id);
      if (plain.length) said(a.persona, { id: "rules", did: "removed", rules: plain.map((r) => r.text), restore: plain, ...(a.replyTo !== undefined ? { replyTo: a.replyTo } : {}) });
      if (nevers.length) {
        const lang = o.lang().startsWith("zh") ? "zh" : "en";
        o.log.append({
          stream: streamOf(a.persona),
          origin: "partner",
          kind: "decision",
          ...(a.persona && a.persona !== DEFAULT_PARTNER ? { persona: a.persona } : {}),
          body: {
            decisionId: "d_" + crypto.randomUUID().replaceAll("-", "").slice(0, 10),
            question: RULE_CARD[lang].ask(nevers.map((r) => r.text)),
            goLabel: RULE_CARD[lang].go,
            holdLabel: HOLD_LABEL[lang],
            defaultOption: "hold",
            reversible: false,
            rulesRemove: nevers.map((r) => r.id),
          },
        });
      }
      const gone = plain.length ? `Removed ${plain.map((r) => `"${r.text}"`).join(", ")}; a line under your reply says so with Undo.` : "";
      const held = nevers.length ? ` ${nevers.map((r) => `"${r.text}"`).join(", ")} ${nevers.length > 1 ? "are" : "is"} a "never" they set: still there; a card asks and only their tap removes it.` : "";
      return { ok: true, removed: plain.map((r) => r.text), ...(nevers.length ? { card: nevers.map((r) => r.text) } : {}), note: `${gone}${held} Say it back in one short line, in their words; never "removed" for one on the card.`.trim() };
    },
    kept: (a) => void said(a.persona, { id: "standing.kept", did: "kept", kept: a.standing, ...(a.replyTo !== undefined ? { replyTo: a.replyTo } : {}) }),
    undo(seq) {
      const e = o.log.read({ kinds: ["setting_said"], limit: 2000 }).find((x) => x.seq === seq);
      const b = e?.body as Bodies["setting_said"] | undefined;
      if (!e || !b || !((b.did === "set" && b.undo) || (b.did === "removed" && b.restore?.length) || (b.did === "kept" && b.kept))) return false;
      if (o.log.read({ stream: e.stream, kinds: ["setting_said"], fromSeq: seq + 1, limit: 2000 }).some((x) => (x.body as Bodies["setting_said"]).of === seq)) return false;
      if (b.did === "kept") o.standing?.()?.revoke(b.kept!.id);
      else if (b.did === "removed") {
        o.rules?.()?.restore(b.restore!);
        o.log.append({ stream: e.stream, origin: "user", kind: "setting_said", ...(e.persona ? { persona: e.persona } : {}), body: { id: b.id, did: "undone", of: seq, rules: b.rules, ...(b.replyTo !== undefined ? { replyTo: b.replyTo } : {}) } });
        return true;
      } else o.settings.set(b.undo!);
      o.log.append({ stream: e.stream, origin: "user", kind: "setting_said", ...(e.persona ? { persona: e.persona } : {}), body: { id: b.id, did: "undone", of: seq, ...(b.replyTo !== undefined ? { replyTo: b.replyTo } : {}) } });
      return true;
    },
    stop: off,
  };
}
