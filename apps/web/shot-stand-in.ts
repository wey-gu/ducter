// D965: 按你说过的答 / Answered as you said on the web and phone client, from the real
// page: the card answered as the person said (their words and 撤回 / Take back under it), the same
// question back with them after a take-back, Done for you's row, and the switch in Settings › 伙伴.
// Headless Chrome over CDP against demo-stand-in.ts at 390 and 1180, zh and en, light and dark, 2x;
// into .shots/stand-in/web.
//   bun run build:web && bun apps/web/shot-stand-in.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "stand-in", "web");
mkdirSync(OUT, { recursive: true });
const CHROME = [process.env.CHROME_PATH, process.env.DUCTER_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p): p is string => !!p && existsSync(p));
if (!CHROME) throw new Error("no Chrome (set DUCTER_CHROME)");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Stage = "answered" | "back" | "settings" | "why" | "ready" | "kinds" | "reveal" | "default" | "went" | "morning" | "task" | "talks";
interface Demo {
  port: number;
  kill: () => void;
}
async function startDemo(lang: "zh" | "en", stage: Stage, port: number): Promise<Demo> {
  const dataDir = mkdtempSync(join(tmpdir(), `stand-in-${lang}-`));
  // Settings: the heavy home (an agent signed in, so 更多 / More is there; the stand-in needs one).
  const proc = spawn("bun", [stage === "settings" || stage === "kinds" || stage === "talks" ? "apps/web/demo-settings-real.ts" : "apps/web/demo-stand-in.ts"], {
    cwd: ROOT,
    env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dataDir, DEMO_LANG: lang, DEMO_STANDIN_STAGE: stage, DEMO_PARTNERS: "1", ...(stage === "kinds" ? { DEMO_STANDIN_KINDS: "1" } : {}) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stdout?.on("data", (d: Buffer) => process.env.SI_DEBUG && process.stdout.write(d));
  proc.stderr?.on("data", (d: Buffer) => process.env.SI_DEBUG && process.stderr.write(d));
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

async function shoot(w: number, lang: "zh" | "en", dark: boolean, demo: Demo, stage: Stage) {
  const profile = mkdtempSync(join(tmpdir(), "stand-in-cdp-"));
  const port = 9400 + Math.floor(Math.random() * 500);
  const chrome = spawn(CHROME!, ["--headless=new", "--use-mock-keychain", "--disable-gpu", "--no-sandbox", "--disable-crash-reporter", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
  let ws: WebSocket | undefined;
  try {
    let list: { webSocketDebuggerUrl: string }[] = [];
    for (let i = 0; i < 80 && !list.length; i++) {
      try {
        list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { webSocketDebuggerUrl: string }[];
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
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 844 : 900, deviceScaleFactor: 2, mobile: false });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    const tag = `${w}-${lang}-${dark ? "dark" : "light"}`;
    const shot = async (name: string, sel?: string) => {
      // The whole window with the part shot in view (a section low on a page is scrolled to first).
      if (sel) await evalJS(`(() => { const e=document.querySelector(${JSON.stringify(sel)}); e && e.scrollIntoView({block:"center"}); })()`);
      await sleep(500);
      const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
      writeFileSync(join(OUT, `web-${name}-${tag}.png`), Buffer.from(png.data, "base64"));
      if (sel) {
        const r = (await evalJS(`(() => { const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; e.scrollIntoView({block:"center"}); const b=e.getBoundingClientRect(); return {x:b.x,y:b.y,w:b.width,h:b.height}; })()`)) as { x: number; y: number; w: number; h: number } | null;
        if (r) {
          await sleep(250);
          const r2 = (await evalJS(`(() => { const b=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {x:b.x,y:b.y,w:b.width,h:b.height}; })()`)) as { x: number; y: number; w: number; h: number };
          const pad = Number(process.env.SI_PAD ?? 16);
          const clip = { x: Math.max(0, r2.x - pad), y: Math.max(0, r2.y - pad), width: Math.min(w, r2.w + pad * 2), height: r2.h + pad * 2, scale: 1 };
          const c = await send("Page.captureScreenshot", { format: "png", fromSurface: true, clip });
          writeFileSync(join(OUT, `web-${name}-${tag}-crop.png`), Buffer.from(c.data, "base64"));
        } else console.log(`  (no ${sel} for ${name} at ${tag})`);
      }
      console.log(`web-${name}-${tag}.png`);
    };
    // The language is set on the origin before the app first opens (an opened conversation reads what it shows).
    await send("Page.navigate", { url: `http://127.0.0.1:${demo.port}/health` });
    await sleep(500);
    await evalJS(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)})`);
    await send("Page.navigate", { url: `http://127.0.0.1:${demo.port}/app` });
    for (let i = 0; i < 60 && stage !== "settings" && stage !== "talks" && !(await evalJS(`!!document.querySelector(".askq")`)); i++) await sleep(250);
    if (stage === "morning" || stage === "task") {
      // D967 (f): back after a night away: the story, each answer under it, the one left waiting.
      for (let i = 0; i < 40 && !(await evalJS(`!!document.querySelector(".standin-story")`)); i++) await sleep(250);
      await evalJS(`(() => { const r=document.querySelector(".standin-story"); const c=r && r.closest(".living"); if(c) c.setAttribute("data-shot","card"); })()`);
      if (stage === "morning") await shot("morning", "[data-shot=card]");
      else {
        // Its line opens the task: the answer in 经过 as a told line, never as the person's bubble.
        await evalJS(`document.querySelector(".standin-story .line")?.click()`);
        await evalJS(`document.querySelector("[data-shot]")?.removeAttribute("data-shot")`);
        const told = `[...document.querySelectorAll(".rl-words")].find((e)=>/按你说过的答了|answered as you said/.test(e.textContent.replace(/[\\u200b]/g,"")))`;
        for (let i = 0; i < 80 && !(await evalJS(`!!${told}`)); i++) await sleep(250);
        if (process.env.SI_DOM) console.log(await evalJS(`(() => { const e=${told}; const out=[]; for(let x=e,i=0;x&&i<6;x=x.parentElement,i++) out.push(x.tagName+"."+x.className); return out.join(" < "); })()`));
        await evalJS(`(() => { const e=${told}; let c=e && e.parentElement; while(c && c.getBoundingClientRect().width<300) c=c.parentElement; if(c) c.setAttribute("data-shot","card"); })()`);
        await shot("task", "[data-shot=card]");
      }
    } else if (stage === "talks") {
      // D967 (f): 谁在跟它说话 in the add form, 我自己 / Me by default.
      await sleep(1500);
      await evalJS(`window.ducterCommand && ducterCommand("partner")`);
      await sleep(1500);
      // A full home (four partners) has no add row: another partner's 改一下 asks the same question.
      await evalJS(`(() => { const e=[...document.querySelectorAll("button, [role=button]")].filter((x)=>x.getBoundingClientRect().width>250 && /多比|Dobby/.test(x.textContent)).at(0); e && e.click(); })()`);
      await sleep(1200);
      await evalJS(`(() => { const s=[...document.querySelectorAll(".small")].find((x)=>/谁在跟它说话|Who talks to it/.test(x.textContent)); let c=s; while(c && !/保存|Save/.test(c.textContent)) c=c.parentElement; if(c) c.setAttribute("data-shot","row"); })()`);
      await shot("talks", "[data-shot=row]");
    } else if (stage === "answered") {
      // The card answered as they said: the whole conversation, then the card's foot.
      const card = (await evalJS(`(() => { const r=document.querySelector(".standin-answered") ?? document.querySelector(".resolved.standin"); const c=r && (r.closest(".askq") || r.parentElement); if(c) c.setAttribute("data-shot","card"); return !!c; })()`)) as boolean;
      await shot("answered", card ? "[data-shot=card]" : ".resolved");
      // Done for you, the answer's row with 撤回.
      await evalJS(`globalThis.ducterCommand("did")`);
      for (let i = 0; i < 40 && !(await evalJS(`!!document.querySelector(".pcard.did")`)); i++) await sleep(250);
      await shot("did", ".pcard.did");
      await evalJS(`globalThis.ducterCommand("did")`);

    } else if (stage === "why") {
      // D967: 为什么 / Why opened under the answer: when they said it, what it read, the kind.
      await evalJS(`(() => { const b=[...document.querySelectorAll(".standin-answered button, .resolved.standin button")].find((x)=>x.textContent.trim()===${JSON.stringify(lang === "zh" ? "为什么" : "Why")}); b && b.click(); })()`);
      await sleep(400);
      await evalJS(`(() => { const r=document.querySelector(".standin-answered") ?? document.querySelector(".resolved.standin"); const c=r && (r.closest(".askq") || r.parentElement); if(c) c.setAttribute("data-shot","card"); })()`);
      await shot("why", "[data-shot=card]");
    } else if (stage === "reveal") {
      // D967: the week's reveal under the partner's words, its offer per kind.
      for (let i = 0; i < 40 && !(await evalJS(`!!document.querySelector(".standin-reveal")`)); i++) await sleep(250);
      await evalJS(`(() => { const r=document.querySelector(".standin-reveal"); const c=r && (r.closest(".msg") || r.parentElement); if(c) c.setAttribute("data-shot","card"); })()`);
      await shot("reveal", "[data-shot=card]");
    } else if (stage === "default") {
      // D967 phase 2: the undoable step it would go with if they were away, and how it is undone.
      for (let i = 0; i < 40 && !(await evalJS(`!!document.querySelector(".standin-ready")`)); i++) await sleep(250);
      await evalJS(`(() => { const r=document.querySelector(".standin-ready"); const c=r && (r.closest(".askq") || r.parentElement); if(c) c.setAttribute("data-shot","card"); })()`);
      await shot("default", "[data-shot=card]");
    } else if (stage === "went") {
      await sleep(800);
      await evalJS(`(() => { const r=[...document.querySelectorAll(".standin-answered, .resolved.standin")].at(-1); const c=r && (r.closest(".askq") || r.parentElement); if(c) c.setAttribute("data-shot","card"); })()`);
      await shot("went", "[data-shot=card]");
    } else if (stage === "ready") {
      // D967: a kind at Prepared: the card comes with its answer, 就这样 and 改一下.
      for (let i = 0; i < 40 && !(await evalJS(`!!document.querySelector(".standin-ready")`)); i++) await sleep(250);
      await evalJS(`(() => { const r=document.querySelector(".standin-ready"); const c=r && (r.closest(".askq") || r.parentElement); if(c) c.setAttribute("data-shot","card"); })()`);
      await shot("ready", "[data-shot=card]");
      await evalJS(`(() => { const b=[...document.querySelectorAll("[data-shot=card] button")].find((x)=>x.textContent.trim()===${JSON.stringify(lang === "zh" ? "改一下" : "Change it")}); b && b.click(); })()`);
      await sleep(500);
      await shot("ready-change", "[data-shot=card]");
    } else if (stage === "settings" || stage === "kinds") {
      // Settings › 伙伴 › 更多 › 要不要先问: the switch with its line, under the lists it sits by.
      await sleep(1500);
      await evalJS(`window.ducterCommand && ducterCommand("partner")`);
      await sleep(1500);
      for (const want of [lang === "zh" ? "更多" : "More", lang === "zh" ? "要不要先问" : "On my own, or ask you first"]) {
        await evalJS(`(() => { const e=[...document.querySelectorAll("button, [role=button]")].find((x)=>x.textContent.trim().startsWith(${JSON.stringify(want)}) && x.getBoundingClientRect().height>0); e && e.click(); })()`);
        await sleep(800);
      }
      await evalJS(`(() => { const e=document.querySelector(${JSON.stringify(stage === "kinds" ? ".standin-kinds" : ".standin-row")}); if(e) e.setAttribute("data-shot","row"); })()`);
      if (process.env.SI_DOM) console.log(await evalJS(`(() => { const out=[]; let e=document.querySelector("[data-shot=row]"); for(let i=0;i<6&&e;i++,e=e.parentElement){ const c=getComputedStyle(e); out.push(e.tagName+"."+e.className+" shadow="+c.boxShadow.slice(0,60)+" bg="+c.backgroundColor+" r="+c.borderRadius); } const n=document.querySelector("[data-shot=row]").nextElementSibling; out.push("next: "+(n&&n.outerHTML.slice(0,200))); return out.join("\\n"); })()`));
      await shot(stage, "[data-shot=row]");
    } else {
      await sleep(800);
      await evalJS(`(() => { const r=[...document.querySelectorAll(".askq")].at(-2)?.querySelector(".said") ?? [...document.querySelectorAll(".resolved")].at(-1); const c=r && (r.closest(".askq") || r.parentElement); if(c) c.setAttribute("data-shot","card"); })()`);
      await shot("back", "[data-shot=card]");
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
for (const stage of (process.env.SI_STAGE ? [process.env.SI_STAGE as Stage] : (["answered", "back", "settings", "why", "ready", "kinds", "reveal"] as const))) {
  for (const lang of ["zh", "en"] as const) {
    for (const w of [390, 1180]) {
      for (const dark of [false, true]) {
        if (process.env.SI_W && Number(process.env.SI_W) !== w) continue;
        if (process.env.SI_LANG && process.env.SI_LANG !== lang) continue;
        const demo = await startDemo(lang, stage, 17400 + (n++ % 40));
        try {
          await shoot(w, lang, dark, demo, stage);
        } finally {
          demo.kill();
        }
      }
    }
  }
}
console.log("--- stand-in web shots done ---");
