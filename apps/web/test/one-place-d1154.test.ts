// D1154: Tasks is one place. From the real client in Chrome: a press on any sidebar row opens its task,
// and every place has a drawn, tappable way out at every width (the author was stuck in 专注 on a phone,
// saw one pinned task there, and pressed a pinned task that did nothing).
import { afterAll, beforeAll, describe, expect } from "bun:test";
import { join } from "node:path";
import { CHROME, rendered, type Tab, withChrome } from "./chrome-probe.ts";
import { type Demo, startDemo } from "./demo.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.if(!!CHROME)("in the real client", () => {
  let demo: Demo | undefined;
  let url = "";
  beforeAll(async () => {
    demo = await startDemo("demo-one-row.ts", { DEMO_LANG: "en", DEMO_GROUPS: "1", DEMO_ASKS: "1" });
    url = demo.url;
  }, 60_000);
  afterAll(() => demo?.stop());

  const until = async (tab: Tab, what: string, js: string) => {
    for (const end = performance.now() + 15_000; performance.now() < end; ) {
      if (await tab.probe<boolean>(`!!(${js})`).catch(() => false)) return;
      await sleep(50);
    }
    throw new Error(`${what}: ${await tab.probe("location.hash + ' ' + document.body.innerText.slice(0, 200)")}`);
  };
  /** A real press at the middle of what is drawn there; it fails when something else is on top. */
  const press = async (tab: Tab, find: string, modifiers = 0) => {
    let at: { x: number; y: number; hit: boolean; w: number; h: number } | null = null;
    // A level move draws over the page for a moment: wait for the page itself to be there.
    // And for the list to have come to rest (the row just opened scrolls into view).
    for (let i = 0, y = Number.NaN; i < 60 && !(at?.hit && at.y === y); i++) {
      if (i) await sleep(25);
      y = at?.y ?? Number.NaN;
      at = await tab.probe<{ x: number; y: number; hit: boolean; w: number; h: number } | null>(`(() => { const e = ${find}; if (!e) return null; e.scrollIntoView({ block: "nearest", inline: "nearest" }); const r = e.getBoundingClientRect(); const x = r.x + Math.min(r.width / 2, 40), y = r.y + r.height / 2; const h = document.elementFromPoint(x, y); return { x, y, w: r.width, h: r.height, hit: !!h && e.contains(h) }; })()`);
    }
    expect({ find, there: !!at, hit: at?.hit }).toEqual({ find, there: true, hit: true });
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await tab.send("Input.dispatchMouseEvent", { type, x: at!.x, y: at!.y, ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1, modifiers }) });
    return at!;
  };
  // The demo's tasks ended a few hours ago; just after midnight that is yesterday, and the list has other rows.
  const noon = 12 - new Date().getUTCHours();
  const zone = `Etc/GMT${noon > 0 ? "-" : "+"}${Math.abs(noon)}`;
  const start = async (tab: Tab, w: number, hash: string, keep: Record<string, string> = {}) => {
    await tab.send("Emulation.setTimezoneOverride", { timezoneId: zone });
    await tab.send("Emulation.setDeviceMetricsOverride", { width: w, height: w < 1000 ? 844 : 900, deviceScaleFactor: 1, mobile: w < 1000 });
    await tab.open(`${url}/app?a=${Math.random()}`, "!!document.querySelector('header.top')");
    await tab.probe(`(localStorage.clear(), Object.entries(${JSON.stringify({ "ducter.lang": "en", ...keep })}).forEach(([k, v]) => localStorage.setItem(k, v)), 1)`);
    await tab.open(`${url}/app?b=${Math.random()}`, "!!document.querySelector('header.top')");
    await tab.probe(`(location.hash = ${JSON.stringify(hash)}, 1)`);
  };
  const isAll = `/^#onhand/.test(location.hash) && document.querySelector(".onhand-list")`;

  rendered("every row of the sidebar opens its task: pinned, in a group, already open, at work, finished", async () => {
    await withChrome(async (tab) => {
      await start(tab, 1400, "onhand/full");
      await until(tab, "the sidebar", `document.querySelectorAll(".sb-row[data-sb]").length > 12`);
      const rows = await tab.probe<string[]>(`[...document.querySelectorAll(".sb .sb-row")].map((e) => e.getAttribute("data-sb")).filter((k) => /^(sub:)?task:|^group:/.test(k ?? ""))`);
      expect(rows.length > 12 && rows.some((k) => k.startsWith("group:")) && rows.some((k) => k.startsWith("task:"))).toBe(true);
      for (const k of rows) {
        const row = `document.querySelector('.sb .sb-row[data-sb="${k}"] .sb-main')`;
        const id = k.replace(/^(sub:)?\w+:/, "");
        const open = k.startsWith("group:") ? `document.querySelectorAll(".desk-col .ftabs").length > 0 && location.hash.startsWith("#task=")` : `location.hash.startsWith("#task=${id}") && document.querySelector('.desk-col[data-col="${id}"]')`;
        await press(tab, row);
        await until(tab, `pressed ${k}`, open);
        await press(tab, row); // the one already open: it stays open, never nothing or another place
        await until(tab, `pressed ${k} again`, open);
      }
    });
  });

  rendered("⌘-click puts a task beside, as a pinned group with one Undo that takes it all back", async () => {
    await withChrome(async (tab) => {
      await start(tab, 1400, "task=d1/full");
      await until(tab, "the task alone", `document.querySelector(".desk-col.lone") && !document.querySelector(".desk-col .ftabs")`);
      const sb = `document.querySelectorAll('.sb-row[data-sb^="group:"]').length`;
      // The task draws before the sidebar has its rows: counted then, the demo's own group is not in it.
      await until(tab, "the sidebar", `${sb} && document.querySelector('.sb-row[data-sb="task:d5"]')`);
      const before = await tab.probe<number>(sb);
      await press(tab, `document.querySelector('.sb-row[data-sb="task:d5"] .sb-main')`, process.platform === "darwin" ? 4 : 2);
      await until(tab, "two columns", `document.querySelectorAll(".desk-col .ftabs").length === 2 && document.querySelector(".toast button") && ${sb} === ${before + 1}`);
      await press(tab, `document.querySelector(".toast button")`);
      await until(tab, "undone", `document.querySelector(".desk-col.lone") && ${sb} === ${before} && location.hash.startsWith("#task=d1")`);
    });
  });

  rendered("a task dragged to an edge, and one chosen from the list, stand beside; Undo takes each back", async () => {
    await withChrome(async (tab) => {
      const mod = process.platform === "darwin" ? 4 : 2;
      await start(tab, 1400, "task=w2/full");
      await until(tab, "the task alone", `document.querySelector(".desk-col.lone")`);
      await until(tab, "at rest", `!document.activeViewTransition && document.querySelector('.sb-row[data-sb="task:d4"] .sb-main')`);
      const undone = async () => {
        await press(tab, `document.querySelector(".toast button")`);
        await until(tab, "undone", `document.querySelector(".desk-col.lone") && location.hash.startsWith("#task=w2") && document.querySelector('[data-part="pinned"] .sb-row[data-sb="task:w2"]')`);
      };
      const from = await tab.probe<{ x: number; y: number }>(`(() => { const e = document.querySelector('.sb-row[data-sb="task:d4"] .sb-main'); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 }; })()`);
      let down = false;
      const mouse = (type: string, x: number, y: number) => tab.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" || (type === "mouseMoved" && down) ? 1 : 0, clickCount: 1 }).then(() => void (down = type === "mousePressed" || (type === "mouseMoved" && down)));
      await mouse("mouseMoved", from.x, from.y);
      await mouse("mousePressed", from.x, from.y);
      for (let i = 1; i <= 10; i++) await mouse("mouseMoved", from.x + ((1380 - from.x) * i) / 10, from.y + ((500 - from.y) * i) / 10);
      await until(tab, "held", `document.querySelector(".desk-ghost")`);
      await mouse("mouseReleased", 1380, 500);
      await until(tab, "dropped at the right", `[...document.querySelectorAll(".desk-col")].map((c) => c.dataset.col).join() === "w2,d4" && document.querySelector(".toast button")`);
      await undone();
      const key = (type: string, k: string, code: string, vk: number, modifiers = 0) => tab.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers });
      await key("rawKeyDown", "\\", "Backslash", 220, mod);
      await until(tab, "the list to choose from", `document.activeElement?.matches("input")`);
      await key("rawKeyDown", "Enter", "Enter", 13);
      await until(tab, "chosen beside", `document.querySelectorAll(".desk-col .ftabs").length === 2 && document.querySelector(".toast button")`);
      await undone();
    });
  });

  rendered("with no sidebar, Auto and the past stay one press away from All tasks", async () => {
    await withChrome(async (tab) => {
      for (const w of [390, 820]) {
        await start(tab, w, "onhand");
        await until(tab, "the page", isAll);
        expect(await tab.probe<string[]>(`[...document.querySelectorAll(".past-links .past-link")].map((e) => e.textContent.replace(/\\d+/, "n"))`)).toEqual(["Auto n", "Past tasks", "Done for you"]);
      }
    });
  });

  // D1263: ⋯ and Find stand in the bar on the page by things; any other arrangement is named over its rows.
  rendered("a phone's first screen is the work, everything else in its menu", async () => {
    await withChrome(async (tab) => {
      const top = `document.querySelector('.onhand-list .need-card')?.getBoundingClientRect().top`;
      for (const w of [320, 390, 820]) {
        await start(tab, w, "onhand");
        await until(tab, "the asks", top);
        await until(tab, `${w}: the first row in the first 300`, `${top} <= 300`);
        // The lit tab says where this is; the heading is spoken.
        expect(await tab.probe<string>(`document.querySelector("main h1").className`)).toBe("sr");
        expect(await tab.probe<number>(`document.querySelectorAll(".onhand-list .seg, .onhand-list .find").length`)).toBe(0);
      }
      const menu = `document.querySelector(".arrange-open")`;
      const item = (words: string) => `[...document.querySelectorAll(".filter-menu button")].find((e) => e.textContent.trim() === ${JSON.stringify(words)})`;
      expect(await tab.probe<number>(`document.querySelectorAll(".arrange-open").length`)).toBe(0);
      await press(tab, `document.querySelector("header.top .more-btn")`);
      await press(tab, item("Compact"));
      await until(tab, "compact", `/, compact$/.test(${menu}.textContent) && document.querySelector(".lrow")`);
      await press(tab, menu);
      await press(tab, item("Filter…"));
      await press(tab, `[...document.querySelectorAll(".filter-menu .frow")].find((e) => /^State/.test(e.textContent))`);
      await press(tab, item("Waiting"));
      await until(tab, "the filter's own line", `document.querySelector(".filter-line .fl-fact")?.textContent === "Waiting"`);
      await press(tab, `document.querySelector(".filter-line .filter-clear")`);
      // Find stands in the line's place, with the caret; Cancel gives the line back.
      await press(tab, `document.querySelector(".find-open")`);
      await until(tab, "Find", `document.activeElement?.id === "onhand-find" && !${menu}`);
      await press(tab, `document.querySelector(".list-toolbar .btn")`);
      await until(tab, "the line again", menu);
    });
  });

  rendered("with no sidebar, Auto is a place in the menu, first after Tasks", async () => {
    await withChrome(async (tab) => {
      await start(tab, 390, "");
      await press(tab, `document.querySelector(".places-btn")`);
      const names = `[...document.querySelectorAll(".places-list button")].map((e) => e.textContent.trim()).filter((x) => !/^Update/.test(x))`;
      await until(tab, "the places", `${names}.length > 3`);
      expect((await tab.probe<string[]>(names)).slice(0, 2)).toEqual(["Tasks", "Auto"]);
      await press(tab, `[...document.querySelectorAll(".places-list button")].find((e) => e.textContent.trim() === "Auto")`);
      await until(tab, "who is on duty", `document.querySelector(".ar-page")`);
    });
  });

  rendered("a task that waits says it once, and offers nothing destructive on its face", async () => {
    await withChrome(async (tab) => {
      for (const w of [390, 1400]) {
        await start(tab, w, w >= 1000 ? "task=w2/full" : "task=w2");
        await until(tab, "the wait", `document.querySelector(".watch .watch-facts")`);
        // With its name in the bar the page's title is what it waits for; on a phone that leads the block.
        const words = "Waiting until the build of Orchard 0.9.42-rc.1 finishes";
        expect(await tab.probe<string>(`document.querySelector(${w >= 1000 ? '".task-page h1"' : '".watch .watch-for"'}).textContent`)).toBe(words);
        expect(await tab.probe<number>(`document.querySelector(".task-page").textContent.split(${JSON.stringify(words)}).length - 1`)).toBe(1);
        expect(await tab.probe<string[]>(`[...document.querySelectorAll(".watch .watch-facts > span")].map((e) => e.textContent.replace(/\\d+:\\d+/, "t").replace(/\\d+/, "n"))`)).toEqual(["Next look in n min", "Looks every n min", "Last at t", "Nothing new yet"]);
        expect(await tab.probe<number>(`document.querySelectorAll(".task-page .watch svg:not(.chev-g), .task-page .groove-track, .task-page .wait-end").length`)).toBe(0);
        expect(await tab.probe<string[]>(`[...document.querySelectorAll(".task-page button")].map((e) => e.textContent.trim()).filter((x) => /Put down/.test(x))`)).toEqual([]);
        // How it checks is one press away, in the same block.
        await press(tab, `document.querySelector(".watch .watch-how")`);
        await until(tab, "how it checks", `document.querySelector(".watch .kv code.check")`);
      }
    });
  });

  rendered("a group's bar says the whole way back wherever it fits", async () => {
    await withChrome(async (tab) => {
      for (const w of [1024, 1100, 1180, 1400]) {
        await start(tab, w, "task=w3/full");
        await until(tab, "the layout", `document.querySelector(".top.of-group .here")`);
        expect([w, await tab.probe<string[]>(`[...document.querySelectorAll(".top .trail > :not(.slash)")].filter((e) => e.offsetWidth).map((e) => e.textContent.trim())`)]).toEqual([w, ["Conversation", "All tasks", "The export work"]]);
        expect(await tab.probe<boolean>(`(() => { const e = document.querySelector(".top .here"); return e.scrollWidth <= e.clientWidth + 1; })()`)).toBe(true);
      }
      // A task alone has more in its bar: with no room for the trail, ‹ All tasks stands there.
      await start(tab, 1000, "task=d1/full");
      await until(tab, "the way up", `[...document.querySelectorAll(".top .crumb-up, .top .trail > .crumb")].some((e) => e.offsetWidth && /All tasks/.test(e.textContent))`);
    });
  });

  rendered("a row that asks is answered where it stands; one that merges only opens", async () => {
    await withChrome(async (tab) => {
      // D1263: a phone's question stands on its thing's card; a wide screen's on its row.
      const row = (id: string) => `.onhand-list :is([data-row="${id}"], [data-has~="${id}"])`;
      const act = (id: string, n: number) => `document.querySelectorAll('${row(id)} :is(.tr-acts, .nc-acts) .btn')[${n}]`;
      for (const w of [390, 1400]) {
        await start(tab, w, w >= 1000 ? "onhand/full" : "onhand");
        await until(tab, "the asks", `document.querySelectorAll('.onhand-list :is(.k-needs, .need-card)').length >= 2`);
        expect(await tab.probe<number>("document.querySelectorAll('.onhand-list .decision').length")).toBe(0);
        const words = (id: string) => tab.probe<string[]>(`[...document.querySelectorAll('${row(id)} :is(.tr-acts, .nc-acts) .btn .lbl')].map((e) => e.textContent)`);
        expect(await words("n1")).toEqual(["English first", "Reply…"]);
        expect(await words("n4")).toEqual(["Open"]);
        if (w < 1000) await until(tab, "a thumb's height, not the whole width", `(() => { const r = ${act("n1", 0)}.getBoundingClientRect(); return r.height >= 44 && r.width < innerWidth * 0.8; })()`);
        // Reply… opens the card's own field under the row, and Cancel takes it back.
        await press(tab, act("n1", 1));
        await until(tab, "the field", `document.querySelector('${row("n1")} .ask-reply textarea')`);
        await press(tab, `document.querySelectorAll('${row("n1")} .ask-reply .btn')[1]`);
        await until(tab, "the buttons again", act("n1", 1));
      }
      await press(tab, act("n4", 0));
      await until(tab, "opened", `location.hash.startsWith("#task=n4")`);
      await press(tab, `document.querySelector('.sb-place[data-place="all"] .sb-main')`);
      await until(tab, "back", act("n1", 0));
      await press(tab, act("n1", 0));
      await until(tab, "answered", `!${act("n1", 0)} && /^#onhand/.test(location.hash)`);
    });
  });

  for (const w of [320, 390, 744, 1000, 1366])
    rendered(`${w}: from a task and a layout back to everything, and on to the conversation, by what is drawn`, async () => {
      const full = w >= 1000 ? "/full" : "";
      await withChrome(async (tab) => {
        // A device that looked at Tasks in 专注 lands on a layout once, and All tasks is one press away.
        await start(tab, w, "", { "ducter.onhand.mode": "focus" });
        await tab.probe(`(location.hash = "onhand${full}", 1)`);
        await until(tab, "Tasks", `document.querySelector(".onhand-list, .task-page")`);
        const toAll = w >= 1000 ? `document.querySelector('.sb-place[data-place="all"] .sb-main')` : `document.querySelector(".pin-tabs .ftab.all .ftab-b")`;
        for (const at of ["d1", "w3"]) {
          await tab.probe(`(location.hash = "task=${at}${full}", 1)`);
          await until(tab, `task ${at}`, `location.hash.startsWith("#task=${at}") && document.querySelector(".task-page")`);
          const b = await press(tab, toAll);
          if (w < 1000) expect(Math.min(b.w, b.h)).toBeGreaterThanOrEqual(44);
          await until(tab, `${at}: All tasks`, isAll);
        }
        expect(await tab.probe<number>("document.documentElement.scrollWidth - innerWidth")).toBeLessThanOrEqual(0);
        if (w < 1000) {
          // D1263: on the page by things a pinned one is marked where it stands, so there is no second row of them.
          expect(await tab.probe<number>(`document.querySelectorAll(".pin-tabs").length`)).toBe(0);
          expect(await tab.probe<string[]>(`["w1", "w3", "w6", "w4", "w5", "w2", "d4"].filter((id) => !document.querySelector('.onhand-list [data-has~="' + id + '"]'))`)).toEqual([]);
          await tab.probe(`(location.hash = "task=w3", 1)`);
          await until(tab, "a task's row of tabs", `document.querySelectorAll(".pin-tabs .ftab").length > 3`);
          // Everything pinned is in a task's one row, each opens, and the row stays.
          const tabs = await tab.probe<string[]>(`[...document.querySelectorAll(".pin-tabs .ftab")].map((e) => e.dataset.tab)`);
          expect(tabs).toEqual(["", "w1", "g1", "w3", "w6", "w4", "w5", "w2", "d4"]);
          for (const id of tabs.slice(1)) {
            await press(tab, `document.querySelector('.pin-tabs .ftab[data-tab="${id}"] .ftab-b')`);
            await until(tab, `tab ${id}`, `location.hash.startsWith("#task=${id}") && document.querySelector('.pin-tabs .ftab.on[data-tab="${id}"]')`);
          }
          await press(tab, toAll);
          await until(tab, "All tasks", isAll);
        }
        // And from All tasks to the conversation.
        await press(tab, w >= 1000 ? `[...document.querySelectorAll(".top .crumb")].find((e) => e.offsetWidth)` : `document.querySelector(".top .back")`);
        await until(tab, "the conversation", `location.hash === "" || location.hash === "#"`);
      });
    });
});
