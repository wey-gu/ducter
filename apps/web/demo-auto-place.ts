// D1283: an Auto with nowhere to work: its round is refused before any task, and one card says where it could go on.
// No model, no network. DEMO_STAGE: pick (default), move, signin or code: the card as routines.ts writes it.
// In pick, studio is a real connected worker with projects of its own, so the folder sheet offers both computers.
//
//	DUCTER_PORT=7964 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh DEMO_STAGE=move bun apps/web/demo-auto-place.ts
import type { Bodies, Place } from "@ducter/protocol";
import { openLog } from "../../packages/core/src/log.ts";
import { join } from "node:path";
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const w = (z: string, e: string) => (zh ? z : e);
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const seed = openLog({ path: join(process.env.DUCTER_DATA_DIR!, "ducter.db"), persona: "default" });
seed.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: w("帮我盯着 widget 的依赖，有新版本就告诉我", "Watch widget's dependencies and tell me when one has a new version") } });
const name = w("盯着 widget 的依赖", "Widget dependencies");
const stage = process.env.DEMO_STAGE ?? "pick";
const r: Bodies["routine"] = {
  routineId: "rt1", name, trigger: { kind: "time", every: "hours", hours: 1, time: "10:00", zone: "world", tz: "UTC" }, triggerWords: w("每小时", "Every hour"),
  brief: w("看一眼依赖，有新版本就说", "Read the dependencies and say what is new"), place: { kind: "repo", remote: "acme/widget", device: "dev_a" } as Place,
  reports: "on_change", effect: "read_only", budget: { monthTokens: 20_000_000 }, state: "active", createdAt: iso(now), reviewAt: iso(now + 30 * 86_400_000),
};
seed.append({ stream: "routine:rt1", origin: "schedule", kind: "routine", body: r });
// Two projects this home knows, for the folder list; studio's own come once it is connected.
for (const [i, p] of ["widget-site", "billing"].entries())
  seed.append({ stream: `task:t${i}`, origin: "partner", kind: "task_open", body: { taskId: `t${i}`, title: w("整理 README", "Tidy the README"), project: p, place: { kind: "repo", device: "local", repoPath: `/Users/ada/dev/${p}` }, harness: "claude-code", brief: "x" } } as never);
seed.close();
const core = startCore({
  ooSource: noOo, persona: { id: "default", name: w("小鸭", "Duckie"), identity: "" }, partners: false, bridgeLink: { run: async () => undefined, env: {} },
  homeClones: async () => ({ clones: [], canRead: false }),
  deviceProbes: { cua: async () => ({ missing: "demo" }), harnesses: async () => [{ harness: "claude-code", installed: true, loggedIn: true, canBePartner: true, billing: "plan" }], kind: async () => "laptop" },
});
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" });
const air = w("改到 Ada's MacBook Air", "Move to Ada's MacBook Air");
const attic = w("改到 attic", "Move to attic");
const signIn = w("在 studio 上登录 GitHub", "Sign in to GitHub on studio");
const pick = w("选个文件夹", "Choose a folder");
const cards: Record<string, Partial<Bodies["decision"]>> = {
  move: {
    question: w(`「${name}」停着：studio 上没有 acme/widget 的代码，也拉不下来。Ada's MacBook Air 上有，改到那里做？`, `“${name}” is stopped: studio has no copy of acme/widget and can't download it. Run this Auto on Ada's MacBook Air, which has the code?`),
    goLabel: air, roundPlace: { act: "move", at: "dev_a", on: [{ id: "local", name: "Ada's MacBook Air", label: air }, { id: "dev_b", name: "attic", label: attic }] },
  },
  signin: {
    question: w(`「${name}」停着：studio 上没有 acme/widget 的代码，那里也没登录 GitHub，拉不下来。登录一下就接着做？`, `“${name}” is stopped: studio has no copy of acme/widget and can't download it, because it isn't signed in to GitHub. Sign in to GitHub so this Auto can carry on?`),
    goLabel: signIn, roundPlace: { act: "sign_in", at: "dev_a", on: [], signIn, pick },
  },
  code: {
    question: w(`在 studio 上登录 GitHub，登好了「${name}」就接着做。`, `Sign in to GitHub on studio, and “${name}” carries on.`),
    goLabel: w("再要一个码", "Get a new code"), roundPlace: { act: "sign_in", at: "dev_a", on: [], signIn },
    deviceSignIn: { service: "GitHub", url: "https://github.com/login/device", code: "8694-B656", until: iso(now + 14 * 60_000), cli: "gh", on: "studio" },
  },
};
if (stage === "pick") {
  // studio, connected as a worker: it lists its folders, and knows two projects.
  const id = (core.devices.redeem(core.devices.createCode({ kind: "worker" }).code, { name: "studio", platform: "darwin-arm64", computer: "studio" } as never) as { token: string }).token;
  const ws = new WebSocket(`ws://127.0.0.1:${core.port}/worker`, { headers: { authorization: `Bearer ${id}` } } as never);
  await new Promise<void>((ok) => (ws.onopen = () => ok()));
  const folders = ["api", "infra"].map((n) => ({ name: n, path: `/Users/ada/work/${n}`, repo: true }));
  ws.onmessage = (m) => {
    const f = JSON.parse(String(m.data));
    if (f.t !== "req") return;
    const got: Record<string, unknown> = { repos: { folder: "/Users/ada/ducter", repos: [] }, browse: { ok: true, path: "/Users/ada", home: "/Users/ada", folders }, folderInfo: { exists: false }, models: null };
    ws.send(JSON.stringify(f.op in got ? { t: "res", id: f.id, ok: true, result: got[f.op] } : { t: "res", id: f.id, ok: false, error: "not in the demo" }));
  };
  ws.send(JSON.stringify({ t: "hello", os: "darwin", arch: "arm64", kind: "mini", version: "0.1.378", how: "app", abilities: [], harnesses: [{ id: "claude-code", installed: true, loggedIn: true }] }));
  const studio = core.devices.list().find((d: { name: string }) => d.name === "studio")!.id;
  for (const p of ["api", "infra"])
    core.log.append({ stream: `task:${p}`, origin: "partner", kind: "task_open", body: { taskId: p, title: w("升级依赖", "Update the dependencies"), project: p, place: { kind: "repo", device: studio, repoPath: `/Users/ada/work/${p}` }, harness: "claude-code", brief: "x" } } as never);
  cards.pick = {
    question: w(`「${name}」停着：studio 上找不到 ~/dev/widget。让它在哪个文件夹里做？`, `“${name}” is stopped: studio has no ~/dev/widget. Which folder should it work in?`),
    goLabel: pick, roundPlace: { act: "pick", at: studio, on: [], pick },
  };
}
if (cards[stage]) core.log.append({ stream: "channel", origin: "schedule", kind: "decision", body: { decisionId: "d_place", routineId: "rt1", defaultOption: "hold", reversible: false, holdLabel: w("让它先停着", "Leave it stopped"), ...cards[stage] } as Bodies["decision"] });
console.log(`[demo] up at http://127.0.0.1:${core.port}/app (data: ${core.dataDir})`);
