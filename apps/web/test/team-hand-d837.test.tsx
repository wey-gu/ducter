// D837: a teammate's ask to hand work to an Auto on the web (the decide row) and the quiet rule
// that takes it on the Auto's page (以后 {name} 交来的都接 / Whatever {name} hands it,
// removable there). Drawn by the real web components, the same harness as doorbell.test.tsx.
import { afterAll, describe, expect, test } from "bun:test";
import type { KeepPage } from "@ducter/protocol";

// ---- a small DOM, just enough for Preact to draw into ----
class Node_ {
  childNodes: Node_[] = [];
  parentNode: Node_ | null = null;
  constructor(public nodeType: number) {}
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): Node_ | null {
    const p = this.parentNode;
    if (!p) return null;
    return p.childNodes[p.childNodes.indexOf(this) + 1] ?? null;
  }
  get previousSibling(): Node_ | null {
    const p = this.parentNode;
    if (!p) return null;
    return p.childNodes[p.childNodes.indexOf(this) - 1] ?? null;
  }
  appendChild(n: Node_) {
    return this.insertBefore(n, null);
  }
  append(...ns: Node_[]) {
    for (const n of ns) this.appendChild(n);
  }
  insertBefore(n: Node_, ref: Node_ | null) {
    if (n.parentNode) n.parentNode.removeChild(n);
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(n);
    else this.childNodes.splice(i, 0, n);
    n.parentNode = this;
    return n;
  }
  removeChild(n: Node_) {
    const i = this.childNodes.indexOf(n);
    if (i >= 0) this.childNodes.splice(i, 1);
    n.parentNode = null;
    return n;
  }
  remove() {
    this.parentNode?.removeChild(this);
  }
  contains(n: Node_ | null): boolean {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }
  addEventListener() {}
  removeEventListener() {}
  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    this.childNodes = [];
    if (v) this.appendChild(new Text_(v));
  }
}
class Text_ extends Node_ {
  constructor(public data: string) {
    super(3);
  }
  override get textContent() {
    return this.data;
  }
  get nodeValue() {
    return this.data;
  }
  set nodeValue(v: string) {
    this.data = v;
  }
}
class El extends Node_ {
  attrs: Record<string, string> = {};
  style: Record<string, unknown> & { setProperty: (k: string, v: string) => void; removeProperty: (k: string) => void };
  dataset: Record<string, string> = {};
  constructor(public localName: string) {
    super(1);
    const st: Record<string, unknown> = {};
    st.setProperty = (k: string, v: string) => void (st[k] = v);
    st.removeProperty = (k: string) => void delete st[k];
    this.style = st as never;
  }
  get nodeName() {
    return this.localName.toUpperCase();
  }
  get children(): El[] {
    return this.childNodes.filter((c): c is El => c instanceof El);
  }
  scrollWidth = 0;
  clientWidth = 0;
  scrollHeight = 0;
  clientHeight = 0;
  offsetWidth = 0;
  offsetHeight = 0;
  scrollTop = 0;
  scrollLeft = 0;
  get tagName() {
    return this.nodeName;
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = String(v);
  }
  getAttribute(k: string) {
    return this.attrs[k] ?? null;
  }
  removeAttribute(k: string) {
    delete this.attrs[k];
  }
  hasAttribute(k: string) {
    return k in this.attrs;
  }
  getBoundingClientRect() {
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  getContext() {
    return { measureText: () => ({ width: 0 }), font: "" } as never;
  }
  focus() {}
  blur() {}
  scrollTo() {}
  scrollIntoView() {}
  animate() {
    return { finished: Promise.resolve(), cancel() {}, onfinish: null };
  }
  closest() {
    return null;
  }
  matches() {
    return false;
  }
  get classList() {
    return { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  /** Every element under this one, depth first. */
  all(): El[] {
    const out: El[] = [];
    const go = (n: Node_) => {
      for (const c of n.childNodes)
        if (c instanceof El) {
          out.push(c);
          go(c);
        }
    };
    go(this);
    return out;
  }
}
const doc = {
  createElement: (n: string) => new El(n),
  createElementNS: (_: string, n: string) => new El(n),
  createTextNode: (s: string) => new Text_(s),
  documentElement: new El("html"),
  body: new El("body"),
  head: new El("head"),
  addEventListener() {},
  removeEventListener() {},
  activeElement: null,
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  visibilityState: "visible",
  hasFocus: () => true,
};
const g = globalThis as Record<string, unknown>;
const had = { document: g.document, matchMedia: g.matchMedia, requestAnimationFrame: g.requestAnimationFrame, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, location: g.location, history: g.history, localStorage: g.localStorage };
let viewportWidth = 1180;
const media = (q: string) => {
  const min = /min-width:\s*(\d+)px/.exec(q);
  const max = /max-width:\s*(\d+)px/.exec(q);
  return min ? viewportWidth >= Number(min[1]) : max ? viewportWidth <= Number(max[1]) : false;
};
g.document ??= doc;
g.matchMedia = (q: string) => ({ matches: media(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
g.requestAnimationFrame ??= (f: () => void) => setTimeout(f, 0);
g.cancelAnimationFrame ??= (h: number) => clearTimeout(h);
g.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
g.IntersectionObserver ??= g.ResizeObserver;
g.addEventListener ??= () => {};
g.removeEventListener ??= () => {};
g.getComputedStyle ??= () => ({ getPropertyValue: () => "", fontSize: "16px", lineHeight: "24px", paddingTop: "0px", paddingBottom: "0px", display: "flex", visibility: "visible" });
g.scrollTo ??= () => {};
g.location = { hash: "", pathname: "/app", href: "http://127.0.0.1/app", search: "" };
g.history = { length: 2, state: null, replaceState() {}, pushState() {}, back() {} };
const mem = new Map<string, string>();
g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), key: (i: number) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };

afterAll(async () => {
  const { A } = await import("../src/app.ts");
  const { Store } = await import("../src/store.ts");
  const { K } = await import("../src/keep.tsx");
  A.S = new Store();
  A.conn = undefined;
  A.onRepaint = undefined;
  A.route = { name: "conv" };
  K.open = "";
  K.pages.clear();
  K.bell = undefined;
  K.bellOpen = false;
  mem.clear();
  Object.assign(g, had);
});



const NOW = new Date().toISOString();
const page = (): KeepPage => ({
  id: "kp1",
  title: "PR 保姆",
  persona: "default",
  life: "on",
  run: "perItem",
  wakes: [{ kind: "arrives" }],
  items: [],
  taskIds: [],
  asks: 0,
  week: 0,
  decisions: [],
  editable: ["said", "title", "until", "speaks", "cap", "address"],
  said: "盯交给你的 PR，修到能合并，绝不自己合并",
  since: NOW,
  rounds: [],
  cap: 10,
  takesFrom: [{ id: "hr_1", chat: "slack", who: "Steam.yang", text: "以后 Steam.yang 交来的都接", at: NOW }],
});

async function draw(k: KeepPage) {
  const { A } = await import("../src/app.ts");
  const { Store } = await import("../src/store.ts");
  const { K, KeepPageView } = await import("../src/keep.tsx");
  const { strings } = await import("../src/i18n.ts");
  const { render, h } = await import("preact");
  A.S = new Store();
  A.L = strings("zh");
  A.send = (() => true) as never;
  A.route = { name: "onhand", full: true };
  A.S.onHand = { tasks: [], counts: { needs_you: 0, working: 0, waiting: 0, done_today: 0 }, waiters: [], keeps: [k] } as never;
  K.open = k.id;
  K.pages.set(k.id, k);
  const root = new El("div");
  render(h(KeepPageView, { room: "full" }), root as never);
  await new Promise((r) => setTimeout(r, 10));
  return { root, A, K, redraw: () => render(h(KeepPageView, { room: "full" }), root as never), done: () => render(null, root as never) };
}

describe("D837: a teammate's ask and the rule it keeps", () => {
  test("the card: who wants what for which Auto, with Take it / Always take / Not now", async () => {
    const { A } = await import("../src/app.ts");
    const { strings } = await import("../src/i18n.ts");
    const { Ask } = await import("../src/views.tsx");
    const { render, h } = await import("preact");
    A.L = strings("zh");
    const d = {
      decisionId: "d_hand",
      question: "Steam.yang 想把 接手 mem#11441 交给 PR 保姆",
      goLabel: "接下",
      holdLabel: "先不",
      defaultOption: "hold",
      reversible: false,
      handFrom: { chat: "slack", who: "Steam.yang", name: "Steam.yang", keepId: "kp1", helper: "h1", auto: "PR 保姆", text: "接手 mem#11441" },
    };
    const conv = new El("div");
    render(h(Ask, { d: d as never }), conv as never);
    await new Promise((r) => setTimeout(r, 10));
    expect(conv.textContent).toContain("Steam.yang 想把 接手 mem#11441 交给 PR 保姆");
    const labels = conv.all().filter((e) => e.localName === "button").map((e) => e.textContent ?? "");
    expect(labels.some((x) => x.includes("接下"))).toBe(true);
    expect(labels.some((x) => x.includes("以后 Steam.yang 交来的都接"))).toBe(true);
    expect(labels.some((x) => x.includes("先不"))).toBe(true);
    render(null, conv as never);
  });

  test("D1302: a push card that one task may go on from says exactly what that lets go, before the choice, and after it", async () => {
    const { A } = await import("../src/app.ts");
    const { strings } = await import("../src/i18n.ts");
    const { Ask, answeredWords } = await import("../src/views.tsx");
    const { render, h } = await import("preact");
    for (const lang of ["zh", "en"] as const) {
      A.L = strings(lang);
      const d = { decisionId: "d_push", taskId: "t1", question: "Push the fix?", goLabel: "Push it", defaultOption: "hold", reversible: false, untrusted: { from: ["account"], step: "branch_push", to: "acme/widget", branch: "fix/one" }, always: { action: "branch_push", where: ["acme/widget"], task: true } };
      const conv = new El("div");
      render(h(Ask, { d: d as never }), conv as never);
      await new Promise((r) => setTimeout(r, 10));
      const text = conv.textContent;
      expect(text).toContain(lang === "zh" ? "它推自己的分支、开和更新自己的 PR 就不再问你" : "it pushes its branch and opens and updates its own PR without asking");
      const labels = conv.all().filter((e) => e.localName === "button").map((e) => e.textContent ?? "");
      expect(labels.some((x) => x.includes(lang === "zh" ? "这个任务以后都直接做" : "Always for this task"))).toBe(true);
      expect(labels.some((x) => x.includes(lang === "zh" ? "以后这类直接做" : "Always do this"))).toBe(false); // never the general one
      expect(answeredWords({ ...d, resolved: { decisionId: "d_push", option: "go", by: "user", always: true } } as never)).toContain(lang === "zh" ? "这个任务推自己的分支" : "this task pushes its branch");
      render(null, conv as never);
    }
  });

  test("the Auto's page: the rule is one quiet line, opened to remove it", async () => {
    const k = page();
    const { root, K, redraw, done } = await draw(k);
    expect(root.textContent).toContain("谁交来的都接");
    expect(root.textContent).toContain("以后 Steam.yang 交来的都接");
    // At rest it is not the edit row's open state: 移除 / Remove is offered only after opening it.
    expect(root.textContent).not.toContain("移除");
    const row = root.all().find((e) => e.localName === "button" && (e.textContent ?? "").includes("以后 Steam.yang 交来的都接"));
    expect(row).toBeTruthy();
    row!.attrs.onClick?.({}) as never;
    K.take = { open: "hr_1", busy: false, error: "" };
    redraw();
    await new Promise((r) => setTimeout(r, 10));
    expect(root.textContent).toContain("移除");
    expect(root.textContent).toContain("留着");
    done();
  });
});
