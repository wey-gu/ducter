// D815: 说一声就改. The line under the partner's reply after a setting said in the chat: under the
// last reply to that message, only until the person speaks again; Undo sends setting_undo; a taken-back
// line says so alone; the look is this device's own tap; a sign-in opens its row in Settings.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Bodies, LogEvent } from "@ducter/protocol";
import { strings } from "../src/i18n.ts";
import { setFindWords } from "../src/i18n-setfind.ts";

type V = { type: unknown; props: { children?: unknown; onClick?: () => void; class?: string } } | string | number | null | undefined | boolean | V[];
const flat = (v: V): string => (v == null || typeof v === "boolean" ? "" : typeof v === "string" || typeof v === "number" ? String(v) : Array.isArray(v) ? v.map(flat).join("|") : flat(v.props.children as V));
const buttons = (v: V, out: { text: string; onClick: () => void }[] = []) => {
  if (Array.isArray(v)) v.forEach((x) => buttons(x, out));
  else if (v && typeof v === "object") {
    if (v.type === "button") out.push({ text: flat(v), onClick: v.props.onClick! });
    buttons(v.props.children as V, out);
  }
  return out;
};

const ev = (seq: number, kind: string, body: unknown, origin = "partner"): LogEvent => ({ seq, ts: new Date(0).toISOString(), stream: "channel", origin, kind, body }) as LogEvent;

describe("the setting line", () => {
  test("zh and en name the same keys", () => {
    const zh = Object.keys(setFindWords.zh).filter((k) => k.startsWith("setsaid."));
    expect(zh.length).toBe(23);
    expect(Object.keys(setFindWords.en).filter((k) => k.startsWith("setsaid.")).sort()).toEqual(zh.sort());
  });

  test("under the reply while fresh, with Undo; taken back it says so alone; gone once the person speaks", async () => {
    const { A } = await import("../src/app.ts");
    const { SetLine, setLinesFor } = await import("../src/set-said.tsx");
    A.L = strings("zh");
    const sent: unknown[] = [];
    const send = A.send;
    (A as any).send = (f: unknown) => sent.push(f);
    try {
      A.settings = { notify: true, quiet: { start: "23:00", end: "08:00", tz: "Asia/Shanghai" } } as any;
      A.S.applyEvent(ev(10, "user_msg", { text: "晚上 11 点到早上 8 点别吵我" }, "user"));
      A.S.applyEvent(ev(11, "setting_said", { id: "quiet", did: "set", replyTo: 10, undo: { quiet: null } } satisfies Bodies["setting_said"]));
      A.S.applyEvent(ev(12, "ai_msg", { text: "好，23:00 到 08:00 我不吵你。", replyTo: 10 }));
      const reply = A.S.channel.find((e) => e.ai?.replyTo === 10)!;
      const ls = setLinesFor(reply);
      expect(ls.map((l) => l.seq)).toEqual([11]);
      const v = SetLine({ n: ls[0]! }) as V;
      expect(flat(v)).toContain("改好了「免打扰」");
      expect(flat(v)).toContain("23:00 到 08:00");
      const [undo] = buttons(v);
      expect(undo!.text).toBe("撤销");
      undo!.onClick();
      expect(sent).toEqual([{ t: "setting_undo", seq: 11 }]);
      A.S.applyEvent(ev(13, "setting_said", { id: "quiet", did: "undone", of: 11, replyTo: 10 }, "user"));
      const after = SetLine({ n: ls[0]! }) as V;
      expect(flat(after)).toBe("改回去了「免打扰」");
      expect(buttons(after)).toEqual([]);
      A.S.applyEvent(ev(14, "user_msg", { text: "谢谢" }, "user"));
      expect(setLinesFor(reply)).toEqual([]);
    } finally {
      (A as any).send = send;
    }
  });

  test("D1073: a rule dropped by talk: its own words, Undo sends setting_undo, taken back says so alone", async () => {
    const { A } = await import("../src/app.ts");
    const { SetLine } = await import("../src/set-said.tsx");
    A.L = strings("zh");
    const sent: unknown[] = [];
    const send = A.send;
    (A as any).send = (f: unknown) => sent.push(f);
    try {
      const n = { seq: 31, id: "rules", did: "removed" as const, rules: ["后端的事 → Codex"], replyTo: 30 };
      const v = SetLine({ n }) as V;
      expect(flat(v)).toBe("删掉了规则|「后端的事 → Codex」|撤销");
      buttons(v)[0]!.onClick();
      expect(sent).toEqual([{ t: "setting_undo", seq: 31 }]);
      A.S.applyEvent(ev(32, "setting_said", { id: "rules", did: "undone", of: 31, replyTo: 30, rules: ["后端的事 → Codex"] }, "user"));
      const after = SetLine({ n }) as V;
      expect(flat(after)).toBe("放回去了规则|「后端的事 → Codex」");
      expect(buttons(after)).toEqual([]);
      A.L = strings("en");
      expect(flat(SetLine({ n: { ...n, seq: 33 } }) as V)).toBe("Removed from your rules|“后端的事 → Codex”|Undo");
    } finally {
      (A as any).send = send;
    }
  });

  test("the look: this device's own tap; a chat app: opened in Settings", async () => {
    const { A } = await import("../src/app.ts");
    const { SetLine } = await import("../src/set-said.tsx");
    A.L = strings("en");
    const dark = SetLine({ n: { seq: 21, id: "theme", did: "device", to: "dark" } }) as V;
    expect(flat(dark)).toContain("“Light and dark” is per device");
    expect(buttons(dark).map((b) => b.text)).toEqual(["Make it dark here"]);
    const tg = SetLine({ n: { seq: 22, id: "telegram", did: "where" } }) as V;
    expect(flat(tg)).toContain("“Telegram” is yours to set up");
    expect(buttons(tg).map((b) => b.text)).toEqual(["Open in Settings"]);
  });
});

// D866: the interface language, an opened task's density and reading aloud are each
// device's own: the page the words were sent from changes at once with Undo; another page offers it.
describe("a device's own setting said in the chat", () => {
  // This device's own choices live in its storage: a fresh one here, the shared one put back.
  const g = globalThis as any;
  const had = g.localStorage;
  beforeAll(() => {
    const mem = new Map<string, string>();
    g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), key: (i: number) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
  });
  afterAll(() => {
    g.localStorage = had;
  });

  test("sent from this page: changed here at once, once; Undo puts this page's value back", async () => {
    const { A } = await import("../src/app.ts");
    const { SetLine, applyOwnLines } = await import("../src/set-said.tsx");
    const { savedDensity, setDensity } = await import("../src/settings-more.tsx");
    const { readbackOn, setReadbackOn } = await import("../src/voice.tsx");
    A.setUiLang("zh");
    setDensity("comfortable");
    setReadbackOn(false);
    const mine = A.cid("p");
    const evs = [
      ev(40, "user_msg", { text: "界面换成英文，紧凑一点，回答读给我听", clientId: mine }, "user"),
      ev(41, "setting_said", { id: "uilang", did: "device", to: "en", replyTo: 40 }),
      ev(42, "setting_said", { id: "density", did: "device", to: "compact", replyTo: 40 }),
      ev(43, "setting_said", { id: "readback", did: "device", to: "on", replyTo: 40 }),
    ];
    for (const e of evs) A.S.applyEvent(e);
    applyOwnLines(evs);
    expect(A.uiLang).toBe("en");
    expect(savedDensity()).toBe("compact");
    expect(readbackOn()).toBe(true);
    const lang = SetLine({ n: { seq: 41, id: "uilang", did: "device", to: "en", replyTo: 40 } }) as V;
    expect(flat(lang)).toContain("Changed “Language” here");
    expect(flat(lang)).toContain("English");
    const [undo] = buttons(lang);
    expect(undo!.text).toBe("Undo");
    undo!.onClick();
    expect(A.uiLang).toBe("zh");
    expect(flat(SetLine({ n: { seq: 41, id: "uilang", did: "device", to: "en", replyTo: 40 } }) as V)).toBe("这台改回去了「界面语言」");
    // Arriving again (a reconnect) changes nothing twice.
    applyOwnLines(evs);
    expect(A.uiLang).toBe("zh");
    setDensity("comfortable");
    setReadbackOn(false);
  });

  test("sent elsewhere (another page, a chat app): this page only offers it, on the tap", async () => {
    const { A } = await import("../src/app.ts");
    const { SetLine, applyOwnLines } = await import("../src/set-said.tsx");
    const { savedDensity, setDensity } = await import("../src/settings-more.tsx");
    const { readbackOn, setReadbackOn } = await import("../src/voice.tsx");
    A.setUiLang("en");
    setDensity("comfortable");
    setReadbackOn(true);
    const evs = [
      ev(50, "user_msg", { text: "紧凑一点，别读出来了", clientId: "p1-other-1" }, "user"),
      ev(51, "setting_said", { id: "density", did: "device", to: "compact", replyTo: 50 }),
      ev(52, "setting_said", { id: "readback", did: "device", to: "off", replyTo: 50 }),
    ];
    for (const e of evs) A.S.applyEvent(e);
    applyOwnLines(evs);
    expect(savedDensity()).toBe("comfortable");
    expect(readbackOn()).toBe(true);
    const d = SetLine({ n: { seq: 51, id: "density", did: "device", to: "compact", replyTo: 50 } }) as V;
    expect(flat(d)).toContain("“An opened task” is per device");
    const [go] = buttons(d);
    expect(go!.text).toBe("Make it compact here");
    go!.onClick();
    expect(savedDensity()).toBe("compact");
    expect(flat(SetLine({ n: { seq: 51, id: "density", did: "device", to: "compact", replyTo: 50 } }) as V)).toContain("Here: Compact");
    expect(buttons(SetLine({ n: { seq: 52, id: "readback", did: "device", to: "off", replyTo: 50 } }) as V).map((b) => b.text)).toEqual(["Stop reading aloud here"]);
    // A value this page doesn't have is never drawn as a tap: the line opens Settings instead.
    expect(buttons(SetLine({ n: { seq: 53, id: "uilang", did: "device", to: "fr" } }) as V).map((b) => b.text)).toEqual(["Open in Settings"]);
    setDensity("comfortable");
    A.setUiLang("auto");
  });
});

describe("a permission just kept (D1282)", () => {
  test("the step and exactly how wide, in Settings' own words; Take back; taken back it says so alone", async () => {
    const { A } = await import("../src/app.ts");
    const { SetLine, setLinesFor } = await import("../src/set-said.tsx");
    A.L = strings("zh");
    const sent: unknown[] = [];
    const send = A.send;
    (A as any).send = (f: unknown) => sent.push(f);
    try {
      const kept = { id: "st_1", action: "branch_push", text: "都推吧，别问了", createdAt: "2026-12-30T10:00:00Z" } as const;
      A.S.applyEvent(ev(60, "user_msg", { text: "都推吧，别问了" }, "user"));
      A.S.applyEvent(ev(61, "setting_said", { id: "standing.kept", did: "kept", kept, replyTo: 60 } satisfies Bodies["setting_said"]));
      A.S.applyEvent(ev(62, "ai_msg", { text: "好，以后我直接推。", replyTo: 60 }));
      const [line] = setLinesFor(A.S.channel.find((e) => e.ai?.replyTo === 60)!);
      expect(flat(SetLine({ n: line! }) as V)).toContain("在所有任务里");
      expect(flat(SetLine({ n: { ...line!, kept: { ...kept, orgs: ["acme"] } } }) as V)).toContain("acme");
      const [back] = buttons(SetLine({ n: line! }) as V);
      expect(back!.text).toBe("收回");
      back!.onClick();
      expect(sent).toEqual([{ t: "setting_undo", seq: 61 }]);
      A.S.applyEvent(ev(63, "setting_said", { id: "standing.kept", did: "undone", of: 61, replyTo: 60 }, "user"));
      expect(buttons(SetLine({ n: line! }) as V)).toEqual([]);
    } finally {
      (A as any).send = send;
    }
  });
});

describe("the floor's card", () => {
  test("Go says the action whole: 打开 Agent 通信, never a bare 好", async () => {
    const { goLabel } = await import("../src/views.tsx");
    const d = { decisionId: "d_1", question: "让你的其他 agent 通过 Nowledge Bridge 找到我？", goLabel: "打开 Agent 通信", defaultOption: "hold", reversible: false, setting: { id: "peers", patch: { peers: { reach: "own" } } } } as any;
    expect(goLabel(d)).toBe("打开 Agent 通信");
  });
  test("D1164: a task that kept stopping: 换 Codex 接着做, whole", async () => {
    const { goLabel, answeredWords } = await import("../src/views.tsx");
    expect(answeredWords({ decisionId: "d_1", question: "", goLabel: "换 Codex 接着做", holdLabel: "先停着", stalled: { n: 3 }, resolved: { decisionId: "d_1", option: "hold", by: "user" } } as any)).toBe("你说：先停着");
    expect(goLabel({ decisionId: "d_1", question: "换 Codex 接着做吗？", goLabel: "换 Codex 接着做", defaultOption: "hold", reversible: true, stalled: { n: 3 } } as any)).toBe("换 Codex 接着做");
  });
});
