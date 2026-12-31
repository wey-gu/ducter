// D1263, the wide window (things-wide.tsx) in the real client on the made-up shop: the phone's list, in its order, stands
// once at the left, and beside it what is open; from each place a visible way back; the question is answered in the pane;
// nothing runs past an edge at the iPad's widths; an older home and a narrow window keep what they had.
import { afterAll, beforeAll, describe, expect } from "bun:test";
import { CHROME, rendered, type Tab, withChrome } from "./chrome-probe.ts";
import { type Demo, startDemo } from "./demo.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const noon = 12 - new Date().getUTCHours();
const TZ = `Etc/GMT${noon > 0 ? "-" : "+"}${Math.abs(noon)}`;
const names = `[...document.querySelectorAll(".by-things :is(.nc-n, .th-n)")].map((e) => (e.querySelector(".th-pin") ? e.firstChild.textContent : e.textContent).trim())`;

describe.if(!!CHROME)("the wide window by things", () => {
  const demos: Partial<Record<"zh" | "en", Demo>> = {};
  beforeAll(async () => {
    demos.zh = await startDemo("demo-things.ts", { TZ, DEMO_LANG: "zh" });
    demos.en = await startDemo("demo-things.ts", { TZ, DEMO_LANG: "en" });
  }, 120_000);
  afterAll(() => Object.values(demos).forEach((d) => d.stop()));

  const until = async (tab: Tab, what: string, js: string, ms = 15_000) => {
    for (const end = performance.now() + ms; performance.now() < end; ) {
      if (await tab.probe<boolean>(`!!(${js})`).catch(() => false)) return;
      await sleep(50);
    }
    throw new Error(`${what}: ${await tab.probe("location.hash + ' ' + document.body.innerText.slice(0, 300)")}`);
  };
  const start = async (tab: Tab, lang: "zh" | "en", w: number, hash: string) => {
    const url = demos[lang]!.url;
    await tab.send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.open(`${url}/app?a=${Math.random()}`, "!!document.querySelector('header.top')");
    await tab.probe(`(localStorage.clear(), localStorage.setItem("ducter.lang", "${lang}"), 1)`);
    await tab.open(`${url}/app?b=${Math.random()}#${hash}`, "!!document.querySelector('header.top')");
    if (w >= 1000) await until(tab, "the list", `document.querySelectorAll(".tw .by-things .thing-line").length > 3`);
  };
  const click = (tab: Tab, js: string) => tab.probe(`((e) => { if (!e) throw new Error("not there: " + ${JSON.stringify(js)}); e.click(); return 1; })(${js})`);
  const on = `document.querySelector(".tw [aria-current=page]")?.textContent ?? ""`;

  rendered("the phone's list in the phone's order, once; the conversation beside it until something opens", async () => {
    await withChrome(async (tab) => {
      await start(tab, "en", 390, "onhand");
      await until(tab, "the phone's page", `document.querySelectorAll(".by-things .thing-line").length > 3`);
      const phone = await tab.probe<string[]>(names);
      await start(tab, "en", 1000, "onhand");
      expect(await tab.probe<string[]>(names)).toEqual(phone);
      await until(tab, "the conversation", `document.querySelector(".tw-pane #composer")`);
      expect(await tab.probe<number>(`document.querySelectorAll(".by-things").length`)).toBe(1);
      expect(await tab.probe<string>("location.hash")).not.toContain("onhand");
    });
  });

  rendered("a thing opens beside the list at its start, is answered there, and ‹ goes back to the conversation", async () => {
    await withChrome(async (tab) => {
      await start(tab, "en", 1000, "");
      expect(await tab.probe<number>(`document.querySelectorAll(".tw .need-card button.btn").length`)).toBe(0);
      await click(tab, `document.querySelector(".tw .nc-main")`);
      await until(tab, "the thing", `document.querySelector(".tw-pane .task-page .thing-ask")`);
      expect(await tab.probe<number>(`document.querySelector(".tw-pane .task-page").scrollTop`)).toBe(0);
      expect(await tab.probe<string>(on)).toContain("Waiting for your answer");
      await click(tab, `[...document.querySelectorAll(".tw .ti-main")].find((e) => e.textContent.includes("Coupon"))`);
      await until(tab, "the next thing", `document.querySelector(".tw-pane .task-head h1")?.textContent.includes("Coupon")`);
      expect(await tab.probe<string>(on)).toContain("Coupon");
      await click(tab, `document.querySelector(".tw-pane .crumb-up")`);
      await until(tab, "the conversation", `document.querySelector(".tw-pane #composer")`);
      await click(tab, `document.querySelector(".tw .nc-main")`);
      await until(tab, "the partner's field", `document.querySelector(".tw-talk")`);
      await click(tab, `document.querySelector(".tw-talk")`);
      await until(tab, "a place to write to the partner", `document.activeElement?.id === "composer"`);
    });
  });

  rendered("a row pressed with ⌘, or carried over what is open, stands beside it; its heading brings the two back, and a thing opens alone", async () => {
    await withChrome(async (tab) => {
      await start(tab, "en", 1400, "");
      const cols = `document.querySelectorAll(".tw-pane .desk-col").length`;
      const row = (s: string) => `[...document.querySelectorAll(".tw :is(.ti-main, a.tl-main, .nc-main)")].find((e) => e.textContent.includes("${s}"))`;
      await click(tab, row("New home page"));
      await until(tab, "the thing alone", `document.querySelector(".tw-pane .thing-ask") && ${cols} === 1`);
      await tab.probe(`(${row("Coupon")}.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true })), 1)`);
      await until(tab, "the two side by side", `${cols} === 2`);
      await until(tab, "the home knows them", `document.querySelector(".tw .th-beside")`);
      await click(tab, row("Coupon"));
      await until(tab, "a thing alone", `${cols} === 1`);
      await click(tab, `document.querySelector(".tw .th-beside")`);
      await until(tab, "side by side again", `${cols} === 2`);
      await click(tab, row("Move to the new server"));
      await until(tab, "another thing alone", `${cols} === 1 && document.querySelector(".tw-pane .task-head h1")?.textContent.includes("Move")`);
      const mouse = (type: string, x: number, y: number) => tab.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
      await tab.probe(`(${row("competitors")}.scrollIntoView({ block: "center" }), 1)`);
      await sleep(300);
      const p = await tab.probe<{ x: number; y: number }>(`((r) => ({ x: r.x + 90, y: r.y + 12 }))(${row("competitors")}.getBoundingClientRect())`);
      await mouse("mousePressed", p.x, p.y);
      for (const x of [p.x + 30, 700, 1380]) await mouse("mouseMoved", x, 450), await sleep(60);
      await until(tab, "the row in the hand", `document.querySelector(".desk-ghost")`);
      await mouse("mouseReleased", 1380, 450);
      await until(tab, "the carried one beside", `${cols} === 2`);
    });
  });

  rendered("a right-click on a row has its menu; the arrows walk the list", async () => {
    await withChrome(async (tab) => {
      await start(tab, "zh", 1000, "");
      await tab.probe(`((e) => { const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.x + 40, clientY: r.y + 10 })); return 1; })(document.querySelector(".tw a.tl-main"))`);
      await until(tab, "the row's menu", `document.querySelector(".sb-menu [role^=menuitem]")`);
      await tab.probe(`(document.querySelector(".sb-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), 1)`);
      const walked = await tab.probe<boolean>(`((a) => { a.focus(); a.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })); return document.activeElement !== a && !!document.activeElement.closest(".tw"); })(document.querySelector(".tw .nc-main"))`);
      expect(walked).toBe(true);
    });
  });

  rendered("nothing is cut from 744 to 1400, in both languages, and each place shows its way back", async () => {
    await withChrome(async (tab) => {
      for (const lang of ["zh", "en"] as const)
        for (const w of [744, 820, 1000, 1024, 1180, 1366, 1400]) {
          await start(tab, lang, w, "task=home");
          await until(tab, "the thing", `document.querySelector(".task-page .thing-ask")`);
          await sleep(150);
          const bad = await tab.probe<string[]>(`(() => { const bad = [], W = innerWidth, side = document.querySelector(".tw")?.getBoundingClientRect();
            for (const e of document.querySelectorAll(".tw *, header.top *")) { if (e.closest(".sr, svg, .oh-face")) continue; const r = e.getBoundingClientRect(); if (r.width && (r.right > (side && e.closest(".tw") ? side.right : W) + 0.5 || r.left < -0.5)) bad.push("past the edge: " + e.className + " " + e.textContent.slice(0, 24)); }
            const back = [...document.querySelectorAll("header.top button, header.top a")].find((e) => { const r = e.getBoundingClientRect(); return /对话|任务|Conversation|Tasks/.test(e.textContent + e.ariaLabel) && r.width > 0 && r.height >= 32 && r.left >= 0 && r.right <= W; });
            if (!back) bad.push("no way back");
            if (document.documentElement.scrollWidth > W) bad.push("the page is " + document.documentElement.scrollWidth + " wide");
            return bad; })()`);
          expect({ lang, w, bad }).toEqual({ lang, w, bad: [] });
        }
    });
  }, 120_000);
});
