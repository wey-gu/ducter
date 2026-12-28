// D839: the web's card for a teammate's ask and the Auto's quiet rule, real client in headless
// Chrome. States: the card in 等你 (card), the Auto's page with the rule at rest (rule), and the
// rule opened to 移除 / Remove (rule-open). At 390 and 1180, zh and en, light and dark; each PNG
// under 4096 px, into .shots/team-hand/web.
//
//   DUCTER_CHROME=/path/to/chrome bun apps/web/shot-team-hand.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "team-hand", "web");
mkdirSync(OUT, { recursive: true });
const CHROME = [process.env.CHROME_PATH, process.env.DUCTER_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p): p is string => !!p && existsSync(p));
if (!CHROME) throw new Error("no Chrome (set DUCTER_CHROME)");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

interface Demo {
  port: number;
  keep: string;
  kill: () => void;
}
async function startDemo(lang: "zh" | "en", port: number): Promise<Demo> {
  const dataDir = mkdtempSync(join(tmpdir(), `team-hand-${lang}-`));
  const proc = spawn("bun", ["apps/web/demo-team-hand.ts"], {
    cwd: ROOT,
    env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let keep = "";
  proc.stdout?.on("data", (d: Buffer) => {
    const s = String(d);
    const m = /keep=(kp_[A-Za-z0-9]+)/.exec(s);
    if (m) keep = m[1]!;
    if (process.env.TEAM_HAND_DEBUG) process.stdout.write(s);
  });
  proc.stderr?.on("data", (d: Buffer) => process.env.TEAM_HAND_DEBUG && process.stderr.write(d));
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok && keep) {
        if (proc.exitCode !== null) throw new Error(`demo ${lang} exited on port ${port}`);
        return { port, keep, kill: () => proc.kill("SIGKILL") };
      }
    } catch {
      /* still starting */
    }
    await sleep(120);
  }
  proc.kill("SIGKILL");
  throw new Error(`demo ${lang} did not start`);
}

type Stage = "card" | "rule" | "rule-open";

async function shot(w: number, lang: "zh" | "en", dark: boolean, stage: Stage, demo: Demo) {
  const profile = mkdtempSync(join(tmpdir(), "team-hand-cdp-"));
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
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 900 : 900, deviceScaleFactor: 2, mobile: false });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    await send("Page.navigate", { url: `http://127.0.0.1:${demo.port}/app` });
    await sleep(900);
    await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)})`);
    await evalJS(`localStorage.setItem("ducter.notify.asked", "1")`);
    await send("Page.reload", { ignoreCache: true });
    await sleep(2800);
    const hash = stage === "card" ? "#onhand/full" : `#keep=${demo.keep}/full`;
    await evalJS(`location.hash = ${JSON.stringify(hash)}`);
    await sleep(2200);
    const ruleLabel = lang === "zh" ? "以后 Lina 交来的都接" : "Whatever Lina hands it";
    if (w < 500 && stage !== "card") {
      // 390: the 怎么做 card runs the whole page; bring its rule row into view.
      await evalJS(`(() => { const b = [...document.querySelectorAll("button")].find((e) => (e.textContent || "").includes(${JSON.stringify(ruleLabel)})); if (b) b.scrollIntoView({ block: "center" }); })()`);
      await sleep(700);
    }
    if (stage === "rule-open") {
      const clicked = await evalJS(`(() => { const els = [...document.querySelectorAll("button")]; const b = els.find((e) => (e.textContent || "").includes(${JSON.stringify(ruleLabel)})); if (b) { b.scrollIntoView({ block: "center" }); b.click(); return true; } return false; })()`);
      if (!clicked) throw new Error("the rule row was not found to open");
      await sleep(700);
    }
    await sleep(400);
    const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    const name = `web-${stage}-${w}-${lang}-${dark ? "dark" : "light"}.png`;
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
  if (!d) demos.set(lang, (d = await startDemo(lang, await freePort())));
  return d;
}
const only = process.env.TEAM_HAND_ONLY?.split(",");
try {
  for (const stage of ["card", "rule", "rule-open"] as const) {
    if (only && !only.includes(stage)) continue;
    for (const w of [390, 1180]) {
      for (const lang of ["zh", "en"] as const) {
        for (const dark of [false, true]) await shot(w, lang, dark, stage, await demoFor(lang));
      }
    }
  }
} finally {
  for (const d of demos.values()) d.kill();
}
console.log("--- team-hand web shots done ---");
