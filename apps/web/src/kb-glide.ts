// D1170: in the iPhone and Android apps the composer rides the keyboard, as in a native messaging app.
// The app resizes its web view for the keyboard, and a page can't be laid out once per frame: the
// composer used to jump to its place while the keyboard was still on its way. So the page is laid
// out once and the difference is a transform, on the keyboard's own curve, which WebKit and Android
// hand to the system's compositor: it runs at the screen's rate however busy the page is.
//   Up: the parts glide over the layout they have, then the page takes its shorter layout by itself,
//   and only then does the app resize the view.
//   Down: the page takes its full layout at once and glides back, while the app resizes the view
//   under the keyboard.
// WebKit can paint a resized view before the page hears of it, so while something moves the page keeps
// its own height (`hold`) and never the view's: layout, place in the list and transform change in one
// frame. A field anywhere else (a sheet) answers false, and the app resizes at once as before.

export interface KeyboardMove {
  /** The height the page will have, and its bottom inset then. */
  to: number;
  inset: number;
  /** How long the keyboard takes, when it set off (Date.now), and its curve: how far along, 0…1, evenly in time. */
  ms: number;
  at: number;
  curve: number[];
}

interface Part {
  el: HTMLElement;
  y: number;
}

const FIELD = "input, textarea, [contenteditable]";

/** Frames for a move from `a` to `b` pixels along the curve. */
export function frames(a: number, b: number, curve: readonly number[]): Keyframe[] {
  const c = curve.length > 1 ? curve : [0, 1];
  return c.map((k) => ({ transform: `translate3d(0,${(a + (b - a) * k).toFixed(2)}px,0)` }));
}

/** The screens with a composer: each holds its header, its list and what stands under the list. */
function stages(): HTMLElement[] {
  const out = new Set<HTMLElement>();
  for (const w of Array.from(document.querySelectorAll<HTMLElement>(".composer-wrap"))) if (w.parentElement && w.offsetHeight) out.add(w.parentElement);
  return [...out];
}

const listOf = (stage: HTMLElement) => Array.from(stage.children).findIndex((c) => c.matches(".scroll"));
/** Where a list's words are: its last row, wherever the layout puts the slack. */
const wordsAt = (sc: Element) => (sc.lastElementChild ?? sc).getBoundingClientRect().top;
const shiftOf = (el: Element) => {
  const m = /matrix(?:3d)?\((.+)\)/.exec(getComputedStyle(el).transform);
  const v = m ? m[1]!.split(",").map(Number) : [];
  return v.length === 16 ? v[13]! : (v[5] ?? 0);
};

let anims: Animation[] = [];
let over: HTMLElement[] = [];
/** The move whose view size hasn't come yet; `up`: nor its layout. */
let wait: { move: KeyboardMove; up: boolean; lists: HTMLElement[] } | undefined;
let give: ReturnType<typeof setTimeout> | undefined;

/** The bottom inset the page had of its own before it was held (Android writes it on the root; iOS leaves it to app.css). */
let own: string | undefined;

/** The page this tall with this inset under it, whatever the view's own height is; undefined: the view's. */
function hold(m: { to: number; inset: number } | undefined) {
  const root = document.documentElement, s = root.style;
  root.classList.toggle("kb", !!m);
  if (m) {
    own ??= s.getPropertyValue("--safe-bottom");
    s.setProperty("--vvh", `${m.to}px`);
    s.setProperty("--safe-bottom", `${m.inset}px`);
  } else {
    s.removeProperty("--vvh");
    if (own) s.setProperty("--safe-bottom", own);
    else if (own === "") s.removeProperty("--safe-bottom");
    own = undefined;
  }
}

/** Lays the page out so. A list keeps its last line where the composer meets it; the places they had. */
function layOut(m: { to: number; inset: number }, lists: HTMLElement[]): number[] {
  const was = lists.map((l) => [l.scrollTop, l.clientHeight] as const);
  hold(m);
  lists.forEach((l, i) => (l.scrollTop = was[i]![0] + was[i]![1] - l.clientHeight));
  return was.map((w) => w[0]);
}

function drop() {
  for (const a of anims) a.cancel();
  for (const el of over) el.classList.remove("kb-over");
  anims = [];
  over = [];
}

function glide(parts: Part[], stage: HTMLElement[], from: (p: Part) => number, to: (p: Part) => number, m: KeyboardMove, keep: boolean) {
  // What stands over a list (its header, the tabs) stays over it while it moves.
  for (const s of stage) for (const c of Array.from(s.children).slice(0, listOf(s)) as HTMLElement[]) c.classList.add("kb-over"), over.push(c);
  const start = performance.now() - Math.max(0, Math.min(m.ms, Date.now() - m.at));
  const made = parts.map((p) => {
    const a = p.el.animate(frames(from(p), to(p), m.curve), { duration: m.ms, fill: "both" });
    a.startTime = start;
    return a;
  });
  anims = made;
  if (!keep) void Promise.all(made.map((a) => a.finished)).then(() => anims === made && drop(), () => {});
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const topOf = (el: HTMLElement) => (el.matches(".scroll") ? wordsAt(el) : el.getBoundingClientRect().top);

/** The app says the keyboard moves. True: the page glides, and the app resizes the view once an `up` is there. */
export function keyboardMoves(m: KeyboardMove): boolean {
  const root = document.documentElement;
  const a = document.activeElement;
  const st = stages();
  const mine = st.some((s) => s.contains(a)) || !a?.matches(FIELD);
  if (!st.length || !mine || still() || typeof root.animate !== "function") return settle(), false;
  clearTimeout(give);
  const by = document.getElementById("app")!.offsetHeight - m.to;
  // Where everything is on the screen now, a glide under way included.
  const kids = st.flatMap((s) => Array.from(s.children).slice(Math.max(0, listOf(s))) as HTMLElement[]);
  const lists = kids.filter((el) => el.matches(".scroll"));
  const seen = new Map(kids.map((el) => [el, shiftOf(el)]));
  drop();
  const was = kids.map(topOf);
  const up = by > 1;
  const held = root.classList.contains("kb") ? { to: m.to + by, inset: parseFloat(root.style.getPropertyValue("--safe-bottom")) || 0 } : undefined;
  const tops = Math.abs(by) > 1 ? layOut(m, lists) : [];
  const parts = kids.map((el, i) => ({ el, y: topOf(el) - was[i]! })).filter((p) => p.y || seen.get(p.el));
  if (up) {
    // Read where each part will land, then back to the layout it glides over, all before a frame.
    hold(held);
    lists.forEach((l, i) => (l.scrollTop = tops[i]!));
    glide(parts, st, (p) => seen.get(p.el)!, (p) => p.y, m, true);
  } else glide(parts, st, (p) => seen.get(p.el)! - p.y, () => 0, m, false);
  wait = { move: m, up, lists };
  give = setTimeout(settle, m.ms + 1500);
  return true;
}

/** Nothing is waited for any more: the view's own layout, with no transform left on it. */
function settle() {
  clearTimeout(give);
  wait = undefined;
  drop();
  hold(undefined);
}

/** Up, and there: the page takes the layout it glided to. The app resizes the view when this has answered. */
export function keyboardSet(): void {
  if (!wait?.up) return;
  wait.up = false;
  drop();
  layOut(wait.move, wait.lists);
  resized(); // where the view follows the keyboard by itself, it is there already
}

/** The view has its new size, the one the page is laid out for already: from here it follows the view again. */
function resized() {
  if (!wait || wait.up || Math.abs(innerHeight - wait.move.to) > 1) return;
  clearTimeout(give);
  if (own) own = `${wait.move.inset}px`;
  document.documentElement.style.setProperty("--native-safe-bottom", `${wait.move.inset}px`);
  wait = undefined;
  hold(undefined);
}

export function rideKeyboard(): void {
  Object.assign(globalThis, { ducterKeyboard: keyboardMoves, ducterKeyboardSet: keyboardSet });
  addEventListener("resize", resized);
}
