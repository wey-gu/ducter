// D842: the picture viewer's toolbar stays inside every width from 320 to 1400, and it never
// covers the picture's centre. The real app.css and the real shared-control classes are measured
// in headless Chrome (the cal-card-geometry pattern); without Chrome the CSS checks still run.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const css = readFileSync(new URL("../static/app.css", import.meta.url), "utf8");
const WIDTHS = [320, 390, 700, 1000, 1180, 1400] as const;

function chrome(): string | undefined {
  const home = process.env.HOME ?? "";
  const paths = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    `${home}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
  ].filter((p): p is string => !!p);
  for (const p of paths) if (existsSync(p)) return p;
  return undefined;
}

const page = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><style>${css}
 html,body{margin:0;background:var(--bg);} #v{position:relative;inset:auto;left:auto;top:auto;right:auto;bottom:auto;width:320px;height:800px;}
</style></head><body>
<div class="viewer" id="v">
  <div class="scrim"></div>
  <div class="stage"><div class="v-slide"><img alt=""></div></div>
  <div class="v-tools" role="toolbar">
    <button type="button" class="icon-btn"><svg width="18" height="18"></svg></button>
    <button type="button" class="btn text sm v-level"><span class="lbl">适合窗口</span></button>
    <button type="button" class="icon-btn"><svg width="18" height="18"></svg></button>
    <span class="v-sep"></span>
    <button type="button" class="icon-btn"><svg width="18" height="18"></svg></button>
  </div>
  <div class="v-nav"><img alt=""><span class="v-nav-eye" style="left:20%;top:30%;width:40%;height:30%"></span></div>
  <div class="v-bar"><span class="from">来自「排箱根相册」</span><span class="grow"></span><button class="btn text">拷贝</button></div>
</div>
<pre id="result"></pre><script>
{
  const v = document.getElementById('v');
  const out = [];
  for (const w of [${WIDTHS.join(",")}]) {
    v.style.width = w + 'px';
    void v.offsetWidth;
    const t = v.querySelector('.v-tools').getBoundingClientRect();
    const n = v.querySelector('.v-nav').getBoundingClientRect();
    const s = v.querySelector('.stage').getBoundingClientRect();
    const cx = (s.left + s.right) / 2, cy = (s.top + s.bottom) / 2;
    out.push({
      w,
      tools: { l: t.left, r: t.right, t: t.top, b: t.bottom },
      nav: { l: n.left, r: n.right, t: n.top, b: n.bottom },
      centre: { x: cx, y: cy },
      covers: cx > t.left && cx < t.right && cy > t.top && cy < t.bottom,
      overflow: v.scrollWidth > v.clientWidth + 1,
    });
  }
  document.getElementById('result').textContent = JSON.stringify(out);
}
</script></body></html>`;

const browser = chrome();
const run = () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-viewer-geometry-"));
  const file = join(dir, "viewer.html");
  const profile = join(dir, "profile");
  try {
    writeFileSync(file, page);
    const r = spawnSync(browser!, [
      "--headless=new", "--use-mock-keychain", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
      "--user-data-dir=" + profile, "--window-size=1400,1000",
      "--virtual-time-budget=2000", "--dump-dom", "file://" + file,
    ], { encoding: "utf8", timeout: 30000, maxBuffer: 32 * 1024 * 1024 });
    const m = /<pre id="result">([\s\S]*?)<\/pre>/.exec(r.stdout ?? "");
    if (!m) throw new Error(`Chrome drew no result: ${(r.stderr ?? "").slice(-800)}`);
    return JSON.parse(m[1]!.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")) as {
      w: number;
      tools: { l: number; r: number; t: number; b: number };
      nav: { l: number; r: number; t: number; b: number };
      centre: { x: number; y: number };
      covers: boolean;
      overflow: boolean;
    }[];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe("the viewer's tools stay inside and off the centre (D842)", () => {
  test("the toolbar is a small pill over the foot, never over the picture's centre", () => {
    const rule = css.match(/\.viewer \.v-tools \{[^}]*\}/)?.[0] ?? "";
    expect(rule).toMatch(/position:\s*absolute/);
    expect(rule).toMatch(/left:\s*50%/);
    expect(rule).toMatch(/bottom:/);
    expect(rule).toMatch(/border-radius:\s*999px/);
  });

  if (!browser) {
    test.skip("320 to 1400, rendered (no Chrome or Chromium here)", () => {});
  } else {
    test("320 to 1400: inside the window, inside the viewer, off the centre", () => {
      const got = run();
      expect(got.map((g) => g.w)).toEqual([...WIDTHS]);
      expect(got.filter((g) => g.covers)).toEqual([]);
      expect(got.filter((g) => g.overflow)).toEqual([]);
      for (const g of got) {
        expect({ w: g.w, l: g.tools.l }).toMatchObject({ w: g.w, l: expect.any(Number) });
        expect(g.tools.l).toBeGreaterThanOrEqual(-0.5);
        expect(g.tools.r).toBeLessThanOrEqual(g.w + 0.5);
        expect(g.tools.t).toBeGreaterThan(0);
        expect(g.tools.b).toBeLessThan(800);
        if (g.w >= 700) {
          expect(g.nav.l).toBeGreaterThanOrEqual(-0.5);
          expect(g.nav.r).toBeLessThanOrEqual(g.w + 0.5);
          // The navigator is in a corner, clear of the picture's centre too.
          expect(g.centre.x > g.nav.l && g.centre.x < g.nav.r && g.centre.y > g.nav.t && g.centre.y < g.nav.b).toBe(false);
        }
      }
    });
  }
});
