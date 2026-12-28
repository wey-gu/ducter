// D644: the Settings polish's shared-control geometry, rendered under the real app.css in
// headless Chrome at the widths the pass covers. The probes are the rows that were wrong: a switch
// row's words beside its 44 switch at 320 (the tile went off the left), a group head's state word
// beside its words, the English "Follow the system" / "Ask you first" choices that used to fold into
// a tall stack, the details' facts apart, and a settings list row. No control is under 44 × 44 on a
// touch width (44), none under 36 on a desktop width (the 36 controls the set allows there), and
// nothing runs past the sheet at 320, 390, 768 or 1180.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, withChrome } from "./chrome-probe.ts";

const css = readFileSync(join(import.meta.dir, "../static/app.css"), "utf8");
const controls = readFileSync(join(import.meta.dir, "../src/controls.tsx"), "utf8");
const views = readFileSync(join(import.meta.dir, "../src/views.tsx"), "utf8");
const sheetFrame = readFileSync(join(import.meta.dir, "../src/sheet-frame.tsx"), "utf8");

const probe = (w: number, touch: boolean) => `<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css}
html,body{margin:0;height:auto;background:var(--bg)}
#probe{margin:0 auto;width:${w < 700 ? w : 608}px;max-width:100%;height:auto;max-height:none;overflow:visible;position:static;translate:none}
</style></head><body>
<div id="probe" class="sheet" data-w="${w}" data-touch="${touch}">
  <div class="set-page pushed">
    <h2 class="set-title">设置</h2>
    <div class="pane-says"><p class="ps-say">每个任务我挑最合适、额度最够的那个。</p></div>
    <section class="set">
      <h3>做事的</h3>
      <div class="set-card chat-app g-group todo-src">
        <div class="chat-head">
          <span class="g-tile"><span class="brand-mark">t</span></span>
          <span class="grow"><b>Tuwa</b><small>能打电话了</small></span>
          <span class="g-state">今天还没打</span>
        </div>
        <div class="chat-row tiled">
          <span class="g-tile"><span class="brand-mark">C</span></span>
          <span class="grow"><b>Codex</b><small>额度还剩 64%，周一 22:52 恢复<br>我想事情也用它</small></span>
          <label class="switch bare"><input type="checkbox" role="switch" aria-label="用它做事，Codex"></label>
        </div>
        <div class="chat-row flat">
          <span class="grow"><b>浅色和深色</b><small>只改这个窗口。</small></span>
          <div class="seg sized" role="radiogroup" aria-label="浅色和深色">
            <button role="radio" aria-checked="false">System</button>
            <button role="radio" aria-checked="true" class="on">Light</button>
            <button role="radio" aria-checked="false">Dark</button>
          </div>
        </div>
        <button class="set-row">
          <span class="g-tile"><span class="brand-mark">P</span></span>
          <span class="grow"><b>伙伴</b><small>在 Hetzner Server 上运行，用 Codex 想事情</small></span>
          <span class="chev"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5l3.5 3.5-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span>
        </button>
        <button class="set-row">
          <span class="g-tile"><span class="brand-mark">M</span></span>
          <span class="grow"><b>记忆</b><small>我记得的关于你的事，和帮我记的 Nowledge Mem</small></span>
          <span class="chev"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5l3.5 3.5-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span>
        </button>
        <div class="chat-foot">
          <small class="grow">每个任务我挑最合适、额度最够的那个。</small>
          <span class="g-acts"><button class="btn text sm"><span class="lbl">Remove</span></button><button class="btn secondary sm"><span class="lbl">Try again</span></button></span>
        </div>
      </div>
    </section>
    <section class="set">
      <h3>你的资料</h3>
      <div class="set-card">
        <button class="set-row">
          <span class="af-mark">W</span>
          <span class="grow"><b>Wey Gu</b>
            <span class="facts af-facts"><span>ada.l@example.com</span><span>+86&nbsp;138&nbsp;0000&nbsp;0000</span></span>
            <small>也替你存着住址，只用来填。</small>
          </span>
          <span class="g-state">已存</span>
        </button>
      </div>
    </section>
  </div>
</div>
<script>
window.__audit = (min) => {
  const bad = [];
  const probe = document.getElementById('probe');
  const pr = probe.getBoundingClientRect();
  const name = (e) => (e.tagName.toLowerCase() + '.' + String(e.className || '').split(/\\s+/).filter(Boolean).join('.')).slice(0, 80);
  for (const e of probe.querySelectorAll('*')) {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.left < pr.left - 1 || r.right > pr.right + 1) bad.push('past the sheet: ' + name(e) + ' ' + Math.round(r.left) + '..' + Math.round(r.right) + ' of ' + Math.round(pr.left) + '..' + Math.round(pr.right));
  }
  const targets = probe.querySelectorAll('button, .seg button');
  for (const e of targets) {
    let r = e.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    // The D311 invisible box: a ::before centred on the control at least 44 square.
    const bef = getComputedStyle(e, '::before');
    if (bef.content && bef.content !== 'none' && bef.position === 'absolute') {
      const bw = parseFloat(bef.width), bh = parseFloat(bef.height);
      if (Number.isFinite(bw) && Number.isFinite(bh) && bw >= 44 && bh >= 44) {
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        r = { left: cx - bw / 2, right: cx + bw / 2, top: cy - bh / 2, bottom: cy + bh / 2, width: bw, height: bh };
      }
    }
    if (r.width < min - 0.5 || r.height < min - 0.5) bad.push('small: ' + name(e) + ' ' + Math.round(r.width) + '×' + Math.round(r.height) + ' (' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30) + ')');
  }
  const sized = probe.querySelector('.seg.sized');
  if (sized && sized.scrollWidth > sized.clientWidth + 1) bad.push('the choice spills: ' + sized.scrollWidth + ' > ' + sized.clientWidth);
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('the page scrolls sideways: ' + document.documentElement.scrollWidth + ' > ' + innerWidth);
  return bad;
};
</script></body></html>`;

/** The real frame classes for a full-height Settings, without starting a core: the phone's top
 *  detent and the wide form sheet are CSS, and the source test below holds Settings to the class. */
const sheetProbe = (w: number, safe: number) => `<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css}
html, body { margin: 0; height: 100%; }
:root { --safe-top: ${safe}px; --safe-bottom: 0px; }
</style></head><body>
<div class="scrim"></div>
<div class="sheet-frame settings-sheet" id="sf" role="dialog" aria-modal="true" aria-label="设置">
  <div class="grab"></div>
  <div class="sheet" id="sb">
    <button class="set-back list-back"><span class="back-chev">‹</span>对话</button>
    <h2>设置</h2>
    <div class="set-page" data-page="overview">
      <div class="set-brief"><p class="sb-lead">都好好的，我在这儿。</p></div>
      <div class="set-card set-list"><button class="set-row"><span class="grow"><b>伙伴</b><small>在 Hetzner Server 上运行</small></span></button></div>
    </div>
  </div>
</div>
<script>
window.__sheet = () => {
  const f = document.getElementById('sf'), b = document.getElementById('sb');
  const r = f.getBoundingClientRect();
  const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0;
  const back = document.querySelector('.list-back');
  const scrim = document.querySelector('.scrim');
  // pad: where the content starts below the frame's top (the frame's safe area and the body's own padding).
  const bodyTop = b.getBoundingClientRect().top;
  return { top: r.top, height: r.height, width: r.width, vh: innerHeight, safe, bodyTop, pad: Math.round(bodyTop - r.top + (parseFloat(getComputedStyle(b).paddingTop) || 0)), back: back ? getComputedStyle(back).display : '', scrim: scrim ? getComputedStyle(scrim).display : '' };
};
</script></body></html>`;

describe("Settings' shared controls hold at every width", () => {
  test("no control under 44 on touch, none under 36 on a desktop, nothing past the sheet; Settings the whole screen below 1000 (D1016) and the whole-window page from 1000", async () => {
    if (!CHROME) return; // a machine without Chrome already skips the other rendered geometry tests
    await withChrome(async (tab) => {
      for (const w of [320, 390, 768, 1180]) {
        const touch = w <= 768;
        await tab.send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: touch, screenWidth: w, screenHeight: 900 });
        if (touch) await tab.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
        else await tab.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await tab.show(probe(w, touch), "__audit");
        const bad = await tab.probe<string[]>(`window.__audit(${touch ? 44 : 36})`);
        expect(bad, `${w}px: ${bad?.join("; ")}`).toEqual([]);
      }
      // The full-height Settings on a phone / a split under 700; from 1000 (Batch A) the whole-window
      // page with the rail, not the 640 form sheet.
      for (const [w, h, safe] of [[390, 844, 47], [320, 640, 0], [999, 820, 47], [1000, 820, 47], [1180, 820, 47]] as const) {
        await tab.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700, screenWidth: w, screenHeight: h });
        if (w < 700) await tab.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
        else await tab.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await tab.show(sheetProbe(w, safe), "__sheet");
        const v = await tab.probe<{ top: number; height: number; width: number; vh: number; safe: number; pad: number; bodyTop: number; back: string; scrim: string }>("window.__sheet()");
        // D1016: below 1000 Settings is the whole screen with ‹ 对话 (it was a 640 form sheet from 700
        // to 999 with no way back an iPad could tap).
        if (w < 1000) {
          expect(v.top, `${w}: Settings top ${v.top} ≤ safe ${v.safe} + 16`).toBeLessThanOrEqual(v.safe + 16);
          expect(v.height, `${w}: full height`).toBeGreaterThanOrEqual(h - 1);
          expect(v.width, `${w}: full width`).toBeCloseTo(w, 0);
          expect(v.back, `${w}: the list's way back`).not.toBe("none");
          expect(v.pad, `${w}: content below the safe area`).toBeGreaterThanOrEqual(v.safe + 12);
          // D865: the scroller itself starts under the status bar, so nothing scrolls beneath the clock.
          expect(v.bodyTop - v.top, `${w}: the scroller starts below the safe area`).toBeGreaterThanOrEqual(v.safe - 0.5);
        } else {
          // D754 (Batch A): from 1000 Settings is a page, not a sheet over a dimmed app.
          expect(v.top, `${w}: the page starts at the window's top`).toBeLessThanOrEqual(1);
          expect(v.height, `${w}: the whole window high`).toBeGreaterThanOrEqual(h - 1);
          expect(v.width, `${w}: the whole window wide`).toBeCloseTo(w, 0);
          expect(v.back, `${w}: no list back (the rail is the way)`).toBe("none");
          expect(v.scrim, `${w}: no dimmed app behind`).toBe("none");
        }
      }
    });
  }, 90000);
});

test("a bare switch keeps a 44-point box under a finger", () => {
  // The drawn pill is 44 × 26; the label's box takes the finger (D311, the shared Switch).
  const at = css.indexOf("@media (pointer: coarse)");
  const rule = css.slice(at, css.indexOf("}", css.indexOf(".switch.bare::before", at)) + 1);
  expect(rule).toContain("width: max(44px, 100%)");
  expect(rule).toContain("height: max(44px, 100%)");
});

test("the choice's fit tries the words' own width before it folds", () => {
  expect(controls).toContain('el.classList.add("sized")');
  expect(controls.indexOf('el.classList.add("sized")')).toBeLessThan(controls.indexOf('el.classList.add("stack")'));
  expect(css).toMatch(/\.seg\.sized button \{[^}]*flex: 1 1 auto;/);
  // A choice whose row is already past the card is no fit, however wide the choice grew.
  expect(controls).toContain("row.scrollWidth > row.clientWidth");
  // The card's inner width caps a phone's full-width choice; a 320 screen had one 40 points out.
  expect(css).toMatch(/max-width: calc\(100% \+ var\(--chat-col\) \+ var\(--set-in, var\(--s4\)\)\)/);
  // A bare switch in a pushed page keeps its bare box (the switch row's 76-wide padding pushed tiles off).
  expect(css).toContain(".set-page.pushed .switch.bare");
  // D644 amendment: Settings is the one sheet that opens at its top detent on a phone.
  expect(views).toContain('frameClass="settings-sheet"');
  expect(sheetFrame).toContain("sheet-frame${p.frameClass");
  expect(css).toMatch(/@media \(max-width: 699px\) \{[\s\S]*?\.sheet-frame\.settings-sheet \{[\s\S]*?top: 0;[\s\S]*?height: 100dvh;/);
  expect(css).toContain(".sheet-frame.settings-sheet .list-back");
  expect(views).toContain('resetKey={page || "overview"}');
});
