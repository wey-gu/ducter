// D884: Feishu / Lark's card in Settings › 聊天软件 / Chat apps: its steps with the one
// extra permission line for groups, and a Feishu group bound to an Auto's inbox (and the Slack card,
// where only Slack's own bound channel is), from demo-feishu-group.ts (stub adapters: never the
// network, a real tenant or account, never port 7777 or ~/.ducter), in headless Chrome, zh and en,
// light and dark, 2x.
//   SHOT_TAG=after bun apps/web/shot-feishu-group.ts
// Writes .shots/feishu/<SHOT_TAG>/web/<state>-<w>-<lang>-<theme>.png (DUCTER_SHOTS_DIR overrides
// the .shots folder), with 2x crops of the Feishu card.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp, type CdpConn } from "../../packages/core/src/browser/cdp.ts";
import { launchChrome } from "../../packages/core/src/browser/chrome.ts";

const ROOT = join(import.meta.dir, "..", "..");
const TAG = process.env.SHOT_TAG ?? "after";
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "feishu", TAG, "web");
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
  tap?: string;
}
const feishuCard = `[...document.querySelectorAll("section.chat-app")].find(e=>/飞书|Feishu/.test(e.getAttribute("aria-label")||""))`;
// Feishu rests as a row with 设置 / Set up; pressed, it opens as its own card in the same place.
const openSetup = `(async()=>{const b=[...document.querySelectorAll("button")].find(b=>/^(设置|Set up)$/.test(b.textContent.trim())&&/飞书|Feishu/.test(b.title||""));b&&b.click();await new Promise(r=>setTimeout(r,800));const c=${feishuCard};c&&c.scrollIntoView()})()`;
const toCard = `(()=>{const c=${feishuCard};c&&c.scrollIntoView()})()`;
const STATES: (State & { widths?: number[] })[] = [
  { name: "feishu-steps", script: "demo-feishu-group.ts", env: { DEMO_FEISHU: "off" }, pane: "chats", tap: openSetup, widths: [390, 1400] },
  { name: "feishu-bound", script: "demo-feishu-group.ts", env: { DEMO_FEISHU: "bound" }, pane: "chats", tap: toCard, widths: [390, 1400] },
];
const CROPS = "section.chat-app";
const ONLY = process.env.SHOT_ONLY?.split(",");
const LANGS = (process.env.SHOT_LANGS ?? "zh,en").split(",") as ("zh" | "en")[];
const WIDTHS = process.env.SHOT_WIDTHS?.split(",").map(Number);
const THEMES = (process.env.SHOT_THEMES ?? "light,dark").split(",");

async function startDemo(s: State, lang: string, port: number) {
  const dataDir = mkdtempSync(join(tmpdir(), `feishu-shot-${s.name}-`));
  const proc = spawn("bun", [`apps/web/${s.script}`], { cwd: ROOT, env: { ...process.env, ...s.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang }, stdio: ["ignore", "pipe", "pipe"] });
  proc.stderr?.on("data", (d: Buffer) => process.env.SHOT_DEBUG && process.stderr.write(d));
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return () => proc.kill("SIGKILL");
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
      if (s.tap) {
        await evalIn(conn, s.tap, sid);
        await sleep(1500);
      }
      const h = (await evalIn(conn, `(()=>{let m=innerHeight;for(const e of document.querySelectorAll("*")){if(e.scrollHeight>e.clientHeight+20&&getComputedStyle(e).overflowY.match(/auto|scroll/)){m=Math.max(m,e.scrollHeight+(innerHeight-e.clientHeight))}}return m})()`, sid)) as number;
      await conn.send("Emulation.setDeviceMetricsOverride", { width: w, height: Math.min(2000, Math.max(h0, h + 24)), deviceScaleFactor: 2, mobile: w <= 500 }, sid);
      await sleep(700);
      const png = await conn.send("Page.captureScreenshot", { format: "png" }, sid);
      const name = `${s.name}-${w}-${lang}-${theme}`;
      writeFileSync(join(OUT, `${name}.png`), Buffer.from(png.data, "base64"));
      // 2x crops of the rows and edges a review looks at first: each card of the pane (at most four),
      // and Notifications' quiet hours row.
      const rects = (await evalIn(conn, `[...document.querySelectorAll(${JSON.stringify(CROPS)})].filter(e=>/飞书|Feishu|Slack/.test(e.getAttribute("aria-label")||"")).slice(0,2).map(e=>{const r=e.getBoundingClientRect();return {x:Math.max(0,r.x-12),y:Math.max(0,r.y-12+scrollY),width:Math.min(innerWidth,r.width+24),height:r.height+24}})`, sid)) as { x: number; y: number; width: number; height: number }[];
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

const chrome = await launchChrome({ chrome: CHROME, profileDir: mkdtempSync(join(tmpdir(), "feishu-shot-cdp-")), extra: ["--no-sandbox", "--disable-crash-reporter", "--disable-gpu", "--hide-scrollbars"] });
const conn = await connectCdp(chrome.wsUrl);
if (!conn) throw new Error("cdp");
let port = 8140;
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
