// D1156: 从 1Password 用 / Use from 1Password on the web, every state, and the sign-in card for every
// reason, at 320, 390 and 1400, zh and en, light and dark, into .shots/onepassword. Drives
// demo-onepassword.ts in headless Chrome (no window, no keystrokes: only DOM values and clicks); 1Password is a fake.
//   DUCTER_CHROME=/path/to/chrome [STATES=form,card-token] bun apps/web/shot-onepassword.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = process.env.DUCTER_SHOTS_DIR ? join(process.env.DUCTER_SHOTS_DIR, "onepassword") : join(ROOT, ".shots", "onepassword");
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

async function startDemo(lang: "zh" | "en", port: number, state: string, card?: string) {
  const dataDir = mkdtempSync(join(tmpdir(), `onepassword-${lang}-`));
  const proc = spawn("bun", ["apps/web/demo-onepassword.ts"], { cwd: ROOT, env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang, DEMO_OP: state, ...(card ? { DEMO_CARD: card } : {}) }, stdio: ["ignore", "pipe", "pipe"] });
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
  const profile = mkdtempSync(join(tmpdir(), "op-cdp-"));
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
const problems = ["token", "moved_op", "not_installed", "unreachable", "slow", "limit", "failed"];
const whys = [...problems, "old", "moved", "none", "no_password", "no_code"];

async function shot(chrome: Chrome, w: number, lang: "zh" | "en", dark: boolean, port: number, state: string) {
  const { send, evalJS } = chrome;
  const isCard = state.startsWith("card-");
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 844 : 1000, deviceScaleFactor: 2, mobile: false });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
  const base = `http://127.0.0.1:${port}/app`;
  await send("Page.navigate", { url: base });
  await sleep(500);
  await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)}); localStorage.setItem("ducter.notify.asked","1")`);
  await send("Page.navigate", { url: "about:blank" });
  await sleep(100);
  await send("Page.navigate", { url: isCard ? base : `${base}#settings=autofill` });
  await sleep(1800);
  const zh = lang === "zh";
  const click = async (needle: string) => {
    const ok = await evalJS(`(() => { const b = [...document.querySelectorAll("button")].find((x) => (x.innerText||"").includes(${JSON.stringify(needle)})); if (!b) return false; b.click(); return true; })()`);
    if (!ok) console.log(`[${state} ${w} ${lang}] no button ${needle}`);
    await sleep(400);
  };
  if (["noop", "unsafe", "form", "form-connecting", "form-refused", "form-old"].includes(state)) await click(zh ? "连上 1Password" : "Connect 1Password");
  if (state.startsWith("form-")) {
    await evalJS(`(() => { const i = document.querySelector("#af-op-token"); i.value = "ops_" + "x".repeat(${state === "form-refused" ? 40 : 41}); i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await sleep(100);
    await evalJS(`[...document.querySelectorAll(".af-form .btn")].find((b) => ["连上", "Connect"].includes(b.innerText.trim())).click()`);
    await sleep(state === "form-connecting" ? 250 : 1600);
  }
  if (["connected-open", "connected-result", "connected-lost", "remove", "renew", "none"].includes(state)) await click(zh ? "已连上 1Password" : "1Password is connected");
  if (problems.includes(state)) await evalJS(`[...document.querySelectorAll("button.set-row")].find((b) => b.querySelector("b")?.innerText === "1Password").click()`);
  if (state === "remove") await evalJS(`[...document.querySelectorAll(".af-form .btn")].find((b) => ["删除", "Remove"].includes(b.innerText.trim())).click()`);
  if (state === "connected-result" || state === "token") await click(zh ? "看检查结果" : "See the result");
  if (state === "connected-lost") await evalJS(`(() => { const W = WebSocket.prototype; W.send = function () { this.close(); }; [...document.querySelectorAll(".af-form .btn")].find((b) => ["检查一下", "Check it"].includes(b.innerText.trim())).click(); })()`);
  if (state === "renew") await click(zh ? "换一个令牌" : "Use a new token");
  if (state === "item") await click("GitHub");
  await sleep(300);
  if (!isCard && state !== "many" && state !== "item") await evalJS(`[...document.querySelectorAll("h3")].find((x) => /1Password/.test(x.innerText))?.scrollIntoView({ block: ${JSON.stringify(w < 500 ? "start" : "center")} })`);
  await sleep(state === "form-connecting" ? 0 : 600);
  const wide = await evalJS(`document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll(".set-card *, .askq *")].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1; })`);
  const small = w < 500 ? await evalJS(`JSON.stringify([...document.querySelectorAll(".af-form .btn, .askq.signin .btn")].filter((e) => e.getBoundingClientRect().height < 32).map((e) => e.innerText))`) : "[]";
  const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  writeFileSync(join(OUT, `web-${state}-${w}-${lang}-${dark ? "dark" : "light"}.png`), Buffer.from(png.data, "base64"));
  if (wide || small !== "[]") console.log(`[${state} ${w} ${lang}]`, wide ? "WIDER THAN THE SCREEN" : "", small);
}

const states = (process.env.STATES ?? ["empty", "noop", "unsafe", "form", "form-connecting", "form-refused", "form-old", "connected", "connected-open", "connected-result", "connected-lost", "remove", "renew", "none", "many", "item", ...problems, ...whys.map((x) => `card-${x}`)].join(",")).split(",");
const widths = (process.env.WIDTHS ?? "390,1400").split(",").map(Number);
const langs = (process.env.LANGS ?? "zh,en").split(",") as ("zh" | "en")[];
const modes = (process.env.MODES ?? "light,dark").split(",");
const home = (s: string) => (s.startsWith("card-") ? "connected" : s === "form-old" ? "old" : s.startsWith("form") ? "empty" : ["connected-open", "connected-result", "connected-lost", "remove", "renew", "item"].includes(s) ? "connected" : s);
const chrome = await startChrome();
try {
  for (const state of states)
    for (const lang of langs) {
      const demo = await startDemo(lang, await freePort(), home(state), state.startsWith("card-") ? state.slice(5) : undefined);
      try {
        for (const w of widths) for (const m of modes) await shot(chrome, w, lang, m === "dark", demo.port, state);
      } finally {
        demo.kill();
      }
    }
} finally {
  chrome.close();
}
console.log("--- 1Password web shots done ---");
