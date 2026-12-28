// Settings pass 1207 (D870): one fresh-eyes walk of every pane, from demo cores (stub runners
// and fakes: never the network, a real account or agent sign-in, never port 7777 or ~/.ducter), in
// headless Chrome, zh and en, light and dark, 2x.
//   SHOT_TAG=before bun apps/web/shot-settings-pass1207.ts
// Writes .shots/settings-pass-1207/<SHOT_TAG>/web/<state>-<w>-<lang>-<theme>.png (DUCTER_SHOTS_DIR
// overrides the .shots folder; SHOT_TOPIC the topic folder). SHOT_ONLY, SHOT_LANGS, SHOT_WIDTHS, SHOT_THEMES narrow it; SHOT_TEXT=1
// also writes each light shot's text.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp, type CdpConn } from "../../packages/core/src/browser/cdp.ts";
import { launchChrome } from "../../packages/core/src/browser/chrome.ts";

const ROOT = join(import.meta.dir, "..", "..");
const TAG = process.env.SHOT_TAG ?? "after";
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), process.env.SHOT_TOPIC ?? "settings-pass-1207", TAG, "web");
mkdirSync(OUT, { recursive: true });
const CHROME = [process.env.DUCTER_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].find((p): p is string => !!p && existsSync(p));
if (!CHROME) throw new Error("no Chrome (set DUCTER_CHROME)");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface State {
  name: string;
  script: string;
  env: Record<string, string>;
  pane: string;
  /** Run in the page before the shot (a tap that opens a state). */
  tap?: string | string[];
}
const REAL = { DEMO_AUTOUPDATE: "0", DEMO_PARTNERS: "1", DEMO_USAGE: "1" };
const typeFind = (q: string) => `(()=>{const i=document.querySelector(".set-find input")||document.querySelector("input#set-find")||document.querySelector(".set-find");const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;s.call(i,${JSON.stringify(q)});i.dispatchEvent(new Event("input",{bubbles:true}))})()`;
const press = (re: string) => `(()=>{const b=[...document.querySelectorAll("button")].find(b=>${re}.test(b.textContent.trim()));b&&b.click()})()`;
const ALL = [320, 390, 1000, 1400];
const setVal = (sel: string, v: string) => `(()=>{const i=document.querySelector(${JSON.stringify(sel)});if(!i)return;const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;s.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event("input",{bubbles:true}))})()`;
const clickNth = (sel: string, n: number) => `(()=>{const b=document.querySelectorAll(${JSON.stringify(sel)})[${n}];b&&b.click()})()`;
/** Taps run one after another (the page's CSP refuses eval). */
const seq = (...xs: string[]) => xs;
const W = [390, 1400];
const STATES: (State & { widths?: number[] })[] = [
  { name: "overview", script: "demo-settings-real.ts", env: REAL, pane: "", widths: W },
  { name: "partner", script: "demo-settings-real.ts", env: REAL, pane: "partner", widths: W },
  { name: "partner-more", script: "demo-settings-real.ts", env: REAL, pane: "partner", tap: press("/^(更多|More)/"), widths: W },
  { name: "memory", script: "demo-settings-real.ts", env: REAL, pane: "memory", widths: W },
  { name: "peers", script: "demo-settings-real.ts", env: REAL, pane: "peers", widths: W },
  { name: "notify", script: "demo-settings-real.ts", env: REAL, pane: "notify", widths: W },
  { name: "accounts", script: "demo-settings-real.ts", env: REAL, pane: "accounts", widths: W },
  { name: "todos", script: "demo-settings-real.ts", env: REAL, pane: "todos", widths: W },
  { name: "import", script: "demo-settings-real.ts", env: REAL, pane: "import", widths: W },
  { name: "chats", script: "demo-settings-real.ts", env: REAL, pane: "chats", widths: W },
  { name: "autofill", script: "demo-settings-real.ts", env: REAL, pane: "autofill", widths: W },
  { name: "devices", script: "demo-settings-real.ts", env: REAL, pane: "devices", widths: W },
  { name: "phone", script: "demo-settings-real.ts", env: REAL, pane: "phone", widths: W },
  { name: "plugins", script: "demo-settings-real.ts", env: REAL, pane: "plugins", widths: W },
  { name: "overview-first", script: "demo-cnchats.ts", env: { DEMO_STATE: "empty" }, pane: "", widths: W },
  // The fixes' own states: Find a setting with no match, a sign-in's edit saved, the same sign-in added again.
  { name: "find-none", script: "demo-settings-real.ts", env: REAL, pane: "", tap: typeFind("火箭"), widths: W },
  { name: "af-edit-said", script: "demo-settings-real.ts", env: REAL, pane: "autofill", tap: seq(clickNth("button.set-row", 1), setVal("#af-user", "adal.gu+travel@example.com"), press("/^(保存|Save)$/")), widths: W },
  { name: "af-readd", script: "demo-settings-real.ts", env: REAL, pane: "autofill", tap: seq(press("/^(添加登录信息|Add a sign-in)/"), setVal("#af-site", "booking.com"), setVal("#af-user", "ada.l@example.com"), setVal("#af-pw", "x"), press("/^(保存|Save)$/")), widths: W },
];
const CROPS = ".set-page .g-group, .set-page .set-card";
const ONLY = process.env.SHOT_ONLY?.split(",");
const LANGS = (process.env.SHOT_LANGS ?? "zh,en").split(",") as ("zh" | "en")[];
const WIDTHS = process.env.SHOT_WIDTHS?.split(",").map(Number);
const THEMES = (process.env.SHOT_THEMES ?? "light,dark").split(",");

async function startDemo(s: State, lang: string, port: number) {
  const dataDir = mkdtempSync(join(tmpdir(), `set-p1207-${s.name}-`));
  const proc = spawn("bun", [`apps/web/${s.script}`], { cwd: ROOT, env: { ...process.env, ...s.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang }, stdio: ["ignore", "pipe", "pipe"] });
  proc.stderr?.on("data", (d: Buffer) => process.env.SHOT_DEBUG && process.stderr.write(d));
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) {
        // The demo lays its data over the core after the core listens: let it finish.
        await sleep(2500);
        return () => proc.kill("SIGKILL");
      }
    } catch {
      /* starting */
    }
    await sleep(120);
  }
  proc.kill("SIGKILL");
  throw new Error(`demo ${s.name} did not start`);
}

const evalIn = (c: CdpConn, expr: string, sid: string) => c.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }, sid).then((r) => r?.result?.value);

async function shotState(conn: CdpConn, s: State & { widths?: number[] }, lang: string, port: number) {
  for (const theme of THEMES)
    for (const w of WIDTHS ?? s.widths ?? [390, 1000]) {
      const created = await conn.send("Target.createTarget", { url: "about:blank" });
      const sid = (await conn.send("Target.attachToTarget", { targetId: created.targetId, flatten: true })).sessionId as string;
      await conn.send("Page.enable", {}, sid);
      await conn.send("Runtime.enable", {}, sid);
      const h0 = w <= 500 ? 844 : 900;
      await conn.send("Emulation.setDeviceMetricsOverride", { width: w, height: h0, deviceScaleFactor: 2, mobile: w <= 500 }, sid);
      await conn.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: "reduce" }] }, sid);
      await conn.send("Page.addScriptToEvaluateOnNewDocument", { source: `try{localStorage.setItem("ducter.lang", ${JSON.stringify(lang)})}catch{}` }, sid);
      await conn.send("Page.navigate", { url: `http://127.0.0.1:${port}/app#settings${s.pane ? "=" + s.pane : ""}` }, sid);
      await sleep(3200);
      for (const tap of s.tap ? [s.tap].flat() : []) {
        await evalIn(conn, tap, sid);
        await sleep(600);
      }
      if (s.tap) await sleep(900);
      const h = (await evalIn(conn, `(()=>{let m=innerHeight;for(const e of document.querySelectorAll("*")){if(e.scrollHeight>e.clientHeight+20&&getComputedStyle(e).overflowY.match(/auto|scroll/)){m=Math.max(m,e.scrollHeight+(innerHeight-e.clientHeight))}}return m})()`, sid)) as number;
      await conn.send("Emulation.setDeviceMetricsOverride", { width: w, height: Math.min(3200, Math.max(h0, h + 24)), deviceScaleFactor: 2, mobile: w <= 500 }, sid);
      await sleep(700);
      const png = await conn.send("Page.captureScreenshot", { format: "png" }, sid);
      const name = `${s.name}-${w}-${lang}-${theme}`;
      writeFileSync(join(OUT, `${name}.png`), Buffer.from(png.data, "base64"));
      // 2x crops of the rows and edges a review looks at first: each card of the pane (at most four),
      // and Notifications' quiet hours row.
      const rects = (await evalIn(conn, `[...document.querySelectorAll(${JSON.stringify(CROPS)})].slice(0,4).map(e=>{const r=e.getBoundingClientRect();return {x:Math.max(0,r.x-12),y:Math.max(0,r.y-12+scrollY),width:Math.min(innerWidth,r.width+24),height:r.height+24}})`, sid)) as { x: number; y: number; width: number; height: number }[];
      for (const [i, r] of (rects ?? []).entries()) {
        const crop = await conn.send("Page.captureScreenshot", { format: "png", clip: { ...r, scale: 1 } }, sid);
        writeFileSync(join(OUT, `${name}-crop${i + 1}@2x.png`), Buffer.from(crop.data, "base64"));
      }
      const sideways = await evalIn(conn, `document.documentElement.scrollWidth>innerWidth`, sid);
      console.log("shot", name, h > 2000 ? `(cut at 2000 of ${h})` : "", sideways ? "SIDEWAYS" : "");
      if (process.env.SHOT_TEXT && theme === "light") writeFileSync(join(OUT, `${name}.txt`), String(await evalIn(conn, `document.querySelector(".set-page")?.innerText||document.body.innerText`, sid)));
      await conn.send("Target.closeTarget", { targetId: created.targetId });
    }
}

const chrome = await launchChrome({ chrome: CHROME, profileDir: mkdtempSync(join(tmpdir(), "set-p1207-cdp-")), extra: ["--no-sandbox", "--disable-crash-reporter", "--disable-gpu", "--hide-scrollbars"] });
const conn = await connectCdp(chrome.wsUrl);
if (!conn) throw new Error("cdp");
let port = Number(process.env.SHOT_PORT ?? 8260);
try {
  for (const s of STATES) {
    if (ONLY && !ONLY.includes(s.name)) continue;
    for (const lang of LANGS) {
      port++;
      const stop = await startDemo(s, lang, port);
      try {
        await shotState(conn, s, lang, port);
      } catch (e) {
        console.log("FAILED", s.name, lang, String(e));
      } finally {
        stop();
      }
    }
  }
} finally {
  try {
    await conn.send("Browser.close");
  } catch {}
  try {
    chrome.proc?.kill();
  } catch {}
}
