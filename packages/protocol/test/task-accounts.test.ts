// D1218 (issue #972): 用它做事 / Use it for tasks for all computers, and where one differs: what a
// change means, whoever sends it (a card, the partner's list, an older client).
import { expect, test } from "bun:test";
import { cleanOn, patchTaskAccount as patch, tasksOn, tasksWhere } from "../src/task-accounts.ts";

const TWO = ["local", "mac"];
const THREE = ["local", "mac", "box"];

test("one computer off: only that one; the others, and one added later, follow the value for all", () => {
  const a = patch(undefined, { on: { mac: false } }, TWO);
  expect(a).toEqual({ enabled: true, on: { mac: false } });
  const s = { "claude-code": a };
  expect(tasksOn(s, "claude-code", undefined, "local")).toBe(true);
  expect(tasksOn(s, "claude-code", undefined, "mac")).toBe(false);
  expect(tasksOn(s, "claude-code", undefined, "added-later")).toBe(true);
  expect(tasksOn(s, "codex", undefined, "mac")).toBe(true);
  // Back on: nothing left of it.
  expect(patch(a, { on: { mac: true } }, TWO)).toEqual({ enabled: true });
});

test("an old file's off is off everywhere; turning one computer on turns on only that one", () => {
  const old = { enabled: false };
  for (const d of THREE) expect(tasksOn({ codex: old }, "codex", undefined, d)).toBe(false);
  const a = patch(old, { on: { mac: true } }, THREE);
  expect(a).toEqual({ enabled: false, on: { mac: true } });
  expect(THREE.filter((d) => tasksOn({ codex: a }, "codex", undefined, d))).toEqual(["mac"]);
  expect(tasksOn({ codex: a }, "codex", undefined, "added-later")).toBe(false);
});

test("one computer: its card's switch is the whole switch, as before", () => {
  expect(patch(undefined, { on: { local: false } }, ["local"])).toEqual({ enabled: false });
  expect(patch({ enabled: false }, { on: { local: true } }, ["local"])).toEqual({ enabled: true });
});

test("when every computer says the same, that is the value for all", () => {
  expect(patch({ enabled: true, on: { mac: false } }, { on: { local: false } }, TWO)).toEqual({ enabled: false });
  expect(patch({ enabled: true, on: { mac: false } }, { on: { local: false } }, THREE)).toEqual({ enabled: true, on: { mac: false, local: false } });
});

test("a computer that is gone is forgotten; with none known, nothing is", () => {
  expect(patch({ enabled: true, on: { gone: false } }, { on: { mac: false } }, THREE)).toEqual({ enabled: true, on: { mac: false } });
  expect(patch({ enabled: true, on: { gone: false } }, { on: { mac: false } })).toEqual({ enabled: true, on: { gone: false, mac: false } });
  expect(patch(undefined, { on: { nobody: false } }, TWO)).toEqual({ enabled: true });
});

test("an older client sends only `enabled`: a change is for every computer, its echo of the others changes nothing", () => {
  const mixed = { enabled: true, on: { mac: false } };
  // An older page sends every account as it read it: this one untouched keeps its exception.
  expect(patch(mixed, { enabled: true }, TWO)).toEqual(mixed);
  expect(patch(mixed, { enabled: false }, TWO)).toEqual({ enabled: false });
  // The partner's list means every computer, even when the value for all already reads so.
  expect(patch(mixed, { enabled: true, everywhere: true }, TWO)).toEqual({ enabled: true });
  expect(patch({ enabled: false, on: { mac: true } }, { enabled: false, everywhere: true }, TWO)).toEqual({ enabled: false });
});

test("the web-page opt-in stays through it", () => {
  expect(patch({ enabled: true, web: true }, { on: { mac: false } }, TWO)).toEqual({ enabled: true, web: true, on: { mac: false } });
  expect(patch({ enabled: true, on: { mac: false } }, { web: true }, TWO)).toEqual({ enabled: true, web: true, on: { mac: false } });
});

test("an extra account has its own switch, and the agent's own off holds it too", () => {
  const s = { "claude-code": { enabled: true, on: { mac: false } }, "claude-code@2": { enabled: false } };
  expect(tasksOn(s, "claude-code", 2, "local")).toBe(false);
  expect(tasksOn(s, "claude-code", undefined, "local")).toBe(true);
  expect(tasksOn(s, "claude-code", 3, "mac")).toBe(false);
});

test("a hand-edited or broken map is read for what it says, never more", () => {
  expect(cleanOn(JSON.parse('{"mac":false,"x":"no","__proto__":false,"":true}'))).toEqual({ mac: false });
  expect(cleanOn(["mac"])).toBeUndefined();
  expect(cleanOn(undefined)).toBeUndefined();
  expect(tasksOn({ codex: { enabled: true, on: { mac: false } } }, "codex", undefined, "constructor")).toBe(true);
});

test("where it is on, among the computers it is ready on", () => {
  expect(tasksWhere({ codex: { enabled: true, on: { mac: false } } }, "codex", undefined, TWO)).toEqual({ on: ["local"], off: ["mac"] });
});
