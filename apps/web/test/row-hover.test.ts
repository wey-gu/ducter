// D529: the one row hover. Hovering a row or a card never reflows it: its size, line breaks and
// positions stay, and what it reveals keeps its room or comes in over the time in a fixed slot. On
// the web that is the stylesheet's to keep: a :hover or :focus-within rule on a row changes paint
// only (fill, shadow, ink, opacity), never display, size, spacing or a transform that moves it.
// The browser walk at 390 and 1400 (every row hovered, every box measured) is in .shots/hover.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(import.meta.dir, "../static/app.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const ROWS = /\.(ocard|trow|pcard|tcard|tcompact|bcard)\b/;
const PAINT = new Set([
  "background", "background-color", "box-shadow", "color", "opacity", "visibility", "text-decoration", "text-decoration-color",
  "text-decoration-thickness", "text-underline-offset", "outline", "outline-color", "outline-offset", "border-color", "filter",
  "--slab", "cursor", "transition", "transition-delay", "fill", "stroke", "z-index", "pointer-events",
]);

/** Every rule (selector list, declarations), media blocks flattened. */
function rules(): { sel: string; body: string }[] {
  const out: { sel: string; body: string }[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push({ sel: m[1]!.replace(/\s+/g, " ").trim(), body: m[2]! });
  return out;
}

describe("a row's hover never reflows (D529)", () => {
  const hovered = rules().filter((r) => /:hover|:focus-within|\.pcard\.on\b/.test(r.sel) && ROWS.test(r.sel));
  test("there are row hover rules to check", () => expect(hovered.length).toBeGreaterThan(10));
  for (const r of hovered) {
    test(r.sel.slice(0, 90), () => {
      for (const d of r.body.matchAll(/([-a-z]+)\s*:\s*([^;]+)/g)) {
        const [prop, value] = [d[1]!, d[2]!.trim()];
        if (prop === "transform") expect(`${prop}: ${value}`).toBe("transform: none");
        else expect(PAINT.has(prop) ? prop : `${prop} (changes layout on hover)`).toBe(prop);
      }
    });
  }
});

describe("what a row reveals is there for Tab too (D529)", () => {
  test("revealed controls fade by opacity, never display or visibility", () => {
    const reveal = rules().filter((r) => /(\.tacts|\.fin-acts)\b/.test(r.sel) && /:hover|:focus-within/.test(r.sel) && ROWS.test(r.sel));
    expect(reveal.length).toBeGreaterThan(0);
    for (const r of reveal) expect(r.body).not.toMatch(/\b(display|visibility)\s*:/);
  });
  test("the fill warms within its ground: tokens, never ink over the row", () => {
    expect(css).toMatch(/--row-hover:\s*color-mix\(in srgb, var\(--surface\) 45%, var\(--surface-sunken\)\)/);
    expect(css).toMatch(/--row-hover-needs:/);
    for (const r of rules().filter((x) => /\.(ocard|trow)\b[^,]*:hover/.test(x.sel)))
      expect(r.body).not.toMatch(/background:\s*color-mix\(in srgb, var\(--ink\)/);
  });
  test("the motion is the hover token, none under reduced motion", () => {
    expect(css).toMatch(/--t-hover:\s*140ms/);
    expect(css).toMatch(/transition: opacity var\(--t-hover\)/);
  });
});

// D1166: whatever a pointer lights up has round corners. A row that runs edge to edge in its card has
// none of its own, so it sets --slab (the one rounded slab under it) and never its background.
describe("a hover is never a square (D1166)", () => {
  const all = rules();
  // Round by a class the rule doesn't name.
  const NAMED = [".pr-chip:hover" /* .info-btn */, "button.dev-name:hover .pen" /* the pen, not a row */, ".dmenu .danger:hover", ".dmenu .danger-text:hover" /* a menu item */];
  const parts = (sel: string) => sel.split(/,(?![^()]*\))/).map((s) => s.trim());
  const last = (sel: string) => sel.split(/[ >+~]+(?![^()]*\))/).at(-1)!;
  const bare = (sel: string) => sel.replace(/:not\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "").replace(/:(hover|focus-visible|active|focus-within)/g, "");
  const round = all.filter((r) => /border-radius\s*:\s*(?!0\s*[;}]|0$)/.test(r.body)).flatMap((r) => parts(r.sel).map(bare));
  const roundClass = new Set(round.flatMap((s) => last(s).match(/\.[\w-]+/g) ?? []));
  const slab = all.find((r) => /::after/.test(r.sel) && /background:\s*var\(--slab\)/.test(r.body))!;
  const hosts = new Set(slab.sel.match(/\.[\w-]+/g));

  test("the slab is there, round, and in from the row's sides", () => {
    expect(slab.body).toMatch(/border-radius:\s*var\(--r-md\)/);
    expect(slab.body).toMatch(/inset:\s*4px 8px/);
  });
  test("every hover fill stands on an element with a radius, or is the slab", () => {
    const square: string[] = [];
    let seen = 0;
    for (const r of all) {
      if (!/:hover/.test(r.sel) || !/(^|[;\s])background(-color)?\s*:\s*(?!none|transparent|inherit)/.test(r.body)) continue;
      for (const s of parts(r.sel).filter((x) => /:hover/.test(x) && !NAMED.includes(x))) {
        seen++;
        const classes = last(bare(s)).match(/\.[\w-]+/g) ?? [];
        const host = classes.some((c) => c === ".task-row" || c === ".lrow" || c === ".ocard" || (hosts.has(c) && !roundClass.has(c)));
        if (host || (!classes.some((c) => roundClass.has(c)) && !round.includes(bare(s)))) square.push(s);
      }
    }
    expect(seen).toBeGreaterThan(80);
    expect(square).toEqual([]);
  });
});
