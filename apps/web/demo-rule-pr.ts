// D957: a rule change's card with every edit its pull request makes: the policy line and the table's
// move, each with its file, the owner's words once. DEMO_RULE_STAGE=one: a single edit (D946);
// DEMO_RULE_STAGE=two: the policy and its table in one pull request. No model, no network.
//
//	DUCTER_PORT=7962 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh DEMO_RULE_STAGE=two bun apps/web/demo-rule-pr.ts
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const two = process.env.DEMO_RULE_STAGE !== "one";
const w = (z: string, e: string) => (zh ? z : e);
const core = startCore({ ooSource: noOo, persona: { id: "default", name: w("小鸭", "Duckie"), identity: "" }, partners: false, bridgeLink: { run: async () => undefined, env: {} } });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
core.settings.set({ language: zh ? "zh" : "en" });
const log = core.log;
const said = w("这个规程需要更新，正常逻辑应该走 rc2", "The policy needs updating: the normal way is to cut rc2");
const u = log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: said } });
const decisionId = "d_rule";
log.append({
  stream: "channel",
  origin: "system",
  kind: "decision",
  body: {
    decisionId,
    question: w("「Mem release」的规则改动开成了 PR #29（release/policy.md），合并就照新的跑。", "Mem release's rule change is PR #29 (release/policy.md); merge it to run the new way."),
    goLabel: w("去 GitHub 合并", "Merge on GitHub"),
    holdLabel: w("关掉", "Close"),
    defaultOption: "hold",
    reversible: false,
    rulePr: {
      repo: "nowledge-co/flow",
      file: "release/policy.md",
      find: "If artifacts reached users, follow the next-version recovery procedure.",
      replace: "Nothing reached users: recover at the version main carries now, its next unused RC number. If artifacts reached users, follow the next-version recovery procedure.",
      said,
      by: "Siwei",
      pr: 29,
      url: "https://github.com/nowledge-co/flow/pull/29",
      title: "Mem release",
      ...(two ? { also: [{ file: "auto/tables/releases.md", find: "preparing|rc-building|rc-ready|publishing,withheld,auto", replace: "preparing|rc-building|rc-ready|publishing,withheld,auto\nwithheld,preparing,release-approver,,,reaction=ok" }] } : {}),
    },
  },
} as never);
log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: w("我把这条规则开成了 PR，合并之后才生效。", "I opened that rule as a pull request; it applies once it is merged."), decisionId, replyTo: u.seq } });
console.log(`[demo] up at http://127.0.0.1:${core.port}/app (${two ? "two" : "one"}, data: ${core.dataDir})`);
