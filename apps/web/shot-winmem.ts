// D983: the Nowledge Mem row on a Windows computer for tasks, web and phone, from the real
// page against demo-worker-mem.ts (a pretend worker over the real socket; nothing installed or
// redeemed): win_before (the lone "}" the core used to show), win_tools (signed in, Claude Code
// left), win_done (both connected). Headless Chrome over CDP at 390 and 1400, zh and en, light and
// dark, 2x; into .shots/winmem.
//   bun run build:web && bun apps/web/shot-winmem.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "winmem");
mkdirSync(OUT, { recursive: true });
const CHROME = [process.env.CHROME_PATH, process.env.DUCTER_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p): p is string => !!p && existsSync(p));
if (!CHROME) throw new Error("no Chrome (set DUCTER_CHROME)");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const STATES = ["win_before", "win_tools", "win_done"] as const;

async function startDemo(lang: "zh" | "en", port: number) {
  const dataDir = mkdtempSync(join(tmpdir(), `winmem-${lang}-`));
  const proc = spawn(process.execPath, ["apps/web/demo-worker-mem.ts"], { cwd: ROOT, env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_CTL_PORT: String(port + 1), DEMO_MEM: "win_before", DEMO_LANG: lang }, stdio: ["ignore", "pipe", "pipe"] });
  proc.stderr?.on("data", (d: Buffer) => process.env.WM_DEBUG && process.stderr.write(d));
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

async function shoot(w: number, lang: "zh" | "en", dark: boolean, port: number) {
  const phone = w < 500;
  const profile = mkdtempSync(join(tmpdir(), "winmem-cdp-"));
  const dbg = 9400 + Math.floor(Math.random() * 500);
  const chrome = spawn(CHROME!, ["--headless=new", "--use-mock-keychain", "--disable-gpu", "--no-sandbox", "--disable-crash-reporter", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", `--user-data-dir=${profile}`, `--remote-debugging-port=${dbg}`, "about:blank"], { stdio: "ignore" });
  let ws: WebSocket | undefined;
  try {
    let list: { webSocketDebuggerUrl: string; type: string }[] = [];
    for (let i = 0; i < 80 && !list.length; i++) {
      try {
        list = ((await (await fetch(`http://127.0.0.1:${dbg}/json/list`)).json()) as typeof list).filter((x) => x.type === "page");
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
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: phone ? 844 : 900, deviceScaleFactor: 2, mobile: phone });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    const tag = `${w}-${dark ? "dark" : "light"}-${lang}`;
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/app` });
    await sleep(800);
    await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)})`);
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/app` });
    await sleep(2000);
    await evalJS(`window.ducterCommand && ducterCommand("devices")`);
    for (let i = 0; i < 40 && !(await evalJS(`[...document.querySelectorAll("button,[role=button]")].some((b)=>b.textContent.includes("haswell"))`)); i++) await sleep(250);
    await evalJS(`(() => { const b=[...document.querySelectorAll("button,[role=button]")].find((b)=>b.textContent.includes("haswell") && b.getBoundingClientRect().height>0); b && b.click(); })()`);
    await sleep(1200);
    for (const s of STATES) {
      await fetch(`http://127.0.0.1:${port + 1}/mem?state=${s}`, { method: "POST" });
      await sleep(900);
      await evalJS(`document.querySelector(".wmem")?.scrollIntoView({block:"center"})`);
      await sleep(400);
      const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
      writeFileSync(join(OUT, `web-${s}-${tag}.png`), Buffer.from(png.data, "base64"));
      const r = (await evalJS(`(() => { const e=document.querySelector(".wmem"); if(!e) return null; const b=e.getBoundingClientRect(); return {x:b.x,y:b.y,w:b.width,h:b.height}; })()`)) as { x: number; y: number; w: number; h: number } | null;
      if (r) {
        const clip = { x: Math.max(0, r.x - 16), y: Math.max(0, r.y - 16), width: Math.min(w, r.w + 32), height: r.h + 32, scale: 1 };
        const c = await send("Page.captureScreenshot", { format: "png", fromSurface: true, clip });
        writeFileSync(join(OUT, `web-${s}-${tag}-crop.png`), Buffer.from(c.data, "base64"));
      } else console.log(`  (no .wmem at ${s} ${tag})`);
      console.log(`web-${s}-${tag}.png`);
    }
  } finally {
    try {
      ws?.close();
    } catch {}
    chrome.kill();
    rmSync(profile, { recursive: true, force: true });
  }
}

let n = 0;
for (const lang of ["zh", "en"] as const) {
  for (const w of [390, 1400]) {
    for (const dark of [false, true]) {
      if (process.env.WM_W && Number(process.env.WM_W) !== w) continue;
      const demo = await startDemo(lang, 17600 + 2 * (n++ % 30));
      try {
        await shoot(w, lang, dark, demo.port);
      } finally {
        demo.kill();
      }
    }
  }
}
console.log("--- winmem web shots done ---");
