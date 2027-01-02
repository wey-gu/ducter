// A state's glyph, by itself: it imports nothing of the app, so the shared controls can draw it too.
import type { RowSign } from "./row-says.ts";

export const RepeatGlyph = ({ task }: { task: boolean }) => (
  <svg class="pg" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
    {task ? (
      <path d="M10 16a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM10 7v3.2l2.2 1.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
    ) : (
      <path d="M5 9.5a5 5 0 0 1 8.6-3.4L15 7.5M15 4.5v3h-3M15 10.5a5 5 0 0 1-8.6 3.4L5 12.5M5 15.5v-3h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
    )}
  </svg>
);

const TICK = "M5.6 10.4l3 3L14.4 7.4";
const CROSS = "M6.8 6.8l6.4 6.4M13.2 6.8l-6.4 6.4";
const BANG = "M10 5.6v5.4M10 14.1v.3";
const FILLED: Partial<Record<RowSign, string>> = { needs: BANG, failed: CROSS, new: TICK, done: TICK };

/**
 * One state's glyph. At work, a pebble that beats once when a step lands (`beat` is the newest step)
 * and rests between, dimmed once no step has come for a while (D498, research/216); waiting, a
 * clock; a part of a group held in line, a dashed ring; its round done and still going, a ring with its centre lit; asked, `!`; didn't work out, a
 * cross; done, a tick, filled in color until it is seen.
 */
export function RowMark({ k, beat, still }: { k: RowSign | "held" | "changed"; beat?: number; still?: boolean }) {
  const d = k === "held" || k === "changed" ? undefined : FILLED[k];
  return (
    <span class={`rmark k-${k}${still ? " still" : ""}`} aria-hidden="true">
      {k === "working" ? (
        <span key={beat ?? 0} class="peb" />
      ) : k === "waiting" ? (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="7.2" class="rim" />
          <path d="M10 6v4l2.8 2" class="rim" />
        </svg>
      ) : k === "going" ? (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="7.8" class="rim" />
          <circle cx="10" cy="10" r="3.4" class="disc" />
        </svg>
      ) : k === "held" ? (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="7.2" class="rim" stroke-dasharray="2.6 3" />
        </svg>
      ) : k === "changed" ? (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="8.4" class="disc" />
          <path d="M6.6 8.2h6.8l-2-2M13.4 11.8H6.6l2 2" class="in" />
        </svg>
      ) : k === "rounds" ? (
        <RepeatGlyph task={false} />
      ) : (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r={d ? 8.4 : 7.6} class={d ? "disc" : "rim"} />
          <path d={d ?? "M7.4 7.4l5.2 5.2M12.6 7.4l-5.2 5.2"} class={d ? "in" : "rim"} />
        </svg>
      )}
    </span>
  );
}
