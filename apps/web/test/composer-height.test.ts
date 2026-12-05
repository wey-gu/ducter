import { describe, expect, test } from "bun:test";
import { autoTextHeight } from "../src/composer-height.ts";

describe("IME composition keeps the composer from bouncing", () => {
  test("tentative shorter hypotheses retain the tallest line count", () => {
    const grown = autoTextHeight(67, 140, 44, true);
    expect(grown).toBe(67);
    expect(autoTextHeight(44, 140, grown, true)).toBe(67);
    expect(autoTextHeight(67, 140, grown, true)).toBe(67);
  });

  test("growth and the five-line cap still work during composition", () => {
    expect(autoTextHeight(90, 140, 67, true)).toBe(90);
    expect(autoTextHeight(180, 140, 90, true)).toBe(140);
  });

  test("committed text and deletion fit their actual height again", () => {
    expect(autoTextHeight(44, 140, 67, false)).toBe(44);
    expect(autoTextHeight(90, 140, 0, false)).toBe(90);
  });
});
