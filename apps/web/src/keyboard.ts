// D404: a sheet stays above the on-screen keyboard. Android Chrome resizes the page for it
// (interactive-widget=resizes-content); iOS Safari lays the keyboard over the page instead, so a
// bottom sheet's field (a Telegram key, a card's number, the partner's new name) would sit under it.
// The keyboard's height goes to `--kb`; the phone's sheet stands on it, and the focused field is
// brought into view inside the sheet (the hand-over sheet too). Native apps resize their own web
// view instead, so only a browser installs these handlers.

import { inApp } from "./native.ts";

/**
 * How much of the page the keyboard covers: zero where the page was resized for it. `pageHeight` is
 * the layout's own height, never innerHeight: iOS 27's Safari shrinks that with the keyboard. A pan
 * WebKit made to show the caret isn't subtracted (D1132): it is put back, and subtracting it read a
 * whole keyboard as none, so the page stayed pushed up with its header off the top.
 */
export function keyboardInset(pageHeight: number, viewportHeight: number): number {
  const kb = Math.round(pageHeight - viewportHeight);
  return kb > 80 ? kb : 0; // a toolbar showing or hiding is not a keyboard
}

/** Whether something from `el` up can take a drag itself: a list with more to show, either way. */
export function takesDrag(el: Element | null): boolean {
  for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    const tall = n.scrollHeight > n.clientHeight + 1, wide = n.scrollWidth > n.clientWidth + 1;
    if (!tall && !wide) continue;
    const s = getComputedStyle(n);
    if ((tall && /auto|scroll/.test(s.overflowY)) || (wide && /auto|scroll/.test(s.overflowX))) return true;
  }
  return false;
}

export function keepAboveKeyboard(): void {
  if (inApp()) return;
  const vv = typeof visualViewport !== "undefined" ? visualViewport : null;
  if (!vv) return;
  let last = -1;
  let settle: ReturnType<typeof setTimeout> | undefined;
  const reveal = () => {
    if (last <= 0) return;
    // WebKit may pan the document to the caret. Put it back once, never from visualViewport.scroll:
    // that event also fires for this scroll and for WebKit's own correction.
    if (scrollY) scrollTo(0, 0);
    const a = document.activeElement as HTMLElement | null;
    if (a && a.closest(".sheet, .ho-sheet") && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.scrollIntoView({ block: "nearest" });
  };
  // D1132: with the keyboard up, Safari lets a drag that nothing takes (one begun on the message box)
  // push the whole page off the top. app.css stops it (.kb: only lists take a drag); a field takes
  // one only when it has more to show. Said in CSS and never by a touchmove listener, which holds up
  // every scroll on the page while the page is busy (D1169).
  const field = () => {
    const a = document.activeElement as HTMLElement | null;
    if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) a.style.touchAction = last <= 0 || takesDrag(a) ? "" : "none";
  };
  const fit = () => {
    const page = document.documentElement.clientHeight;
    const kb = keyboardInset(page, vv.height);
    if (kb === last) return;
    const was = last;
    last = kb;
    const root = document.documentElement;
    root.style.setProperty("--kb", `${kb}px`);
    field();
    // D547, D1132: the page is as tall as what is left above the keyboard, and stands at its top.
    root.classList.toggle("kb", kb > 0);
    if (kb > 0) root.style.setProperty("--vvh", `${Math.round(page - kb)}px`);
    else root.style.removeProperty("--vvh");
    if (kb > 0 || was > 0) {
      // The keyboard is already moving: a second bottom animation only trails behind its frames.
      root.classList.add("kb-moving");
      if (settle !== undefined) clearTimeout(settle);
      settle = setTimeout(() => {
        settle = undefined;
        root.classList.remove("kb-moving");
        reveal();
      }, 140);
    }
  };
  // Focus reveal is immediate; an opening keyboard still gets its own settled reveal.
  const focus = () => (field(), requestAnimationFrame(reveal));
  vv.addEventListener("resize", fit);
  vv.addEventListener("scroll", fit);
  document.addEventListener("focusin", focus);
  document.addEventListener("input", field);
}
