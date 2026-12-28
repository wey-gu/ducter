import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { noKeychain } from "./test/no-keychain.ts";

const root = join(import.meta.dir, "..");

test("under a made-up home on a Mac, no program that uses the keychain is in reach", () => {
  const env: Record<string, string | undefined> = { HOME: "/tmp/made-up", PATH: "/opt/homebrew/bin:/Users/ada/.local/bin:/usr/bin" };
  expect(noKeychain(env, { platform: "darwin", home: "/Users/ada", bun: "/x/bun/bun" })).toBe(true);
  expect(env).toEqual({ HOME: "/tmp/made-up", PATH: "/x/bun:/usr/bin:/bin:/usr/sbin:/sbin", DUCTER_SAVED_KEY: "file" });
});

test("the real home, and any other system, keep what they have", () => {
  for (const o of [{ platform: "darwin", home: "/Users/ada" }, { platform: "linux", home: "/home/x" }]) {
    const env = { HOME: "/Users/ada", PATH: "/opt/homebrew/bin" };
    expect(noKeychain(env, o)).toBe(false);
    expect(env).toEqual({ HOME: "/Users/ada", PATH: "/opt/homebrew/bin" });
  }
});

test("every test and every demo load it", () => {
  expect(readFileSync(join(root, "bunfig.toml"), "utf8")).toContain("./scripts/test/no-keychain.ts");
  expect(readFileSync(join(root, "apps/web/demo-core.ts"), "utf8")).toContain('import "../../scripts/test/no-keychain.ts";');
});
