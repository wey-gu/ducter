// D840 (issue #433): 出口 / Exit on the web — one computer's card, 上网's ⓘ, every state of the
// Exit block (direct, through a proxy with the recommended scope, all sites, the password kept and
// needed, saved, each refusal, the running note, the Mac's one line), and 密码和银行卡's Exit
// passwords with one row and empty. Web at 390 and 1180, zh and en, light and dark, into
// .shots/d840/web. Drives demo-exit-433.ts in headless Chrome (no window, no keystrokes: only
// DOM values and clicks).
//
//   DUCTER_CHROME=/path/to/chrome bun apps/web/shot-exit-433.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = process.env.DUCTER_SHOTS_DIR ? join(process.env.DUCTER_SHOTS_DIR, "d840", "web") : join(ROOT, ".shots", "d840", "web");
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
  const dataDir = mkdtempSync(join(tmpdir(), `exit-433-${lang}-`));
  const proc = spawn("bun", ["apps/web/demo-exit-433.ts"], { cwd: ROOT, env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang, DEMO_EXIT: state }, stdio: ["ignore", "pipe", "pipe"] });
  for (let i = 0; i < 150; i++) {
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

/** One headless Chrome for the whole run: each shot is a fresh page on it. */
async function startChrome() {
  const profile = mkdtempSync(join(tmpdir(), "exit433-cdp-"));
  const port = 9720 + Math.floor(Math.random() * 400);
  const chrome = spawn(CHROME!, ["--headless=new", "--use-mock-keychain", "--disable-gpu", "--no-sandbox", "--disable-crash-reporter", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
  let list: { webSocketDebuggerUrl: string }[] = [];
  for (let i = 0; i < 150; i++) {
    try {
      list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { webSocketDebuggerUrl: string }[];
      if (list.length) break;
    } catch {
      /* opening */
    }
    await sleep(100);
  }
  if (!list.length) {
    chrome.kill();
    throw new Error("Chrome did not open its debugger");
  }
  const ws = new WebSocket(list[0]!.webSocketDebuggerUrl);
  await new Promise<void>((ok, bad) => {
    ws.addEventListener("open", () => ok());
    ws.addEventListener("error", () => bad(new Error("debugger socket failed")));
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
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const evalJS = async (expression: string) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
  await send("Page.enable");
  await send("Runtime.enable");
  return {
    evalJS,
    send,
    close: () => {
      try {
        ws.close();
      } catch {}
      chrome.kill();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

type Chrome = Awaited<ReturnType<typeof startChrome>>;

async function shot(chrome: Chrome, w: number, lang: "zh" | "en", dark: boolean, demo: { port: number }, state: string) {
  const { send, evalJS } = chrome;
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 844 : 900, deviceScaleFactor: 2, mobile: false });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
  const base = `http://127.0.0.1:${demo.port}/app`;
  await send("Page.navigate", { url: base });
  await sleep(500);
  await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)}); localStorage.setItem("ducter.notify.asked","1")`);
  await send("Page.navigate", { url: "about:blank" });
  await sleep(120);
  const passwords = state.startsWith("passwords");
  await send("Page.navigate", { url: `${base}#settings=${passwords ? "autofill" : "devices"}` });
  await sleep(2000);
  const zh = lang === "zh";
  const click = (sel: string, needle = "") =>
    evalJS(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => !${JSON.stringify(needle)} || (x.innerText||"").includes(${JSON.stringify(needle)}) || (x.getAttribute("aria-label")||"").includes(${JSON.stringify(needle)})); if (!b) return false; b.click(); return true; })()`);
  if (!passwords) {
    // Your devices › this computer (the home's own row opens its card), then 上网's ⓘ.
    if (!(await evalJS(`!!document.querySelector(".dc-tray")`))) {
      const ok = await click("button, [role=button]", zh ? "我在这台上运行" : "I run here");
      if (!ok) console.log(`[${state}] no home row`);
      await sleep(900);
    }
    const info = await click(".chip-i", zh ? "上网" : "Browse");
    if (!info) console.log(`[${state}] no 上网 info`);
    await sleep(1100);
    if (state === "saved") {
      // A change: All sites, then Save (the answer 好了。 / Saved.).
      await click(".exit-block .seg button", zh ? "所有网站" : "All sites");
      await sleep(300);
      await click(".exit-block .btn", zh ? "保存" : "Save");
      await sleep(1100);
    }
    if (state === "refused") {
      // A socks5 proxy with a user name: refused, with the words that say why.
      await evalJS(`(() => { const i = document.querySelector('.exit-block input[aria-label="' + ${JSON.stringify(zh ? "代理地址" : "Proxy address")} + '"]'); if (!i) return false; i.value = "socks5://me@127.0.0.1:1080"; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
      await sleep(300);
      await click(".exit-block .btn", zh ? "保存" : "Save");
      await sleep(1100);
    }
    await evalJS(`document.querySelector(".exit-block")?.scrollIntoView({ block: ${JSON.stringify(w < 500 ? "start" : "center")} })`);
  }
  if (passwords) {
    // The Exit passwords group sits after Keys: bring it into the shot.
    await evalJS(`(() => { const h = [...document.querySelectorAll("h3")].find((x) => (x.innerText||"").includes(${JSON.stringify(zh ? "出口的密码" : "Exit passwords")})); if (!h) return false; h.scrollIntoView({ block: ${JSON.stringify(w < 500 ? "start" : "center")} }); return true; })()`);
    await sleep(400);
  }
  if (process.env.PROBE) console.log(JSON.stringify(await evalJS(process.env.PROBE)));
  await sleep(Number(process.env.SETTLE_MS ?? 800));
  const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  const name = `web-exit-${state}-${w}-${lang}-${dark ? "dark" : "light"}.png`;
  writeFileSync(join(OUT, name), Buffer.from(png.data, "base64"));
  console.log(name);
}

// One demo per state and language; saved and refused get a fresh one per shot (a Save changes
// that computer's setting).
const states = (process.env.STATES ?? "direct,listed,all,need,running,saved,refused,mac,passwords,passwords-empty").split(",");
const widths = (process.env.WIDTHS ?? "390,1180").split(",").map(Number);
const langs = (process.env.LANGS ?? "zh,en").split(",") as ("zh" | "en")[];
const modes = (process.env.MODES ?? "light,dark").split(",");
const mutating = new Set(["saved", "refused"]);
const chrome = await startChrome();
try {
  for (const state of states)
    for (const lang of langs) {
      if (!mutating.has(state)) {
        const demo = await startDemo(lang, await freePort(), state);
        try {
          for (const w of widths) for (const m of modes) await shot(chrome, w, lang, m === "dark", demo, state);
        } finally {
          demo.kill();
        }
        continue;
      }
      for (const w of widths)
        for (const m of modes) {
          const demo = await startDemo(lang, await freePort(), state);
          try {
            await shot(chrome, w, lang, m === "dark", demo, state);
          } finally {
            demo.kill();
          }
        }
    }
} finally {
  chrome.close();
}
console.log("--- exit 433 web shots done ---");
