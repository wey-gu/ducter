// D838 (#437): pictures of 在对话里找 / Find in the conversation, from the real web client in
// headless Chrome: the field, results, All partners, nothing found, a landed message, and the
// ⌘K group. Web 390 and 1180, zh and en, light and dark, into .shots/conv-find/web/.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const out = resolve(process.env.CONVFIND_OUT ?? ".shots/conv-find/web");
const urls = {
  zh: process.env.CONVFIND_URL_ZH ?? "http://127.0.0.1:7978/app",
  en: process.env.CONVFIND_URL_EN ?? "http://127.0.0.1:7979/app",
};
const chrome = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter((x): x is string => !!x && existsSync(x))[0];
if (!chrome) throw new Error("no Chrome here for the web pictures");

type State = "back" | "backhits" | "empty" | "results" | "all" | "none" | "landed" | "palette";

const wait = (ms: number) => Bun.sleep(ms);

async function shot(w: number, lang: "zh" | "en", dark: boolean, state: State) {
  const dir = join(tmpdir(), `ducter-convfind-${process.pid}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  const port = 9800 + Math.floor(Math.random() * 500);
  const proc = Bun.spawn([chrome, "--headless=new", "--use-mock-keychain", "--disable-gpu", "--no-sandbox", "--disable-crash-reporter", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`, "about:blank"], { stdout: "ignore", stderr: "ignore" });
  let ws: WebSocket | undefined;
  try {
    let list: { webSocketDebuggerUrl: string }[] = [];
    for (let i = 0; i < 80; i++) {
      try {
        list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { webSocketDebuggerUrl: string }[];
        if (list.length) break;
      } catch {}
      await wait(100);
    }
    if (!list.length) throw new Error("Chrome did not open its debugger");
    ws = new WebSocket(list[0]!.webSocketDebuggerUrl);
    await new Promise<void>((ok, bad) => {
      ws!.addEventListener("open", () => ok());
      ws!.addEventListener("error", () => bad(new Error("debugger socket failed")));
    });
    let id = 0;
    const waiters = new Map<number, (v: any) => void>();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(String(e.data)) as { id?: number; result?: unknown; error?: unknown };
      if (m.id && waiters.has(m.id)) {
        waiters.get(m.id)!(m.error ?? m.result);
        waiters.delete(m.id);
      }
    });
    const send = (method: string, params: Record<string, unknown> = {}) =>
      new Promise<any>((ok, bad) => {
        const n = ++id;
        waiters.set(n, (v) => (v && typeof v === "object" && "code" in v && "message" in v ? bad(new Error(String((v as { message: string }).message))) : ok(v)));
        ws!.send(JSON.stringify({ id: n, method, params }));
      });
    const evalJS = async (expression: string, awaitPromise = false) => (await send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true })).result?.value;

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 844 : 900, deviceScaleFactor: 2, mobile: w < 500 });
    await send("Emulation.setTouchEmulationEnabled", { enabled: w < 500, maxTouchPoints: w < 500 ? 5 : 1 });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    await send("Page.navigate", { url: urls[lang] });
    await wait(900);
    await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)}); localStorage.removeItem("ducter.theme");`);
    await send("Page.reload", { ignoreCache: true });
    await wait(1400);
    const ready = await evalJS(`new Promise((ok) => { const t = Date.now(); const tick = () => { if (document.querySelector(".top .who .name") && document.querySelector(".scroll")) return ok(true); if (Date.now() - t > 15000) return ok(false); requestAnimationFrame(tick); }; tick(); })`, true);
    if (!ready) throw new Error(`the app never drew at ${w} ${lang} ${state}`);
    const label = lang === "zh" ? "在对话里找" : "Find in the conversation";
    if (w < 500) {
      const clicked = await evalJS(`(() => { const b = [...document.querySelectorAll("header.top button")].find((x) => x.getAttribute("aria-label") === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
      if (!clicked) {
        const labels = await evalJS(`JSON.stringify([...document.querySelectorAll("header.top button")].map((x) => x.getAttribute("aria-label") || x.textContent))`);
        throw new Error(`no magnifier in the phone header (${lang}): ${labels}`);
      }
    } else {
      await evalJS(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: true, bubbles: true }))`);
    }
    await wait(500);
    const opened = await evalJS(`!!document.querySelector(".conv-find-sheet")`);
    if (!opened) throw new Error(`the find sheet did not open at ${w} ${lang}`);
    const type = async (q: string) => {
      await evalJS(`(() => { const i = document.querySelector("#conv-find"); if (!i) return false; const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; s.call(i, ${JSON.stringify(q)}); i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
      await evalJS(`new Promise((ok) => { const t = Date.now(); const tick = () => { if (document.querySelector(".cf-hit") || document.querySelector(".cf-none")) return ok(true); if (Date.now() - t > 8000) return ok(false); requestAnimationFrame(tick); }; tick(); })`, true);
      await wait(350);
    };
    const zh = lang === "zh";
    if (state === "empty") await wait(200);
    else if (state === "none") {
      await type("zzzz-nothing");
      await wait(400);
    } else if (state === "back" || state === "backhits") {
      // D1326: two letters no index knows, in a conversation longer than the home looks back: none found, and a few.
      await type(state === "back" ? "qz" : "jx");
      await wait(900);
    } else if (state === "palette") {
      await evalJS(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
      await wait(350);
      await evalJS(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
      await wait(250);
      await evalJS(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }))`);
      await wait(350);
      await evalJS(`(() => { const i = document.querySelector(".palette .sw-in"); if (!i) return false; const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; s.call(i, "greenhouse"); i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
      await wait(900);
    } else {
      await type("greenhouse");
      if (state === "all") {
        await evalJS(`(() => { const b = document.querySelector(".cf-all input[role=switch]"); if (!b) return false; b.click(); return true; })()`);
        await wait(900);
      }
      if (state === "landed") {
        const clicked = await evalJS(`(() => { const b = document.querySelector(".cf-hit"); if (!b) return false; b.click(); return true; })()`);
        if (!clicked) {
          const why = await evalJS(`JSON.stringify({ input: document.querySelector("#conv-find")?.value, hits: document.querySelectorAll(".cf-hit").length, text: document.querySelector(".cf-results")?.innerText?.slice(0, 300) })`);
          throw new Error(`no hit to land on (${lang}): ${why}`);
        }
        await wait(600);
      }
    }
    await wait(350);
    const name = `web-${w}-${lang}-${dark ? "dark" : "light"}-${state}.png`;
    const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    writeFileSync(join(out, name), Buffer.from(png.data, "base64"));
    console.log(name);
    void zh;
  } finally {
    try {
      ws?.close();
    } catch {}
    proc.kill();
  }
}

mkdirSync(out, { recursive: true });
const states = (process.env.CONVFIND_STATES?.split(",") ?? ["empty", "results", "all", "none", "landed", "palette"]) as State[];
for (const w of [1180, 390]) {
  for (const lang of ["zh", "en"] as const) {
    for (const dark of [false, true]) {
      for (const state of states) {
        await shot(w, lang, dark, state);
      }
    }
  }
}
