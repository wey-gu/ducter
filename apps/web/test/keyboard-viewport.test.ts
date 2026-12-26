import { afterEach, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keepAboveKeyboard } from "../src/keyboard.ts";
import { keepEndOnResize, type Metrics } from "../src/follow.ts";

class Events {
  private listeners = new Map<string, Set<() => void>>();
  addEventListener = (type: string, listener: () => void) => {
    const set = this.listeners.get(type) ?? new Set();
    this.listeners.set(type, set);
    set.add(listener);
  };
  fire(type: string) {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }
  count(type: string) {
    return this.listeners.get(type)?.size ?? 0;
  }
}

const g = globalThis as unknown as Record<string, unknown>;
const GLOBALS = ["visualViewport", "document", "innerHeight", "scrollY", "scrollTo", "requestAnimationFrame", "ducterNative", "ducterBridge", "webkit"];
let saved: Map<string, PropertyDescriptor | undefined> | undefined;

function saveGlobals() {
  saved = new Map(GLOBALS.map((key) => [key, Object.getOwnPropertyDescriptor(g, key)]));
}

afterEach(() => {
  for (const [key, descriptor] of saved ?? []) {
    if (descriptor) Object.defineProperty(g, key, descriptor);
    else delete g[key];
  }
  saved = undefined;
});

function browserRig() {
  saveGlobals();
  const vv = Object.assign(new Events(), { height: 844, offsetTop: 0 });
  const values = new Map<string, string>();
  const classes = new Set<string>();
  const root = {
    clientHeight: 844,
    style: {
      setProperty: (key: string, value: string) => void values.set(key, value),
      removeProperty: (key: string) => void values.delete(key),
    },
    classList: {
      add: (name: string) => void classes.add(name),
      remove: (name: string) => void classes.delete(name),
      toggle: (name: string, force: boolean) => (force ? classes.add(name) : classes.delete(name)),
    },
  };
  const scrollIntoView = mock((_options?: { block: string }) => {});
  const input = { tagName: "TEXTAREA", closest: () => ({}), scrollIntoView, style: {} as { touchAction?: string } };
  const documentEvents = new Events();
  const scrollTo = mock(() => {
    g.scrollY = 0;
  });
  Object.assign(g, {
    visualViewport: vv,
    innerHeight: 844,
    scrollY: 0,
    scrollTo,
    requestAnimationFrame: (fn: () => void) => (fn(), 1),
    document: {
      documentElement: root,
      activeElement: input,
      addEventListener: documentEvents.addEventListener,
    },
    ducterNative: undefined,
    ducterBridge: undefined,
    webkit: undefined,
  });
  return { vv, values, classes, documentEvents, scrollIntoView, scrollTo, input };
}

describe("software keyboard viewport", () => {
  test("native iPhone and Android apps never install the browser handlers", () => {
    saveGlobals();
    const vv = new Events();
    g.visualViewport = vv;
    const bridge = { postMessage: () => Promise.resolve() };
    g.webkit = { messageHandlers: { ducter: bridge } };
    g.ducterNative = { platform: "ios", version: "0.1.129" };
    keepAboveKeyboard();
    g.webkit = undefined;
    g.ducterBridge = bridge;
    g.ducterNative = { platform: "android", version: "0.1.129" };
    keepAboveKeyboard();
    expect(vv.count("resize")).toBe(0);
    expect(vv.count("scroll")).toBe(0);
  });

  test("Safari measures every frame but reveals only after settling or on focus", async () => {
    const r = browserRig();
    keepAboveKeyboard();
    r.vv.fire("resize"); // no keyboard: establish the initial geometry
    expect(r.values.get("--kb")).toBe("0px");
    expect(r.values.has("--vvh")).toBe(false);

    r.vv.height = 600;
    r.vv.fire("resize");
    expect(r.values.get("--vvh")).toBe("600px");
    expect(r.classes.has("kb-moving")).toBe(true);
    // D1169: the message box, with nothing more to show, takes no drag; no touch listener says so.
    expect(r.input.style.touchAction).toBe("none");
    expect(r.documentEvents.count("touchmove")).toBe(0);
    r.vv.height = 508;
    // D1132: iOS 27 pans the page up at once and shrinks innerHeight with the keyboard; neither
    // makes the keyboard any smaller.
    r.vv.offsetTop = 336;
    g.innerHeight = 508;
    r.vv.fire("resize");
    for (let i = 0; i < 8; i++) r.vv.fire("scroll");
    expect(r.values.get("--kb")).toBe("336px");
    expect(r.values.get("--vvh")).toBe("508px");
    expect(r.scrollIntoView).not.toHaveBeenCalled();
    expect(r.scrollTo).not.toHaveBeenCalled();

    await Bun.sleep(170);
    expect(r.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(r.scrollTo).not.toHaveBeenCalled();
    expect(r.classes.has("kb-moving")).toBe(false);

    g.scrollY = 9;
    r.documentEvents.fire("focusin");
    expect(r.scrollTo).toHaveBeenCalledTimes(1);
    expect(r.scrollIntoView).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 8; i++) r.vv.fire("scroll");
    expect(r.scrollTo).toHaveBeenCalledTimes(1);
    expect(r.scrollIntoView).toHaveBeenCalledTimes(2);

    r.vv.height = 844;
    r.vv.offsetTop = 0;
    g.innerHeight = 844;
    r.vv.fire("resize");
    expect(r.classes.has("kb")).toBe(false);
    expect(r.classes.has("kb-moving")).toBe(true);
    await Bun.sleep(170);
    expect(r.classes.has("kb-moving")).toBe(false);
    expect(r.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  test("focus reveal does not consume the settled keyboard reveal", async () => {
    const r = browserRig();
    const frames: Array<() => void> = [];
    g.requestAnimationFrame = (fn: () => void) => (frames.push(fn), frames.length);
    keepAboveKeyboard();
    r.vv.fire("resize");
    r.vv.height = 508;
    r.vv.offsetTop = 120;
    r.vv.fire("resize");
    r.documentEvents.fire("focusin");
    for (const frame of frames.splice(0)) frame();
    expect(r.scrollIntoView).toHaveBeenCalledTimes(1);
    r.vv.height = 500;
    r.vv.fire("resize");
    await Bun.sleep(170);
    expect(r.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  test("a conversation resize holds the end without restarting its smooth glide", () => {
    const m = { scrollHeight: 1200, clientHeight: 500 } as Metrics;
    let top = 100;
    Object.defineProperty(m, "scrollTop", {
      get: () => top,
      set: (value: number) => {
        top = Math.min(value, m.scrollHeight - m.clientHeight);
      },
    });
    let glides = 0;
    const glide = () => void glides++;
    expect(keepEndOnResize(m, true, true, 500, glide)).toBe(500);
    expect(glides).toBe(1); // content grew at an unchanged viewport height
    expect(m.scrollTop).toBe(100);

    m.clientHeight = 300; // the keyboard reduced the viewport
    expect(keepEndOnResize(m, true, true, 500, glide)).toBe(300);
    expect(glides).toBe(1);
    expect(m.scrollTop).toBe(900);

    m.scrollTop = 100;
    expect(keepEndOnResize(m, false, true, 500, glide)).toBe(300);
    expect(m.scrollTop).toBe(100);
    expect(glides).toBe(1);
  });

  test("the iPhone shell has one frame writer and moving sheets have no bottom transition", () => {
    const swift = readFileSync(join(import.meta.dir, "../../ios/Ducter/WebShell.swift"), "utf8");
    expect(swift).toContain("shell.web.autoresizingMask = []");
    expect(swift).not.toContain("shell.web.frame =");
    expect(swift.match(/web\.frame = f/g)).toHaveLength(1);
    const css = readFileSync(join(import.meta.dir, "../static/app.css"), "utf8");
    expect(css).toContain("html.kb-moving .sheet-frame { transition: none; }");
    expect(css).toContain("html.kb-moving .ho-sheet { transition: none; }");
  });

  // #446: the page is drawn a keyboard-height low for a frame unless WebKit's focus reveal is
  // undone at once, and hops by the home indicator unless the app hands over the bottom inset.
  test("the iPhone shell keeps the document still and gives the bottom inset with the new size", () => {
    const swift = readFileSync(join(import.meta.dir, "../../ios/Ducter/WebShell.swift"), "utf8");
    expect(swift).toContain("func scrollViewDidScroll(");
    expect(swift).toContain('keyPath == "bounds.origin"');
    expect(swift).toContain("--native-safe-bottom','");
    expect(swift).toContain("removeProperty('--native-safe-bottom')");
    const css = readFileSync(join(import.meta.dir, "../static/app.css"), "utf8");
    expect(css).toContain("--safe-bottom: var(--native-safe-bottom, env(safe-area-inset-bottom, 0px));");
    // Every bottom inset goes through --safe-bottom, so the app's value reaches each of them.
    expect(css.match(/env\(safe-area-inset-bottom/g)).toHaveLength(1);
  });
});
