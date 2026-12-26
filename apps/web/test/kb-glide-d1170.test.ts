// D1170: the composer rides the keyboard: the page is laid out once, the difference is a transform on
// the keyboard's own curve, and an app or a page from before it works as it did.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { frames } from "../src/kb-glide.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the frames follow the keyboard's curve from one place to the other", () => {
  expect(frames(0, -300, [0, 0.5, 1]).map((f) => f.transform)).toEqual(["translate3d(0,0.00px,0)", "translate3d(0,-150.00px,0)", "translate3d(0,-300.00px,0)"]);
  expect(frames(-300, 0, []).map((f) => f.transform)).toEqual(["translate3d(0,-300.00px,0)", "translate3d(0,0.00px,0)"]);
});

test("both apps ask the page first and take a page without the glide", () => {
  const ios = read("ios/Ducter/WebShell.swift");
  const android = read("android/app/src/main/java/co/nowledge/ducter/android/MainActivity.kt") + read("android/app/src/main/java/co/nowledge/ducter/android/NativeFeel.kt");
  for (const src of [ios, android]) {
    expect(src).toContain("window.ducterKeyboard?window.ducterKeyboard(");
    expect(src).toContain("window.ducterKeyboardSet&&window.ducterKeyboardSet()");
  }
});
