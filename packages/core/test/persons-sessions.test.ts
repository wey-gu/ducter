// A core that isn't the person's own program never sees what their agents keep: evals and demos run on a developer's
// computer, and what they read can reach a model or a file that is published. Run in a program of its own, as an eval
// is, because under `bun test` the fence would hold for another reason. It costs two starts (about 2 s); put back the
// old default (a core reads the home folder unless told not to) and it fails.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeSession } from "./fixtures-agents.ts";

const home = mkdtempSync(join(tmpdir(), "ducter-decoy-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const at = new Date(Date.now() - 600_000);
mkdirSync(join(home, "lamp"), { recursive: true });
for (const [agent, id] of [["claude-code", "decc0000-0000-4000-8000-000000000001"], ["codex", "decc0000-0000-4000-8000-000000000002"]] as const)
  writeSession(home, { agent, id, cwd: join(home, "lamp"), title: "ZEBRAMARK", turns: [["ZEBRAMARK fix the lamp", "ZEBRAMARK done"]], startedAt: at, updatedAt: at });

function seen(own: boolean): string {
  const file = join(home, `look-${own}.ts`);
  const core = join(import.meta.dir, "../src");
  writeFileSync(
    file,
    `import { startCore } from ${JSON.stringify(join(core, "core.ts"))};
const core = startCore({ dataDir: ${JSON.stringify(join(home, `data-${own}`))}, port: 0, push: false, ${own ? "personsOwn: true, " : ""}} as never);
const found = await core.outside.find({}, 5);
console.log("FOUND " + JSON.stringify([core.outside.list({}, 5).items, found.items]));
await core.stop();
process.exit(0);`,
  );
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(NODE_ENV|CODEX_HOME|CLAUDE_CONFIG_DIR|PI_|DUCTER_)/.test(k))) as Record<string, string>;
  const p = Bun.spawnSync([process.execPath, file], { env: { ...clean, HOME: home, PATH: "/usr/bin:/bin", DUCTER_MEMORY: "off", DUCTER_BRIDGE: "off", DUCTER_SAVED_KEY: "file", DUCTER_CUA_DRIVER: "/nonexistent" } });
  const line = p.stdout.toString().split("\n").find((l) => l.startsWith("FOUND "));
  if (!line) throw new Error(`${p.stdout}\n${p.stderr}`.slice(-1500));
  return line;
}

test("a core started by an eval, a demo or a script doesn't see the person's own sessions; their own Ducter does", () => {
  expect(seen(false)).not.toContain("ZEBRAMARK");
  expect(seen(true)).toContain("ZEBRAMARK"); // the decoys are readable, so the line above means something
}, 30_000);

test("only the program itself says it is the person's own", () => {
  const src = [...new Bun.Glob("{packages,apps,scripts}/**/*.{ts,tsx}").scanSync({ cwd: join(import.meta.dir, "../../.."), onlyFiles: true })].filter((f) => !f.includes("node_modules") && !f.endsWith("persons-sessions.test.ts"));
  const say = src.filter((f) => readFileSync(join(import.meta.dir, "../../..", f), "utf8").includes("personsOwn: true"));
  expect(say).toEqual(["packages/core/src/main.ts"]);
});
