// D1263: the phone's Tasks page by the things the person asked for, in the real client on a made-up shop (demo-things.ts):
// each thing once under the person's own headings, a review never a row; nothing past the edge at 320, in both languages
// and with text at 200 %; a thumb's height on all of it; what is answered or gets done keeps its place while they look;
// an opened thing says its parts, and a part whose it is; the other arrangements are kept behind ⋯.
import { afterAll, beforeAll, describe, expect } from "bun:test";
import { CHROME, rendered, type Tab, withChrome } from "./chrome-probe.ts";
import { type Demo, startDemo } from "./demo.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// What the demo got done was hours ago, and the home says which day that is: at noon there it is today whenever this runs.
const noon = 12 - new Date().getUTCHours();
const TZ = `Etc/GMT${noon > 0 ? "-" : "+"}${Math.abs(noon)}`;
const names = `[...document.querySelectorAll(".by-things :is(.nc-n, .th-n)")].map((e) => (e.querySelector(".th-pin") ? e.firstChild.textContent : e.textContent).trim())`;

describe.if(!!CHROME)("the phone's page by things", () => {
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
  const start = async (tab: Tab, url: string, lang: "zh" | "en", w: number, hash = "onhand", h = 844) => {
    await tab.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: true });
    await tab.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await tab.open(`${url}/app?a=${Math.random()}`, "!!document.querySelector('header.top')");
    await tab.probe(`(localStorage.clear(), localStorage.setItem("ducter.lang", "${lang}"), 1)`);
    await tab.open(`${url}/app?b=${Math.random()}#${hash}`, "!!document.querySelector('header.top')");
    if (hash === "onhand") await until(tab, "the page", `document.querySelectorAll(".by-things .thing-line").length > 3`);
  };
  const click = (tab: Tab, js: string) => tab.probe(`((e) => { if (!e) throw new Error("not there: " + ${JSON.stringify(js)}); e.click(); return 1; })(${js})`);

  rendered("each thing once, whole under the person's headings; a review is no row", async () => {
    await withChrome(async (tab) => {
      await start(tab, demos.en!.url, "en", 390);
      expect(await tab.probe(names)).toEqual(["New home page", "Coupon codes don't work", "Smaller product pictures", "New arrivals newsletter", "Move to the new server", "Send the old domain to the new one", "Sort last year's invoices by month", "Answer customers' messages", "A table of competitors' prices", "A stall at the spring fair", "Letter size on the labels", "CV in English"]);
      expect(await tab.probe(`[...document.querySelectorAll(".by-things h2")].map((e) => e.textContent.trim()).slice(0, 4)`)).toEqual(["The shop", "The move", "Other", "Done today"]);
      expect(await tab.probe(`document.querySelector(".by-things .oh-say").textContent.trim()`)).toBe("One thing needs you.");
      expect(await tab.probe(`document.querySelectorAll(".by-things .need-card").length`)).toBe(1);
    });
  });

  rendered("nothing runs past the edge at 320 and 390, in both languages, with text at 200 % too, and all of it takes a thumb", async () => {
    await withChrome(async (tab) => {
      for (const lang of ["zh", "en"] as const)
        for (const [w, size] of [[320, 100], [390, 100], [390, 200]] as const) {
          await start(tab, demos[lang]!.url, lang, w);
          await tab.probe(`(document.documentElement.style.fontSize = "${size}%", 1)`);
          await sleep(120);
          const bad = await tab.probe<string[]>(`(() => { const bad = [], W = innerWidth;
            for (const e of document.querySelectorAll("header.top *, .by-things *")) { if (e.closest(".sr") || e.classList.contains("sr")) continue; const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 0.5 || r.left < -0.5) && !e.closest("svg, img, .tmark, .oh-face")) bad.push("past the edge: " + e.className + " " + e.textContent.slice(0, 24)); }
            for (const e of document.querySelectorAll(".by-things :is(.ti-main, a.tl-main, .nc-main, .btn, .past-link)")) { const h = e.getBoundingClientRect().height; if (h < 43.9) bad.push(h + " px: " + e.textContent.slice(0, 24)); }
            for (const e of document.querySelectorAll(".by-things :is(.nc-n, .tl-tx .th-n)")) if (e.scrollWidth > e.clientWidth + 1) bad.push("cut: " + e.textContent);
            if (document.documentElement.scrollWidth > W) bad.push("the page is " + document.documentElement.scrollWidth + " wide");
            return bad; })()`);
          expect({ lang, w, size, bad }).toEqual({ lang, w, size, bad: [] });
        }
    });
  });

  rendered("an opened thing says its parts; a part says whose it is, one press back", async () => {
    await withChrome(async (tab) => {
      await start(tab, demos.en!.url, "en", 390);
      await click(tab, `[...document.querySelectorAll(".by-things .ti-main")].find((e) => /Move to the new server/.test(e.textContent))`);
      await until(tab, "the thing", `document.querySelector(".thing-parts")`);
      expect(await tab.probe(`document.querySelector(".thing-parts").innerText.replace(/\\s+/g, " ")`)).toContain("Checked Review the backups after the move: The database backup matches");
      expect(await tab.probe(`document.querySelector(".task-head h1").textContent.trim() + "|" + document.querySelector(".thing-now").textContent.trim()`)).toBe("Move to the new server|Done; being checked.");
      // No second list over it, and its story: their own words, never a title we made.
      expect(await tab.probe(`document.querySelectorAll(".pin-tabs").length`)).toBe(0);
      expect(await tab.probe(`[...document.querySelectorAll(".st.said .st-w")].map((e) => e.textContent.trim())`)).toEqual(["Move to a cheaper server, and don't lose anything."]);
      expect(await tab.probe(`document.querySelector("#composer-task").placeholder || document.querySelector(".composer-wrap").textContent`)).toContain("About Move to the new server");
      await click(tab, `document.querySelector(".thing-parts .tp")`);
      await until(tab, "the part", `document.querySelector(".thing-of")`);
      expect(await tab.probe(`document.querySelector(".thing-of").textContent.trim()`)).toBe("Part of “Move to the new server”");
      const back = `document.querySelector("header.top .back")`;
      expect(await tab.probe(`${back}.textContent.trim()`)).toBe("Move to the new server");
      await click(tab, back);
      await until(tab, "back on the thing", `document.querySelector(".thing-parts") && location.hash.includes("task=move")`);
      expect(await tab.probe(`${back}.textContent.trim()`)).toBe("Tasks");
      await click(tab, back);
      await until(tab, "the list", `document.querySelector(".by-things")`);
    });
  });

  rendered("a question stands at the top of its page as on its card; what was said and what came of it with its files; every step under it", async () => {
    await withChrome(async (tab) => {
      await start(tab, demos.en!.url, "en", 390, "task=home");
      await until(tab, "the story", `document.querySelectorAll(".thing-story .st").length > 3`);
      expect(await tab.probe(`document.querySelector("main .thing-ask .q").textContent.trim()`)).toBe("Six new arrivals or eight? Six fit one phone screen.");
      expect(await tab.probe(`document.querySelector(".thing-ask .btn.primary").textContent.trim()`)).toBe("Show six");
      expect(await tab.probe(`document.querySelectorAll(".ask-dock").length`)).toBe(0);
      expect(await tab.probe(`document.querySelector("main.task-page").scrollTop`)).toBe(0);
      expect(await tab.probe(`[...document.querySelectorAll(".thing-story .st")].map((e) => (e.classList.contains("said") ? "said: " : "came: ") + e.querySelector(".st-w").textContent.trim().slice(0, 24) + (e.querySelector(".proof") ? " +" + e.querySelector(".proof").textContent.trim() : ""))`)).toEqual([
        "said: Redo the home page, new ",
        "came: New arrivals and the cat +Preview of the home page",
        "said: The categories are too t",
        "came: The categories take two  +Preview of the home page, version 2",
      ]);
      expect(await tab.probe(`document.querySelectorAll(".turns").length`)).toBe(0);
      await click(tab, `document.querySelector(".thing-steps button")`);
      await until(tab, "every step", `document.querySelector(".turns .turn")`);
      // A link opens a thing: the way back is the list, not a conversation nobody was in.
      expect(await tab.probe(`document.querySelector("header.top .back").textContent.trim()`)).toBe("Tasks");
    });
  });

  rendered("a review has no button that merges the work it reviews", async () => {
    await withChrome(async (tab) => {
      await start(tab, demos.en!.url, "en", 390, "task=home-r1");
      await until(tab, "the part", `document.querySelector(".thing-of") && document.querySelector(".outcome, .headline")`);
      expect(await tab.probe(`/Merge/.test(document.querySelector("main").innerText)`)).toBe(false);
    });
  });

  rendered("the count of what needs you leads to the card, whichever task of the thing asks", async () => {
    await withChrome(async (tab) => {
      await start(tab, demos.en!.url, "en", 390, "");
      await until(tab, "the count", `[...document.querySelectorAll("button")].some((e) => /need|waiting on you/i.test(e.textContent) && e.offsetWidth)`);
      await click(tab, `[...document.querySelectorAll("button")].find((e) => /needs you|waiting on you/i.test(e.textContent + e.ariaLabel) && e.offsetWidth)`);
      await until(tab, "lit where it is", `document.querySelector(".by-things .need-card.door-found")`, 5000);
    });
  });

  rendered("another arrangement is behind ⋯, kept, and the way back is there", async () => {
    await withChrome(async (tab) => {
      const pick = (word: string) => `[...document.querySelectorAll('[role^="menuitem"]')].find((e) => e.textContent.trim() === ${JSON.stringify(word)})`;
      await start(tab, demos.en!.url, "en", 390);
      await click(tab, `document.querySelector("header.top .more-btn")`);
      await until(tab, "the menu", pick("By project"));
      // One ⋯ in the bar: the other places are in it.
      expect(await tab.probe(`document.querySelectorAll("header.top .places-btn").length`)).toBe(0);
      expect(await tab.probe(`["apps", "Settings"].every((w) => [...document.querySelectorAll('[role^="menuitem"]')].some((e) => e.textContent.includes(w)))`)).toBe(true);
      await until(tab, "all of it in sight", `((r) => r.left >= 0 && r.right <= innerWidth)(document.querySelector(".filter-menu").getBoundingClientRect())`, 2000);
      await click(tab, pick("By project"));
      await until(tab, "by project", `!document.querySelector(".by-things") && document.querySelector(".onhand-list")`);
      await tab.open(`${demos.en!.url}/app?c=1#onhand`, "!!document.querySelector('.onhand-list .task-row')");
      expect(await tab.probe(`!!document.querySelector(".by-things")`)).toBe(false);
      await click(tab, `document.querySelector(".arrange-open")`);
      await until(tab, "the menu again", pick("What matters first"));
      await click(tab, pick("What matters first"));
      await until(tab, "by things", `document.querySelector(".by-things")`);
    });
  });

  rendered("an answer, and a thing that gets done, stay where they stand while the person looks", async () => {
    const demo = await startDemo("demo-things.ts", { TZ, DEMO_LANG: "en", DEMO_FINISH: "14000" });
    try {
      await withChrome(async (tab) => {
        await start(tab, demo.url, "en", 390, "onhand", 2000);
        const before = await tab.probe<string[]>(names);
        // Where it stands, and where the next one does: neither moves.
        const top = `["price", "fair"].map((id) => document.querySelector('[data-row="' + id + '"]').getBoundingClientRect().top).join()`;
        const at = await tab.probe<string>(top);
        await until(tab, "it is done", `document.querySelector('[data-row="price"].k-done')`, 25_000);
        expect(await tab.probe(names)).toEqual(before);
        expect(await tab.probe(top)).toBe(at);
        expect(await tab.probe(`document.querySelector('[data-row="price"] .tmark.k-done') ? 1 : 0`)).toBe(1);
        // Opened again, it is among what got done.
        await tab.probe(`(location.hash = "", 1)`);
        await until(tab, "the conversation", `!document.querySelector(".by-things")`);
        await tab.probe(`(location.hash = "onhand", 1)`);
        await until(tab, "the page again", `document.querySelector('.th-paper [data-row="price"]')`);
        // The question answered: the card goes, its thing stays first under its heading.
        await click(tab, `document.querySelector(".need-card .nc-acts .btn")`);
        await until(tab, "answered", `!document.querySelector(".need-card")`);
        expect((await tab.probe<string[]>(names))[0]).toBe("New home page");
      });
    } finally {
      demo.stop();
    }
  });
});
