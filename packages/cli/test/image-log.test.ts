// What the container's log says: ready, and one code at a time while no device is connected.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CODE_TTL_MS, openDeviceAuth } from "@ducter/core/src/auth.ts";
import { translator } from "../src/i18n.ts";
import { sayImageReady } from "../src/image-log.ts";

const CODE = /\b[A-Z2-9]{4}-[A-Z2-9]{4}\b/;

function world(lang: "zh" | "en" = "en") {
  const dataDir = mkdtempSync(join(tmpdir(), "ducter-image-log-"));
  const said: string[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  const start = () => sayImageReady({ t: translator(lang), name: "Ducter", port: 7777, dataDir, say: (s) => said.push(s), later: (fn, ms) => void timers.push({ fn, ms }) });
  return { dataDir, said, timers, start, done: () => rmSync(dataDir, { recursive: true, force: true }) };
}

test("ready, where to open it, and a code that really connects a device", () => {
  const w = world();
  try {
    w.start();
    const text = w.said.join("\n");
    expect(text).toContain("Ducter is ready.");
    expect(text).toContain(":7777");
    const auth = openDeviceAuth(w.dataDir);
    expect(auth.redeem(CODE.exec(text)![0], { name: "iPhone" })).toMatchObject({ device: { name: "iPhone" } });
    auth.close();
  } finally {
    w.done();
  }
});

test("a fresh code when one runs out; none once a device is connected, then or at the next start", () => {
  const w = world();
  try {
    w.start();
    expect(w.timers.map((x) => x.ms)).toEqual([CODE_TTL_MS]);
    const first = CODE.exec(w.said.join("\n"))![0];
    w.timers.shift()!.fn();
    const second = CODE.exec(w.said.at(-1)!)![0];
    expect(second).not.toBe(first);
    const auth = openDeviceAuth(w.dataDir);
    auth.redeem(second, { name: "iPhone" });
    auth.close();
    const n = w.said.length;
    w.timers.shift()!.fn();
    expect(w.said.length).toBe(n);
    expect(w.timers).toEqual([]);
    w.start();
    expect(w.said.length).toBe(n + 1);
    expect(w.said.at(-1)).toContain("Ducter is ready.");
    expect(w.said.at(-1)).not.toMatch(CODE);
  } finally {
    w.done();
  }
});

test("in Chinese with DUCTER_LOCALE=zh, in plain words", () => {
  const w = world("zh");
  try {
    w.start();
    const text = w.said.join("\n");
    expect(text).toContain("Ducter 准备好了。");
    expect(text).toMatch(/填这个码：[A-Z2-9]{4}-[A-Z2-9]{4}/);
  } finally {
    w.done();
  }
});
