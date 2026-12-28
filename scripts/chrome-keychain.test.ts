import { expect, test } from "bun:test";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

// Chrome on a Mac asks the login keychain for its own key as it starts, and a fresh profile started by a
// test or by Ducter puts that question on the person's screen, once per start. `--use-mock-keychain`
// keeps it away from the real keychain; Linux and Windows ignore it. It must never meet the person's own
// profile (its cookies would no longer open), so it goes only with a profile folder of our own.
test("every headless Chrome we start leaves the person's keychain and profile alone", async () => {
  const files = (await Bun.$`git -C ${ROOT} grep -lE -- ${"--headless=new|--print-to-pdf"} -- ${"*.ts"} ${"*.tsx"} ${"*.mjs"} ${"*.js"} ${"*.go"} ${"*.sh"} ${"*.py"} ${":!apps/web/static"}`.text()).trim().split("\n");
  expect(files.length).toBeGreaterThan(40);
  const bad: string[] = [];
  for (const f of files) {
    if (f === "scripts/chrome-keychain.test.ts" || f === "packages/core/test/server-browser.test.ts") continue;
    const s = await Bun.file(join(ROOT, f)).text();
    for (const m of s.matchAll(/--headless(=new| --(?!norestore|port|no-desktop|convert))/g)) {
      // Beside the flag itself; chrome.ts builds its list by platform, further down.
      const near = f === "packages/core/src/browser/chrome.ts" ? 1600 : 60;
      const own = /user-data-dir|profileDir/.test(s.slice(Math.max(0, m.index - 200), m.index + 900));
      if (!s.slice(m.index, m.index + near).includes("--use-mock-keychain") || !own) bad.push(`${f}:${s.slice(0, m.index).split("\n").length}`);
    }
  }
  expect(bad).toEqual([]);
});
