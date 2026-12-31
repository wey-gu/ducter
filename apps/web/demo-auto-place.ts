// D1283: an Auto with nowhere to work: its round is refused before any task, and the one card asks where.
// No model, no network. DEMO_STAGE=ask: its repository is nowhere on this computer. (Real core code makes the card.)
//
//	DUCTER_PORT=7964 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh bun apps/web/demo-auto-place.ts
import type { Bodies } from "@ducter/protocol";
import { openLog } from "../../packages/core/src/log.ts";
import { join } from "node:path";
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const w = (z: string, e: string) => (zh ? z : e);
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const seed = openLog({ path: join(process.env.DUCTER_DATA_DIR!, "ducter.db"), persona: "default" });
seed.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: w("帮我盯着状态页，有事告诉我", "Watch the status page and tell me if something is wrong") } });
const r: Bodies["routine"] = {
  routineId: "rt1", name: w("盯着状态页", "Status watch"), trigger: { kind: "time", every: "hours", hours: 1, time: "10:00", zone: "world", tz: "UTC" }, triggerWords: w("每小时", "Every hour"),
  brief: w("看一眼状态页，有变化就说", "Look at the status page and say what changed"), place: { kind: "repo", remote: "acme/widget", device: "local" } as never,
  reports: "on_change", effect: "read_only", budget: { monthTokens: 20_000_000 }, state: "active", createdAt: iso(now), reviewAt: iso(now + 30 * 86_400_000),
};
seed.append({ stream: "routine:rt1", origin: "schedule", kind: "routine", body: r });
seed.close();
const core = startCore({ ooSource: noOo, persona: { id: "default", name: w("小鸭", "Duckie"), identity: "" }, partners: false, bridgeLink: { run: async () => undefined, env: {} }, homeClones: async () => ({ clones: [], canRead: false }) });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" });
core.work.routines.runNow("rt1");
console.log(`[demo] up at http://127.0.0.1:${core.port}/app (data: ${core.dataDir})`);
