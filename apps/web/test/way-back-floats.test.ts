// D1128: the way back floats over the transcript, in the conversation and in an opened task: the
// transcript is as tall with it as without, so nothing moves as it comes and goes. The real client.
//   DUCTER_SHOTS=<dir> also takes the pictures (DEMO_LANG, DARK=1).
import { afterAll, beforeAll, describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, rendered, withChrome } from "./chrome-probe.ts";
import { type Demo, startDemo } from "./demo.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The scroller of the view, how tall it is, and the way back over it. */
const SEEN = (pane: string, btn: string) => `(() => {
  const at = document.querySelector(${JSON.stringify(btn)});
  const el = document.querySelector(${JSON.stringify(pane)});
  if (!el) return null;
  const s = el.getBoundingClientRect(), b = at?.getBoundingClientRect();
  return { tall: el.clientHeight, room: el.scrollHeight - el.clientHeight, bottom: s.bottom, btn: b && { top: b.top, bottom: b.bottom, right: s.right - b.right, wide: s.width, hit: at.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)) } };
})()`;
type Seen = { tall: number; room: number; bottom: number; btn?: { top: number; bottom: number; right: number; wide: number; hit: boolean } } | null;

describe.if(!!CHROME)("the way back floats", () => {
  const lang = process.env.DEMO_LANG ?? "zh";
  let demo: Demo | undefined;
  let url = "";
  beforeAll(async () => {
    demo = await startDemo("demo-sidebar.ts", { DEMO_LANG: lang, DEMO_MEM: "none", DEMO_STATE: "focus", DEMO_TALK: "1" });
    url = demo.url;
  }, 60_000);
  afterAll(() => demo?.stop());

  for (const w of [320, 390, 1000, 1400]) {
    rendered(`${w}: the transcript keeps its height`, async () => {
      await withChrome(async (tab) => {
        const shots = process.env.DUCTER_SHOTS;
        const phone = w < 1000;
        await tab.send("Emulation.setDeviceMetricsOverride", { width: w, height: phone ? 700 : 760, deviceScaleFactor: shots ? 2 : 1, mobile: phone });
        if (process.env.DARK) await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
        await tab.open(`${url}/app?a=${w}`, "!!document.querySelector('header.top')");
        await tab.probe(`(localStorage.setItem("ducter.lang", ${JSON.stringify(lang)}), 1)`);
        for (const [name, hash, pane, btn] of [
          ["conversation", "", ".scroll[role=log], .pane.conv > .scroll, main.scroll", ".way-back"],
          ["task", phone ? "#task=t1" : "#task=t1/full", "main.scroll", ".jump"],
        ] as const) {
          await tab.open(`${url}/app?b=${w}${name}${hash}`, `!!document.querySelector(${JSON.stringify(pane)})`);
          const read = () => tab.probe<Seen>(SEEN(pane, btn));
          const until = async (ok: (s: NonNullable<Seen>) => boolean, what: string) => {
            let s: Seen = null;
            for (let i = 0; i < 100; i++) {
              s = await read();
              if (s && ok(s)) return s;
              await sleep(50);
            }
            throw new Error(`${w} ${name}: ${what}: ${JSON.stringify(s)}`);
          };
          // D1263: on a phone an opened thing is its story, with every step behind one line.
          if (name === "task" && phone)
            for (let i = 0; i < 100 && !(await tab.probe<boolean>(`((e) => !!e && (e.click(), true))(document.querySelector(".thing-steps button"))`)); i++) await sleep(50);
          await until((s) => s.room > 150, "nothing to scroll");
          await tab.probe(`(document.querySelector(${JSON.stringify(pane)}).scrollTop = 1e6, 1)`);
          // Measured once the page has stopped changing: the line of what waits comes a moment after
          // the conversation and takes its own height (CI, 2026-12-24).
          const steady = async (ok: (s: NonNullable<Seen>) => boolean, what: string) => {
            let last = await until(ok, what);
            for (let same = 0, i = 0; same < 12 && i < 200; i++) {
              await sleep(50);
              const now = await until(ok, what);
              same = now.tall === last.tall ? same + 1 : 0;
              last = now;
            }
            return last;
          };
          const end = await steady((s) => !s.btn, "the way back at the end");
          await tab.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: phone ? w / 2 : w / 2 + 60, y: 300, deltaX: 0, deltaY: -1500 });
          const at = await steady((s) => !!s.btn, "no way back"); // it has settled in too
          expect({ w, name, tall: at.tall }).toEqual({ w, name, tall: end.tall });
          expect(at.btn!.hit).toBe(true);
          // D1131: at the end of the reading column, clear of the cards that start at the other side.
          expect(Math.abs(at.btn!.right - Math.max(12, (at.btn!.wide - 720) / 2))).toBeLessThan(2);
          expect(at.btn!.bottom).toBeLessThan(at.bottom);
          expect(at.btn!.bottom).toBeGreaterThan(at.bottom - 24);
          if (shots) {
            mkdirSync(shots, { recursive: true });
            const r = await tab.send("Page.captureScreenshot", { format: "png" });
            writeFileSync(join(shots, `web-${name}-${w}-${lang}${process.env.DARK ? "-dark" : ""}.png`), Buffer.from(r.data, "base64"));
          }
        }
      });
    });
  }
});
