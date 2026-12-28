// D1221: shots of the words and settings cards, headless, into .shots/auto-words (DUCTER_SHOTS_DIR).
//   bun apps/web/shot-auto-words.ts <folder> [place,…] [case,…] [state,…] [width,…] [lang,…] [light,dark] [open]
// place: conv task auto. A trailing "open" opens every fold first. DUCTER_CDP names a CDP helper module.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const [folder = "web", ...a] = process.argv.slice(2);
const list = (i: number, d: string) => (a[i] || d).split(",");
const OUT = join(process.env.DUCTER_SHOTS_DIR ?? join(ROOT, ".shots"), "auto-words", folder);
mkdirSync(OUT, { recursive: true });
const { chrome } = (await import(process.env.DUCTER_CDP!)) as { chrome: () => Promise<{ kill(): void; open(url: string, w: number, h: number, o: object): Promise<any> }> };
const c = await chrome();
let port = 17400 + Math.floor(Math.random() * 900);
try {
  for (const lang of list(4, "zh,en"))
    for (const which of list(1, "six"))
      for (const state of list(2, "open")) {
        const dir = mkdtempSync(join(tmpdir(), "auto-words-"));
        port++;
        const p = Bun.spawn(["bun", "apps/web/demo-auto-words.ts"], { cwd: ROOT, env: { ...process.env, DUCTER_PORT: String(port), DUCTER_DATA_DIR: dir, DUCTER_MEMORY: "off", DEMO_LANG: lang, DEMO_CASE: which, DEMO_STATE: state }, stdout: "pipe", stderr: "ignore" });
        try {
          let id = "";
          for await (const chunk of p.stdout) {
            const m = /keep (\S+)/.exec(new TextDecoder().decode(chunk));
            if (m) { id = m[1]!; break; }
          }
          for (const w of list(3, "390").map(Number))
            for (const look of list(5, "light"))
              for (const place of list(0, "conv")) {
                if (place === "task" && which === "set") continue; // it comes from no task
                const tab = await c.open(`http://127.0.0.1:${port}/app`, w, w < 500 ? (w === 320 ? 640 : 844) : 860, { dark: look === "dark", touch: w < 500, lang });
                await Bun.sleep(400);
                await tab.ev(`localStorage.setItem("ducter.lang", ${JSON.stringify(lang)}); localStorage.setItem("ducter.notify.asked", "1")`);
                await tab.go(`http://127.0.0.1:${port}/app?r=1${place === "auto" ? `#keep=${id}` : place === "task" ? "#task=t_words" : ""}`);
                await Bun.sleep(1500);
                if (a[6] === "open") await tab.ev(`document.querySelectorAll('.chg [aria-expanded="false"]').forEach((b) => b.click()); new Promise((ok) => setTimeout(ok, 500))`);
                const name = `${place}-${which}-${state}-${w}-${lang}-${look}${a[6] === "open" ? "-open" : ""}.png`;
                await tab.shot(join(OUT, name));
                console.log(name, await tab.ev(`JSON.stringify((() => { const b = [...document.querySelectorAll('#d-d_auto .btn.primary')].at(-1)?.getBoundingClientRect(); const s = document.scrollingElement; return { go: b ? [Math.round(b.top), Math.round(b.bottom), Math.round(b.height)] : null, h: innerHeight, over: s.scrollWidth - s.clientWidth }; })())`));
                await tab.close();
              }
        } finally {
          p.kill();
          rmSync(dir, { recursive: true, force: true });
        }
      }
} finally {
  c.kill();
}
