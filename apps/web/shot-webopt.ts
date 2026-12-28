// D868 (#469): Antigravity's row in this computer's card on the web, its Work on web
// pages too switch off and on. Web at 390 and 1400, zh and en, light and dark, 2x, into
// <DUCTER_SHOTS_DIR>/web. Drives demo-webopt.ts in headless Chrome.
//
//   DUCTER_SHOTS_DIR=.shots/pr483/after DUCTER_CHROME=/path/to/chrome bun apps/web/shot-webopt.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots", "webopt"), "web");
mkdirSync(OUT, { recursive: true });
const CHROME = [process.env.CHROME_PATH, process.env.DUCTER_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p): p is string => !!p && existsSync(p));
if (!CHROME) throw new Error("no Chrome (set DUCTER_CHROME)");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freePort(): Promise<number> {
  for (;;) {
    const p = 17200 + Math.floor(Math.random() * 2000);
    try {
      await fetch(`http://127.0.0.1:${p}/health`, { signal: AbortSignal.timeout(250) });
    } catch {
      return p;
    }
  }
}

async function startDemo(lang: "zh" | "en", port: number, state: string) {
  const dataDir = mkdtempSync(join(tmpdir(), `webopt-${lang}-`));
  const proc = spawn("bun", ["apps/web/demo-webopt.ts"], { cwd: ROOT, env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang, DEMO_WEB: state }, stdio: ["ignore", "pipe", "pipe"] });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return { port, kill: () => (proc.kill("SIGKILL"), rmSync(dataDir, { recursive: true, force: true })) };
    } catch {
      /* starting */
    }
    await sleep(120);
  }
  proc.kill("SIGKILL");
  throw new Error(`demo ${lang} did not start`);
}

async function shot(w: number, lang: "zh" | "en", dark: boolean, demo: { port: number }, state: string) {
  const profile = mkdtempSync(join(tmpdir(), "acpdev-cdp-"));
  const port = 9720 + Math.floor(Math.random() * 400);
  const chrome = spawn(CHROME!, ["--headless=new", "--use-mock-keychain", "--disable-gpu", "--no-sandbox", "--disable-crash-reporter", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
  let ws: WebSocket | undefined;
  try {
    let list: { webSocketDebuggerUrl: string }[] = [];
    for (let i = 0; i < 100; i++) {
      try {
        list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { webSocketDebuggerUrl: string }[];
        if (list.length) break;
      } catch {
        /* opening */
      }
      await sleep(100);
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
    const evalJS = async (expression: string) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 844 : 900, deviceScaleFactor: 2, mobile: false });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    const base = `http://127.0.0.1:${demo.port}/app`;
    await send("Page.navigate", { url: base });
    await sleep(700);
    await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)}); localStorage.setItem("ducter.notify.asked","1")`);
    await send("Page.navigate", { url: "about:blank" });
    await sleep(150);
    await send("Page.navigate", { url: `${base}#settings=devices` });
    await sleep(2600);
    const zh = lang === "zh";
    const click = (sel: string, needle = "") =>
      evalJS(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => !${JSON.stringify(needle)} || (x.innerText||"").includes(${JSON.stringify(needle)}) || (x.getAttribute("aria-label")||"").includes(${JSON.stringify(needle)})); if (!b) return false; b.click(); return true; })()`);
    // Your devices › this computer (the home's own row opens its card), then Antigravity's tile.
    if (!(await evalJS(`!!document.querySelector(".dc-tray")`))) {
      const ok = await click("button, [role=button]", zh ? "我在这台上运行" : "I run here");
      if (!ok) console.log(`[${state}] no home row`);
      await sleep(1200);
    }
    if (!(await click(".coin-tile", "Antigravity"))) console.log(`[${state}] no Antigravity tile`);
    await sleep(900);
    await evalJS(`document.querySelector(".dc-detail")?.scrollIntoView({ block: ${JSON.stringify(w < 500 ? "start" : "center")} })`);
    // The detail's own box, for the 2x crop.
    const box = await evalJS(`(() => { const r = document.querySelector(".dc-detail")?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null })()`);
    if (process.env.PROBE) console.log(JSON.stringify(await evalJS(process.env.PROBE)));
    await sleep(Number(process.env.SETTLE_MS ?? 1200));
    const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    const name = `web-webopt-${state}-${w}-${lang}-${dark ? "dark" : "light"}`;
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(png.data, "base64"));
    if (box) {
      const pad = 12;
      const clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.w + pad * 2, height: box.h + pad * 2, scale: 1 };
      const crop = await send("Page.captureScreenshot", { format: "png", fromSurface: true, clip });
      writeFileSync(join(OUT, `${name}-detail@2x.png`), Buffer.from(crop.data, "base64"));
    }
    console.log(name);
  } finally {
    try {
      ws?.close();
    } catch {}
    chrome.kill();
    rmSync(profile, { recursive: true, force: true });
  }
}

// Each state on a fresh demo.
const states = (process.env.STATES ?? "off,on").split(",");
const widths = (process.env.WIDTHS ?? "390,1400").split(",").map(Number);
const langs = (process.env.LANGS ?? "zh,en").split(",") as ("zh" | "en")[];
const modes = (process.env.MODES ?? "light,dark").split(",");
for (const state of states)
  for (const lang of langs) {
    const demo = await startDemo(lang, await freePort(), state);
    try {
      for (const w of widths) for (const m of modes) await shot(w, lang, m === "dark", demo, state);
    } finally {
      demo.kill();
    }
  }
console.log("--- acp devices web shots done ---");
