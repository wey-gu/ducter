// D975: the person's order of partners on the web and phone client, from the real
// page against demo-407.ts (four partners): beside the conversation at 1400 (the grip under the
// pointer, a row dragged by the mouse, dropped), Settings › Partner › Your partners (the grips, a
// row dragged by its grip, dropped), and a phone's list at 390 (a finger holds a row, drags it,
// lets go). Headless Chrome over CDP, zh and en, light and dark, 2x; into .shots/partner-order.
// PO_BEFORE=1 shoots the resting places only (for the page before the change).
//   bun run build:web && bun apps/web/shot-partner-order.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "partner-order");
const BEFORE = process.env.PO_BEFORE === "1";
mkdirSync(OUT, { recursive: true });
const CHROME = [process.env.CHROME_PATH, process.env.DUCTER_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p): p is string => !!p && existsSync(p));
if (!CHROME) throw new Error("no Chrome (set DUCTER_CHROME)");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Box = { x: number; y: number; w: number; h: number };

async function startDemo(lang: "zh" | "en", port: number) {
  const dataDir = mkdtempSync(join(tmpdir(), `partner-order-${lang}-`));
  const proc = spawn(process.execPath, ["apps/web/demo-407.ts"], { cwd: ROOT, env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang }, stdio: ["ignore", "pipe", "pipe"] });
  proc.stderr?.on("data", (d: Buffer) => process.env.PO_DEBUG && process.stderr.write(d));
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
  const profile = mkdtempSync(join(tmpdir(), "partner-order-cdp-"));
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
    if (phone) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    const tag = `${w}-${dark ? "dark" : "light"}-${lang}`;
    const shot = async (name: string) => {
      await sleep(120);
      const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
      writeFileSync(join(OUT, `${BEFORE ? "before-" : ""}web-${name}-${tag}.png`), Buffer.from(png.data, "base64"));
      console.log(`${BEFORE ? "before-" : ""}web-${name}-${tag}.png`);
    };
    const box = async (sel: string, i = 0): Promise<Box | null> =>
      (await evalJS(`(() => { const e=document.querySelectorAll(${JSON.stringify(sel)})[${i}]; if(!e) return null; const b=e.getBoundingClientRect(); return {x:b.x,y:b.y,w:b.width,h:b.height}; })()`)) as Box | null;
    const order = async (sel: string) => (await evalJS(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e)=>e.getAttribute("data-partner-slot")).join(",")`)) as string;
    const mouse = (type: string, x: number, y: number) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
    const touch = (type: string, x: number, y: number) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
    // A drag of the row at `sel`[i] by dy: press at its middle (or its grip), six moves (frames 2, 4, 6
    // shot), let go; a finger holds first.
    const drag = async (name: string, at: Box, dy: number, by: "mouse" | "touch") => {
      const x = at.x + at.w / 2;
      const y = at.y + at.h / 2;
      if (by === "mouse") await mouse("mousePressed", x, y);
      else await touch("touchStart", x, y);
      if (by === "touch") await sleep(450);
      for (let s = 1; s <= 6; s++) {
        if (by === "mouse") await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: y + (dy * s) / 6, button: "left", buttons: 1 });
        else await touch("touchMove", x, y + (dy * s) / 6);
        await sleep(60);
        if (s % 2 === 0) await shot(`${name}-2-drag${s}`);
      }
      if (by === "mouse") await mouse("mouseReleased", x, y + dy);
      else await touch("touchEnd", x, y + dy);
      await sleep(500);
      await shot(`${name}-3-dropped`);
    };
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/app` });
    await sleep(800);
    await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)})`);
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/app${phone ? "#partners" : ""}`});
    for (let i = 0; i < 60 && !(await evalJS(`document.querySelectorAll(".pl-item, .pl-rows > li:not(.pl-knob)").length >= 4`)); i++) {
      // A phone opens on the conversation when the hash is read before the partners come: ask again.
      if (phone && i % 8 === 7) await evalJS(`location.hash = ""; location.hash = "#partners"`);
      await sleep(250);
    }
    await sleep(1200);
    const rows = ".pl-rows > li:not(.pl-knob)";
    const rowStep = async () => {
      const a = await box(rows, 0);
      const b = await box(rows, 1);
      return a && b ? b.y - a.y : 70;
    };
    // The list: beside the conversation on a computer, the level above it on a phone.
    await shot("list-1-rest");
    if (!BEFORE) {
      const r1 = await box(rows, 1);
      if (!phone && r1) {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: r1.x + r1.w / 2, y: r1.y + r1.h / 2 });
        await sleep(300);
        await shot("list-1-hover");
      }
      const r0 = await box(rows, 0);
      if (r0) await drag("list", phone ? { ...r0, x: r0.x + 40, w: 60 } : r0, 2 * (await rowStep()) + 6, phone ? "touch" : "mouse");
      console.log(`  list order now: ${await order(rows)}`);
    }
    // Settings › Partner › Your partners.
    await evalJS(`window.ducterCommand && ducterCommand("partner")`);
    for (let i = 0; i < 40 && !(await evalJS(`!!document.querySelector(".partners-set .partner-row")`)); i++) await sleep(250);
    await evalJS(`document.querySelector(".partners-set")?.scrollIntoView({block:"start"})`);
    await sleep(700);
    await shot("settings-1-rest");
    if (!BEFORE) {
      const settingsRows = ".partners-set .partner-row[data-partner-slot]";
      const g = await box(".partners-set .drag-grip", 3);
      const a = await box(settingsRows, 2);
      const b = await box(settingsRows, 3);
      if (g && a && b) await drag("settings", g, -2 * (b.y - a.y) - 6, phone ? "touch" : "mouse");
      console.log(`  settings order now: ${await order(settingsRows)}`);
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
      if (process.env.PO_W && Number(process.env.PO_W) !== w) continue;
      if (process.env.PO_LANG && process.env.PO_LANG !== lang) continue;
      const demo = await startDemo(lang, 17500 + (n++ % 40));
      try {
        await shoot(w, lang, dark, demo.port);
      } finally {
        demo.kill();
      }
    }
  }
}
console.log("--- partner order web shots done ---");
