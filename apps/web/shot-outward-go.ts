// D984: the #669 card (push the branch and open the PR) on the web and phone, from the real page
// against demo-outward-go.ts: DEMO_CASE left (another AI's finding still open) and unread (no look
// read it). Run it here for "after"; copy the demo and this script into a main checkout for
// "before" (OG_TAG=before). Headless Chrome over CDP at 390 and 1400, zh and en, light and dark,
// 2x, plus a crop of the card; into .shots/outward-go.
//   bun run build:web && OG_TAG=after bun apps/web/shot-outward-go.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "outward-go");
mkdirSync(OUT, { recursive: true });
const CHROME = [process.env.CHROME_PATH, process.env.DUCTER_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p): p is string => !!p && existsSync(p));
if (!CHROME) throw new Error("no Chrome (set DUCTER_CHROME)");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const CASES = ["left", "unread"] as const;
const TAG = process.env.OG_TAG ?? "after";

async function startDemo(lang: "zh" | "en", port: number, kase: string) {
  const dataDir = mkdtempSync(join(tmpdir(), `outgo-${lang}-`));
  const proc = spawn(process.execPath, ["apps/web/demo-outward-go.ts"], { cwd: ROOT, env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_CASE: kase, DEMO_LANG: lang }, stdio: ["ignore", "pipe", "pipe"] });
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

async function shoot(w: number, lang: "zh" | "en", dark: boolean, port: number, kase: string) {
  const phone = w < 500;
  const profile = mkdtempSync(join(tmpdir(), "outgo-cdp-"));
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
    // The card: from the partner's message to the box under its Go button (the default line).
    const GO = lang === "zh" ? "推上去并开 PR" : "Push and open PR";
    const box = `(() => { const vis=(e)=>e && e.getBoundingClientRect().height>0; const go=[...document.querySelectorAll("button")].find((b)=>vis(b) && b.textContent.includes(${JSON.stringify(GO)})); if(!go) return null; let card=go.parentElement; while(card && card.getBoundingClientRect().height < go.getBoundingClientRect().height*2.2) card=card.parentElement; const msg=[...document.querySelectorAll("p,div")].filter((e)=>vis(e) && e.children.length<4 && /改好了|fix is in/.test(e.textContent) && e.getBoundingClientRect().bottom <= go.getBoundingClientRect().top && !e.closest("[class*=composer]")).pop(); const a=card.getBoundingClientRect(); const b=msg ? msg.closest("[class*=bubble],[class*=msg]")?.getBoundingClientRect() ?? msg.getBoundingClientRect() : a; return { scroll: card, x: Math.min(a.x,b.x), y: Math.min(a.y,b.y), r: Math.max(a.right,b.right), b: Math.max(a.bottom,b.bottom) }; })()`;
    for (let i = 0; i < 40 && !(await evalJS(`!!${box}`)); i++) await sleep(250);
    await evalJS(`${box}?.scroll.scrollIntoView({block:"center"})`);
    await sleep(600);
    const name = `web-${TAG}-${kase}-${tag}`;
    const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(png.data, "base64"));
    const r = (await evalJS(`(() => { const e=${box}; return e ? {x:e.x,y:e.y,w:e.r-e.x,h:e.b-e.y} : null; })()`)) as { x: number; y: number; w: number; h: number } | null;
    if (r) {
      const clip = { x: Math.max(0, r.x - 16), y: Math.max(0, r.y - 16), width: Math.min(w - Math.max(0, r.x - 16), r.w + 32), height: r.h + 32, scale: 1 };
      const c = await send("Page.captureScreenshot", { format: "png", fromSurface: true, clip });
      writeFileSync(join(OUT, `${name}-crop.png`), Buffer.from(c.data, "base64"));
    } else console.log(`  (no card at ${name})`);
    console.log(`${name}.png`);
  } finally {
    try {
      ws?.close();
    } catch {}
    chrome.kill();
    rmSync(profile, { recursive: true, force: true });
  }
}

let n = 0;
for (const kase of CASES) {
  for (const lang of ["zh", "en"] as const) {
    for (const w of [390, 1400]) {
      for (const dark of [false, true]) {
        const demo = await startDemo(lang, 17600 + 2 * (n++ % 30), kase);
        try {
          await shoot(w, lang, dark, demo.port, kase);
        } finally {
          demo.kill();
        }
      }
    }
  }
}
console.log("--- outward-go web shots done ---");
