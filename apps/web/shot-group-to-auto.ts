// D-PENDING-BRIDGEDOOR (design/channels.md §18.2): the Auto page's groups row, from the real web client
// against demo-group-to-auto.ts, in headless Chrome at 390 and 1400, zh and en, light and dark: the
// whole page, its rules card, and the groups row closed and opened (the one way to connect), 2x.
// Into .shots/group-to-auto/web. One demo per language and state (their ports and keeps below):
//   DUCTER_PORT=7621 DEMO_LANG=zh DEMO_GROUPS=some bun apps/web/demo-group-to-auto.ts   (and en / none)
//   RUNS="some:zh:7621:kp_…,some:en:7622:kp_…,none:zh:7623:kp_…,none:en:7624:kp_…" bun apps/web/shot-group-to-auto.ts
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openPage, sleep } from "./cdp-lite.ts";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "group-to-auto", "web");
mkdirSync(OUT, { recursive: true });
const runs = (process.env.RUNS ?? "").split(",").filter(Boolean).map((r) => {
  const [state, lang, port, keep] = r.split(":");
  return { state: state!, lang: lang as "zh" | "en", port: Number(port), keep: keep! };
});
if (!runs.length) throw new Error("RUNS is needed (state:lang:port:keep, comma-separated)");

type Box = { x: number; y: number; width: number; height: number };
const boxOf = (sel: string, w: number, max = 900) => `(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  if (!el) return null;
  el.scrollIntoView({ block: "center" });
  const r = el.getBoundingClientRect();
  return { x: Math.max(0, r.x - 8), y: Math.max(0, r.y - 8), width: Math.min(r.width + 16, ${w}), height: Math.min(r.height + 16, ${max}) };
})()`;
// The groups row: the edit-row whose label is the groups label.
const rowSel = (label: string) => `(() => [...document.querySelectorAll(".kp-rules .edit-row")].find((r) => r.querySelector(".k")?.textContent === ${JSON.stringify(label)}))()`;

for (const run of runs) {
  const label = run.lang === "zh" ? "群" : "Chat groups";
  for (const w of [390, 1400]) {
    for (const dark of [false, true]) {
      const page = await openPage({ width: w, height: w < 600 ? 844 : 1000, dark, phone: w < 600 });
      try {
        await page.send("Page.navigate", { url: `http://127.0.0.1:${run.port}/app` });
        await sleep(600);
        await page.eval(`localStorage.setItem("ducter.lang", ${JSON.stringify(run.lang)})`);
        await page.send("Page.navigate", { url: `http://127.0.0.1:${run.port}/app#keep=${run.keep}/full` });
        await sleep(200);
        await page.send("Page.reload");
        if (!(await page.waitText(run.lang === "zh" ? "限制" : "Limits", 10_000)))
          throw new Error(`no groups row at ${w} ${run.lang} ${dark}: ${(await page.eval<string>("document.body.innerText")).slice(0, 600)}`);
        await sleep(500);
        const name = `web-${run.state}-${w}-${run.lang}-${dark ? "dark" : "light"}`;
        await page.shot(join(OUT, `${name}.png`));
        const card = await page.eval<Box | null>(boxOf(".kp-rules", w));
        await sleep(300);
        if (card) await page.shot(join(OUT, `${name}-rules.png`), card);
        // Opened: the one way to connect.
        await page.eval(`(() => { const r = ${rowSel(label)}; (r?.querySelector("button") ?? r)?.click(); })()`);
        await sleep(500);
        const open = await page.eval<Box | null>(`(() => {
          const r = ${rowSel(label)};
          if (!r) return null;
          r.scrollIntoView({ block: "center" });
          const b = r.getBoundingClientRect();
          return { x: Math.max(0, b.x - 8), y: Math.max(0, b.y - 8), width: Math.min(b.width + 16, ${w}), height: Math.min(b.height + 16, 600) };
        })()`);
        await sleep(300);
        if (open) await page.shot(join(OUT, `${name}-open.png`), open);
        console.log(name, open ? "" : "(no open row)");
      } finally {
        await page.close();
      }
    }
  }
}
