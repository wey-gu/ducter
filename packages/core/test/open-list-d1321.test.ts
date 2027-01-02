// D1321: a session may be told of Ducter's tools as it opens only once that is all of them. A list sent with a
// start stays with that session for good, so one read too early leaves a resumed task without its memory_search.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { writeAbilitySettings } from "@ducter/protocol/src/abilities.ts";
import type { Bodies } from "@ducter/protocol";
import { createComputerUse } from "../src/computer/index.ts";
import { createMcpHub } from "../src/mcp.ts";
import { tempDir } from "./helpers.ts";

// A process of its own, over a second: what it catches is the order of main() itself, which no test of the hub sees
// (put the word before the partner is made and only this fails).
test("the home's start: no list until the partner's tools are registered too, then all of them", async () => {
  const t = tempDir();
  const p = Bun.spawn([process.execPath, join(import.meta.dir, "open-list-main.ts")], {
    env: { HOME: t.dir, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", DUCTER_DATA_DIR: join(t.dir, "home"), DUCTER_PORT: "0", DUCTER_SAVED_KEY: "file", DUCTER_MEMORY: "off" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const line = out.split("\n").find((l) => l.startsWith("@@"));
  if (!line) throw new Error(`${out}\n${err}`);
  const said = JSON.parse(line.slice(2));
  expect({ ...said, up: undefined }).toEqual({ runner: null, before: null, partway: null, up: undefined });
  expect(said.up).toContain("memory_search");
  expect(said.up).toContain("log_search");
  t.cleanup();
}, 30_000);

test("a tool nobody can tell about yet: no list; known either way: the list", () => {
  const hub = createMcpHub({ secret: "s" });
  let known: boolean | undefined;
  hub.register("task", "report_to_main", "r", { type: "object" }, async () => "");
  hub.registerWhen("task", "computer_look", "c", { type: "object" }, async () => "", () => known);
  const given = () => hub.listingFor({ taskId: "t1" })?.tools.map((t) => t.name);
  known = true;
  expect(given()).toBeUndefined(); // not every tool is registered
  hub.allRegistered();
  expect(given()).toEqual(["report_to_main", "computer_look"]);
  known = undefined;
  expect(given()).toBeUndefined();
  expect(hub.listed({ role: "task", taskId: "t1" })).toEqual(["report_to_main"]); // the home itself answers as ever
  known = false;
  expect(given()).toEqual(["report_to_main"]);
});

test("a task in the person's apps gets no list until its computer said whether they can be used; any other task does", async () => {
  const t = tempDir();
  writeAbilitySettings(t.dir, { computer: true });
  const hub = createMcpHub({ secret: "s" });
  const bodies: Record<string, Partial<Bodies["task_open"]>> = { app: { needs: { app: true } } as never, far: { needs: { app: true } } as never, plain: {} };
  let online = false;
  let there: object | undefined;
  let looked = () => {};
  const look = new Promise<void>((r) => (looked = r));
  const use = createComputerUse({
    mcp: hub,
    dataDir: t.dir,
    platform: "darwin",
    log: { read: ({ stream }: { stream: string }) => [{ body: bodies[stream.slice(5)] }], append: () => {}, subscribe: () => () => {} },
    tasks: { get: (id: string) => ({ taskId: id, attention: "working", place: { kind: "none", device: id === "far" ? "mac-2" : "local" } }), list: () => [] },
    workers: () => ({ link: (id: string) => ({ id, name: "mac-2", online: () => online }), ability: () => there }),
    cua: async () => ({ version: "1" }),
    perms: async () => (await look, { accessibility: true, screen: true }),
  } as never);
  hub.allRegistered();
  const apps = (id: string) => hub.listingFor({ taskId: id })?.tools.some((x) => x.name.startsWith("computer_"));
  expect([apps("app"), apps("far"), apps("plain")]).toEqual([undefined, undefined, false]);
  looked();
  await use.ability();
  expect(apps("app")).toBe(true);
  online = true;
  expect(apps("far")).toBeUndefined(); // connected, and it hasn't said yet
  there = { id: "computer", state: "off" };
  expect(apps("far")).toBe(false);
  there = { id: "computer", state: "on" };
  expect(apps("far")).toBe(true);
  t.cleanup();
});
