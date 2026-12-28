// D958: 它替你留意 / Looks out for on 多比's open row in Settings › 伙伴, and the row after one kind
// is taken back, at 390 and 1180, zh and en, light and dark, into .shots/looks-out. Drives the real
// client against demo-looks-out.ts.
//
//   DUCTER_CHROME=/path/to/chrome bun apps/web/shot-looks-out.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "looks-out");
mkdirSync(OUT, { recursive: true });
const CHROME = [process.env.CHROME_PATH, process.env.DUCTER_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p): p is string => !!p && existsSync(p));
if (!CHROME) throw new Error("no Chrome (set DUCTER_CHROME)");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Demo {
  port: number;
  kill: () => void;
}
/** A port nothing answers on now (another demo's server must never stand in for ours). */
async function freePort(): Promise<number> {
  for (;;) {
    const p = 17000 + Math.floor(Math.random() * 2000);
    try {
      await fetch(`http://127.0.0.1:${p}/health`, { signal: AbortSignal.timeout(250) });
    } catch {
      return p;
    }
  }
}
async function startDemo(lang: "zh" | "en", port: number): Promise<Demo> {
  const dataDir = mkdtempSync(join(tmpdir(), `looks-out-${lang}-`));
  const proc = spawn("bun", ["apps/web/demo-looks-out.ts"], {
    cwd: ROOT,
    env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stdout?.on("data", (d: Buffer) => process.env.LOOKS_DEBUG && process.stdout.write(d));
  proc.stderr?.on("data", (d: Buffer) => process.env.LOOKS_DEBUG && process.stderr.write(d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) {
        if (proc.exitCode !== null) throw new Error(`demo ${lang} exited on port ${port} (is another demo running?)`);
        return { port, kill: () => proc.kill("SIGKILL") };
      }
    } catch {
      /* still starting */
    }
    await sleep(120);
  }
  proc.kill("SIGKILL");
  throw new Error(`demo ${lang} did not start`);
}

async function shot(w: number, lang: "zh" | "en", dark: boolean, demo: Demo) {
  const profile = mkdtempSync(join(tmpdir(), "looks-out-cdp-"));
  const port = 9700 + Math.floor(Math.random() * 500);
  const chrome = spawn(CHROME, ["--headless=new", "--use-mock-keychain", "--disable-gpu", "--no-sandbox", "--disable-crash-reporter", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
  let ws: WebSocket | undefined;
  try {
    let list: { webSocketDebuggerUrl: string }[] = [];
    for (let i = 0; i < 80; i++) {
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
    const evalJS = async (expression: string, awaitPromise = false) => (await send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true })).result?.value;

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Page.bringToFront");
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 844 : 900, deviceScaleFactor: 2, mobile: false });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    await send("Page.navigate", { url: `http://127.0.0.1:${demo.port}/app` });
    await sleep(900);
    await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)})`);
    // A fresh home's notification ask is onboarding noise here, not the moment being shot.
    await evalJS(`localStorage.setItem("ducter.notify.asked", "1")`);
    await send("Page.reload", { ignoreCache: true });
    await sleep(2800);
    // Straight to 伙伴, then 多比's row opened (the row is the act).
    await evalJS(`window.ducterCommand && ducterCommand("partner")`);
    await sleep(1400);
    const name = lang === "zh" ? "多比" : "Dobby";
    const opened = await evalJS(`(()=>{const r=[...document.querySelectorAll('.partner-row')].find(x=>(x.textContent||'').includes(${JSON.stringify(name)}));const b=r&&r.querySelector('button');if(!b)return false;b.click();return true})()`);
    if (!opened) throw new Error(`no ${name} row at ${w} ${lang}`);
    await sleep(700);
    const seen = await evalJS(`(()=>{const e=document.querySelector('.partner-looks-out');if(!e)return false;e.scrollIntoView({block:'center'});return true})()`);
    if (!seen) throw new Error(`no 它替你留意 at ${w} ${lang}`);
    await sleep(400);
    const tag = `${w}-${lang}-${dark ? "dark" : "light"}`;
    const save = async (stage: string) => {
      const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
      writeFileSync(join(OUT, `web-${tag}-${stage}.png`), Buffer.from(png.data, "base64"));
      console.log(`web-${tag}-${stage}.png`);
    };
    await save("given");
    // One kind taken back: the chip goes, and the quiet said line names who tells them now.
    await evalJS(`document.querySelector('.partner-looks-out .chip-btn')?.click()`);
    await sleep(900);
    await evalJS(`document.querySelector('.partner-looks-out')?.scrollIntoView({block:'center'})`);
    await sleep(300);
    await save("back");
  } finally {
    try {
      ws?.close();
    } catch {}
    chrome.kill();
    rmSync(profile, { recursive: true, force: true });
  }
}

const demos = new Map<string, Demo>();
try {
  for (const lang of ["zh", "en"] as const) {
    for (const w of [390, 1180]) {
      for (const dark of [false, true]) {
        // A fresh home each time: a take-back changes the record.
        const d = await startDemo(lang, await freePort());
        try {
          await shot(w, lang, dark, d);
        } finally {
          d.kill();
        }
      }
    }
  }
} finally {
  for (const d of demos.values()) d.kill();
}
console.log("--- D958 looks-out shots done ---");
