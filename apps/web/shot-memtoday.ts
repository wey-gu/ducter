// D905: Settings › 记忆's 让你别的 AI 知道我手上在忙什么 / Let your other AI tools know
// what I'm working on, on the web and phone client from the real page: off (the default), turned on
// (with the partner's word), turned off again, and held off when the pretend nmem has no
// `working-memory patch`. Headless Chrome over CDP against demo.ts with DEMO_MEM=cloud and
// DEMO_MEMTODAY=old for the held state, at 320, 390 and 1000, zh and en, light and dark, 2x; each
// PNG and a crop of the two Mem switches into .shots/wm-section/web.
//   bun run build:web && bun apps/web/shot-memtoday.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "wm-section", "web");
mkdirSync(OUT, { recursive: true });
const CHROME = [process.env.CHROME_PATH, process.env.DUCTER_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p): p is string => !!p && existsSync(p));
if (!CHROME) throw new Error("no Chrome (set DUCTER_CHROME)");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Mode = "new" | "old";
interface Demo {
  port: number;
  kill: () => void;
}
async function startDemo(lang: "zh" | "en", mode: Mode, port: number): Promise<Demo> {
  const dataDir = mkdtempSync(join(tmpdir(), `memtoday-${lang}-`));
  const proc = spawn("bun", ["apps/web/demo.ts"], {
    cwd: ROOT,
    env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang, DEMO_MEM: "cloud", ...(mode === "old" ? { DEMO_MEMTODAY: "old" } : {}) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stdout?.on("data", (d: Buffer) => process.env.MT_DEBUG && process.stdout.write(d));
  proc.stderr?.on("data", (d: Buffer) => process.env.MT_DEBUG && process.stderr.write(d));
  for (let i = 0; i < 300; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return { port, kill: () => (proc.kill("SIGKILL"), rmSync(dataDir, { recursive: true, force: true })) };
    } catch {
      /* still starting */
    }
    await sleep(120);
  }
  proc.kill("SIGKILL");
  throw new Error(`demo ${lang} did not start`);
}

async function shoot(w: number, lang: "zh" | "en", dark: boolean, demo: Demo, mode: Mode) {
  const profile = mkdtempSync(join(tmpdir(), "memtoday-cdp-"));
  const port = 9400 + Math.floor(Math.random() * 500);
  const chrome = spawn(CHROME!, ["--headless=new", "--use-mock-keychain", "--disable-gpu", "--no-sandbox", "--disable-crash-reporter", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
  let ws: WebSocket | undefined;
  try {
    let list: { webSocketDebuggerUrl: string }[] = [];
    for (let i = 0; i < 80 && !list.length; i++) {
      try {
        list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { webSocketDebuggerUrl: string }[];
      } catch {
        /* opening */
      }
      if (!list.length) await sleep(100);
    }
    if (!list.length) throw new Error("Chrome did not open its debugger");
    ws = new WebSocket(list[0]!.webSocketDebuggerUrl);
    await new Promise<void>((ok, bad) => (ws!.addEventListener("open", () => ok()), ws!.addEventListener("error", () => bad(new Error("debugger socket failed")))));
    let id = 0;
    const waiters = new Map<number, (v: any) => void>();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(String(e.data)) as { id?: number; result?: unknown; error?: unknown };
      if (m.id && waiters.has(m.id)) (waiters.get(m.id)!(m.error ?? m.result), waiters.delete(m.id));
    });
    const send = (method: string, params: Record<string, unknown> = {}) =>
      new Promise<any>((ok) => {
        const n = ++id;
        waiters.set(n, ok);
        ws!.send(JSON.stringify({ id: n, method, params }));
      });
    const evalJS = async (expression: string) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 844 : 900, deviceScaleFactor: 2, mobile: false });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    await send("Page.navigate", { url: `http://127.0.0.1:${demo.port}/app` });
    await sleep(800);
    await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)})`);
    await send("Page.navigate", { url: `http://127.0.0.1:${demo.port}/app#settings=memory` });
    await sleep(2900);
    const tag = `${w}-${lang}-${dark ? "dark" : "light"}`;
    // The crop: D822's row and this one under it, the partner's word when it is there.
    const snap = async (name: string) => {
      await sleep(400);
      await evalJS(`document.querySelector(".mem-today").scrollIntoView({block:"center"})`);
      await sleep(200);
      const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
      writeFileSync(join(OUT, `web-${name}-${tag}.png`), Buffer.from(png.data, "base64"));
      const r = (await evalJS(`(() => { const a=document.querySelector(".mem-talk").getBoundingClientRect(); const t=document.querySelector(".mem-today"); let b=t.getBoundingClientRect(); const n=t.nextElementSibling; if(n && n.getBoundingClientRect().height>0 && !n.classList.contains("chat-row")) b=n.getBoundingClientRect(); return {x:Math.min(a.x,b.x),y:a.y,w:Math.max(a.right,b.right)-Math.min(a.x,b.x),h:b.bottom-a.y}; })()`)) as { x: number; y: number; w: number; h: number };
      const pad = 12;
      const clip = { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: Math.min(w, r.w + pad * 2), height: r.h + pad * 2, scale: 1 };
      const c = await send("Page.captureScreenshot", { format: "png", fromSurface: true, clip });
      writeFileSync(join(OUT, `web-${name}-${tag}-crop.png`), Buffer.from(c.data, "base64"));
      console.log(`web-${name}-${tag}.png`);
    };
    for (let i = 0; i < 100 && !(await evalJS(`!!document.querySelector(".mem-today")`)); i++) {
      // A demo slow to send its Memory frame: the page is loaded again once.
      if (i === 40) (await send("Page.reload"), await sleep(2500));
      // Settings opened on its list (a phone width, or before the page read its address): Memory is tapped, as a person would.
      if (i === 4 || i === 20) await evalJS(`(() => { const want=${JSON.stringify(lang === "zh" ? "记忆" : "Memory")}; const e=[...document.querySelectorAll("button, a, [role=button], .chat-row")].find((x)=>x.textContent.trim().startsWith(want) && x.getBoundingClientRect().height>0); e && e.click(); return !!e; })()`);
      await sleep(300);
    }
    if (!(await evalJS(`!!document.querySelector(".mem-today")`))) throw new Error(`no row at ${tag}: ${String(await evalJS("document.body.innerText")).slice(-400)}`);
    if (mode === "old") {
      for (let i = 0; i < 20 && !(await evalJS(`!!document.querySelector(".mem-today input[role=switch]:disabled")`)); i++) await sleep(300);
      await snap("held");
      return;
    }
    await snap("off");
    await evalJS(`document.querySelector(".mem-today input[role=switch]").click()`);
    await sleep(700);
    await snap("on");
    await evalJS(`document.querySelector(".mem-today input[role=switch]").click()`);
    await sleep(700);
    await snap("off-again");
  } finally {
    try {
      ws?.close();
    } catch {}
    chrome.kill();
    rmSync(profile, { recursive: true, force: true });
  }
}

let n = 0;
for (const mode of ["new", "old"] as const) {
  for (const lang of ["zh", "en"] as const) {
    for (const w of [1000, 390, 320]) {
      for (const dark of [false, true]) {
        if (w === 320 && dark) continue;
        if (process.env.MT_W && Number(process.env.MT_W) !== w) continue;
        if (process.env.MT_LANG && process.env.MT_LANG !== lang) continue;
        const demo = await startDemo(lang, mode, 7971 + (n++ % 20));
        try {
          await shoot(w, lang, dark, demo, mode);
        } finally {
          demo.kill();
        }
      }
    }
  }
}
console.log("--- memtoday web shots done ---");
