// D1103: how the sessions' own process is begun, and where.
import { expect, test } from "bun:test";
import { holdCommands, holderOn } from "../src/hold.ts";

test("under systemd it is begun outside the service's control group, with a plain start as the way back", () => {
  const o = { bin: ["/d/ducter"], dir: "/d/holders/1", dataDir: "/d" };
  const run = ["/d/ducter", "hold", "/d/holders/1", "--data-dir", "/d"];
  const cmds = holdCommands({ ...o, os: "linux", underSystemd: true });
  expect(cmds.map((c) => c[0])).toEqual(["systemd-run", "systemd-run", "/d/ducter"]);
  expect(cmds[0]).toContain("--scope");
  for (const c of cmds) expect(c.slice(-run.length)).toEqual(run);
  expect(holdCommands({ ...o, os: "linux", underSystemd: false })).toEqual([run]);
  expect(holdCommands({ ...o, os: "darwin", underSystemd: true })).toEqual([run]);
});

test("Linux and a Mac have it, Windows not yet; off is off", () => {
  expect([holderOn({}, "linux"), holderOn({}, "darwin"), holderOn({}, "win32")]).toEqual([true, true, false]);
  expect([holderOn({ DUCTER_HOLDER: "on" }, "darwin"), holderOn({ DUCTER_HOLDER: "on" }, "win32"), holderOn({ DUCTER_HOLDER: "off" }, "linux"), holderOn({ DUCTER_HOLDER: "off" }, "darwin")]).toEqual([true, false, false, false]);
});
