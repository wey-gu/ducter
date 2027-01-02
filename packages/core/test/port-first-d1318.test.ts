// D1318: the port is taken before anything is opened or written, and given back when the start fails after it.
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCore } from "../src/core.ts";

const dirs: string[] = [];
const scratch = () => (dirs.push(mkdtempSync(join(tmpdir(), "port-first-"))), dirs.at(-1)!);
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

test("a port somebody has stops the start before the Log is opened", () => {
  const other = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("mine") });
  const dataDir = scratch();
  try {
    expect(() => startCore({ dataDir, port: other.port!, hostname: "127.0.0.1", push: false })).toThrow();
    expect(existsSync(join(dataDir, "ducter.db"))).toBe(false);
  } finally {
    void other.stop(true);
  }
});

test("a start that fails later leaves nobody waiting at its door", async () => {
  const free = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
  const port = free.port!;
  await free.stop(true);
  const dataDir = scratch();
  writeFileSync(join(dataDir, "ducter.db"), "not a database, and long enough that SQLite reads it as one that is broken ".repeat(20));
  expect(() => startCore({ dataDir, port, hostname: "127.0.0.1", push: false })).toThrow();
  const again = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response("free") });
  expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe("free");
  await again.stop(true);
});
