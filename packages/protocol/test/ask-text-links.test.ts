// D1168: a Markdown link in a question is a link by its own words; one that reads as an address shows
// where it really goes. The Mac's rules are the same (views/talkturns_test.go TestAskTokensLinks).
import { expect, test } from "bun:test";
import { askTokens } from "../src/ask-text.ts";

test("Markdown links, bare links and codes", () => {
  expect(askTokens("[PR #58](https://a.co/b/58) ok, [a.co/x](https://evil.co/y) https://z.co/1. `ABCD-1234`")).toEqual([
    { kind: "link", text: "https://a.co/b/58", label: "PR #58" },
    { kind: "text", text: " ok, " },
    { kind: "link", text: "https://evil.co/y" },
    { kind: "text", text: " " },
    { kind: "link", text: "https://z.co/1" },
    { kind: "text", text: ". " },
    { kind: "code", text: "ABCD-1234" },
  ]);
});

test("a link with brackets in its address, and a picture's Markdown left as words", () => {
  expect(askTokens("[a](https://w.org/x_(y))")).toEqual([{ kind: "link", text: "https://w.org/x_(y)", label: "a" }]);
  expect(askTokens("plain [not a link] (x)")).toEqual([{ kind: "text", text: "plain [not a link] (x)" }]);
});
