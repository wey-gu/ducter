// A demo core for D958 (它替你留意 / Looks out for): the author's partners, 多比 having been given
// two kinds from the accounts (travel, and the home's bills) after the first partner asked once.
// Real core and real web client; the runner is a stub.
//   DUCTER_PORT=7862 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh bun apps/web/demo-looks-out.ts
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
if (!process.env.DUCTER_DATA_DIR) throw new Error("set DUCTER_DATA_DIR to a scratch folder");

const core = startCore({ ooSource: noOo, persona: { id: "default", name: "Ducter", identity: "" }, partners: true, hostname: "127.0.0.1", update: { homeName: "MacBook", autoEveryMs: 0 } as never });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.setPartnerFactory(() => ({ onTrigger() {} }));
core.settings.set({ language: zh ? "zh" : "en" });
core.partners.set("default", { about: zh ? "工作、代码和发布" : "work, code and releases" });
const add = (name: string, about: string) => {
  const r = core.partners.add({ name, about });
  if (!r.ok) throw new Error(r.error);
  return r.partner.id;
};
const dobby = add(zh ? "多比" : "Dobby", zh ? "生活、出行和家里的事" : "life, travel and things at home");
add(zh ? "小新" : "Shin", zh ? "收集和整理信息" : "collecting and sorting information");
core.partners.set(dobby, { looksOut: zh ? ["出行", "家里的账单"] : ["travel", "bills at home"] });
console.log(`demo-looks-out on ${core.url} · ${zh ? "zh" : "en"}`);
