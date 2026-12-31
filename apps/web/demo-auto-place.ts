// D1283: an Auto with nowhere to work: its round is refused before any task, and one card says where it could go on.
// No model, no network. DEMO_STAGE: pick (default, the real thing: its repository is nowhere on this one
// computer), or move, signin, code: the card a home with several computers puts up, as routines.ts writes it.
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
  brief: w("看一眼依赖，有新版本就说", "Read the dependencies and say what is new"), place: (stage === "pick" ? { kind: "repo", device: "local", repoPath: "/Users/ada/dev/widget" } : { kind: "repo", remote: "acme/widget", device: "dev_a" }) as Place,
  reports: "on_change", effect: "read_only", budget: { monthTokens: 20_000_000 }, state: "active", createdAt: iso(now), reviewAt: iso(now + 30 * 86_400_000),
};
seed.append({ stream: "routine:rt1", origin: "schedule", kind: "routine", body: r });
// Two projects this home knows, for the folder list.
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
    question: w(`「${name}」停着：studio 上没有 acme/widget 的代码，也拉不下来。Ada's MacBook Air 上有，改到那里做？`, `“${name}” is stopped: studio has no copy of acme/widget and can't download it. Ada's MacBook Air has it. Move there?`),
    goLabel: air, roundPlace: { act: "move", at: "dev_a", on: [{ id: "local", name: "Ada's MacBook Air", label: air }, { id: "dev_b", name: "attic", label: attic }] },
  },
  signin: {
    question: w(`「${name}」停着：studio 上没有 acme/widget 的代码，那里也没登录 GitHub，拉不下来。登录一下就接着做？`, `“${name}” is stopped: studio has no copy of acme/widget and can't download it, because it isn't signed in to GitHub. Sign in and carry on?`),
    goLabel: signIn, roundPlace: { act: "sign_in", at: "dev_a", on: [], signIn, pick },
  },
  code: {
    question: w(`在 studio 上登录 GitHub，登好了「${name}」就接着做。`, `Sign in to GitHub on studio, and “${name}” carries on.`),
    goLabel: w("再要一个码", "Get a new code"), roundPlace: { act: "sign_in", at: "dev_a", on: [], signIn },
    deviceSignIn: { service: "GitHub", url: "https://github.com/login/device", code: "8694-B656", until: iso(now + 14 * 60_000), cli: "gh", on: "studio" },
  },
};
if (cards[stage]) core.log.append({ stream: "channel", origin: "schedule", kind: "decision", body: { decisionId: "d_place", routineId: "rt1", defaultOption: "hold", reversible: false, holdLabel: w("让它先停着", "Leave it stopped"), ...cards[stage] } as Bodies["decision"] });
else core.work.routines.runNow("rt1");
console.log(`[demo] up at http://127.0.0.1:${core.port}/app (data: ${core.dataDir})`);
