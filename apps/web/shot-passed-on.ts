// The Slack-thread switch (hel, 2026-12-10) on the web: the default's conversation with the line
// under the person's words that 小玛 has it ("from"), and 小玛's conversation with where the words
// came from and the link to Slack ("to"). Drives the real client against demo-passed-on.ts in
// headless Chrome over CDP, at 320, 390, 1000 and 1400, zh and en, light and dark, into
// .shots/slack-thread-e2e/web.
//
//   DUCTER_CHROME=/path/to/chrome bun apps/web/shot-passed-on.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "slack-thread-e2e", "web");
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
  const dataDir = mkdtempSync(join(tmpdir(), `passed-on-${lang}-`));
  const proc = spawn("bun", ["apps/web/demo-passed-on.ts"], {
    cwd: ROOT,
    env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stdout?.on("data", (d: Buffer) => process.env.PASSED_ON_DEBUG && process.stdout.write(d));
  proc.stderr?.on("data", (d: Buffer) => process.env.PASSED_ON_DEBUG && process.stderr.write(d));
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

async function shot(w: number, lang: "zh" | "en", dark: boolean, side: "from" | "to", demo: Demo) {
  const profile = mkdtempSync(join(tmpdir(), "passed-on-cdp-"));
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
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 760 : 820, deviceScaleFactor: 2, mobile: w < 500 });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    await send("Page.navigate", { url: `http://127.0.0.1:${demo.port}/app` });
    await sleep(900);
    await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)})`);
    // A fresh home's notification ask is onboarding noise here, not the moment being shot.
    await evalJS(`localStorage.setItem("ducter.notify.asked", "1")`);
    if (side === "to") await evalJS(`localStorage.setItem("ducter.partner", "p2")`);
    await send("Page.reload", { ignoreCache: true });
    await sleep(2800);
    // The moment is in the conversation: its card and the bar's count.
    const ok = await evalJS(`!!document.querySelector(".subject-card") || !!document.querySelector(".conv") || document.body.innerText.length > 0`);
    if (!ok) throw new Error(`the app drew nothing at ${w} ${lang}`);
    await evalJS(`new Promise((ok)=>setTimeout(ok,300))`, true);
    if (side === "from") {
      // The line sits close under the person's words: report the gap so a change that loosens it shows.
      const gap = await evalJS(`(() => { const u = document.querySelector(".passed-under"); const m = u && u.previousElementSibling; if (!u || !m) return "none"; const b = [...m.querySelectorAll(".user")].pop() || m; return Math.round(u.getBoundingClientRect().top - b.getBoundingClientRect().bottom) + "px"; })()`);
      console.log(`gap ${w} ${lang}: ${gap}`);
    }
    const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    const name = `web-${side}-${w}-${lang}-${dark ? "dark" : "light"}.png`;
    writeFileSync(join(OUT, name), Buffer.from(png.data, "base64"));
    console.log(name);
  } finally {
    try {
      ws?.close();
    } catch {}
    chrome.kill();
    rmSync(profile, { recursive: true, force: true });
  }
}

const demos = new Map<string, Demo>();
async function demoFor(lang: "zh" | "en") {
  let d = demos.get(lang);
  if (!d) {
    d = await startDemo(lang, await freePort());
    demos.set(lang, d);
  }
  return d;
}
try {
  for (const w of (process.env.PASSED_ON_WIDTHS ?? "320,390,1000,1400").split(",").map(Number)) {
    for (const lang of ["zh", "en"] as const) {
      for (const dark of [false, true]) {
        for (const side of ["from", "to"] as const) await shot(w, lang, dark, side, await demoFor(lang));
      }
    }
  }
} finally {
  for (const d of demos.values()) d.kill();
}
console.log("--- passed-on web shots done ---");
