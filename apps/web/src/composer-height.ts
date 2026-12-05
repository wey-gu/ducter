/** Keep an IME's tentative wrap from bouncing the surrounding layout; committed text fits normally. */
export function autoTextHeight(want: number, cap: number, held: number, composing: boolean): number {
  const fit = Math.min(want, cap);
  return composing ? Math.max(held, fit) : fit;
}
