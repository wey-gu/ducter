// A demo core for D1218 (issue #972), Use it for tasks per computer: hel is the home (a server), a
// MacBook and a Mac mini do tasks for it; Claude Code and Codex are signed in on all three. Real core
// and real web client; the workers are bare sockets that said hello, nothing runs on them.
//   DUCTER_PORT=7872 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh bun apps/web/demo-per-computer.ts
// DEMO_ONE=1: hel alone (nothing differs from before). DEMO_NONE=1: both agents off on the MacBook,
// and the word a task that needs its apps gets, as the real choice says it.
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";
import { refusalTitled, type Refusal } from "@ducter/protocol/src/refusal.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
if (!process.env.DUCTER_DATA_DIR) throw new Error("set DUCTER_DATA_DIR to a scratch folder");
const signed = (id: string, version: string) => ({ installed: true, loggedIn: true, canBePartner: true, billing: "plan" as const, version, how: "npm" as const, ...{ harness: id, id } });
const agents = () => [signed("claude-code", "2.1.400"), signed("codex", "0.168.0")];

const nothing = async () => new Response("", { status: 404 });

const core = startCore({
  ooSource: noOo,
  persona: { id: "default", name: "Ducter", identity: "" },
  hostname: "127.0.0.1",
  platform: "linux",
  deviceProbes: { cua: async () => ({ missing: "demo" }), native: async () => undefined, harnesses: async () => agents() as never, kind: async () => "server" },
  // No network: no newer version of anything.
  update: { homeName: "hel", autoEveryMs: 0, fetch: nothing } as never,
  agents: { fetch: nothing, autoEveryMs: 0 } as never,
});
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
const ids: Record<string, string> = {};
if (!process.env.DEMO_ONE)
  for (const [name, kind] of [["MacBook", "laptop"], ["Mac mini", "mini"]] as const) {
    const w = core.devices.redeem(core.devices.createCode({ kind: "worker" }).code, { name, platform: "darwin-arm64", computer: name } as never) as unknown as { token: string; device: { id: string } };
    ids[name] = w.device.id;
    const ws = new WebSocket(`ws://127.0.0.1:${core.port}/worker`, { headers: { "x-forwarded-for": "203.0.113.9", authorization: `Bearer ${w.token}` } } as never);
    await new Promise<void>((r) => (ws.onopen = () => r()));
    ws.send(JSON.stringify({ t: "hello", os: "darwin", arch: "arm64", kind, version: "0.0.7", how: "app", abilities: [{ id: "web", state: "on", where: "chrome" }, { id: "computer", state: "on" }], harnesses: agents() }));
  }
core.settings.set({ language: zh ? "zh" : "en", brain: { harness: "claude-code" } } as never);
core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: zh ? "早" : "Morning" } }); // not a first visit

if (process.env.DEMO_NONE) {
  await Bun.sleep(800);
  core.settings.set({ taskAccounts: { "claude-code": { on: { [ids.MacBook!]: false } }, codex: { on: { [ids.MacBook!]: false } } } });
  const title = zh ? "把周报做成 Keynote" : "Turn the weekly report into Keynote";
  const r = (await core.loadout.choose({ title, place: { kind: "none", device: "MacBook" }, needs: { app: "Keynote" }, by: "user" } as never)) as { none?: string; said?: Refusal };
  if (!r.none || !r.said) throw new Error(`the demo's task found an agent: ${JSON.stringify(r)}`);
  core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: zh ? "在 MacBook 上把周报做成 Keynote" : "On my MacBook, turn the weekly report into Keynote" } });
  core.log.append({ stream: "channel", origin: "partner", kind: "job_status", body: { jobId: "j1", text: refusalTitled(zh ? "zh" : "en", title, r.said), state: "failed" } });
  console.log(`[demo-per-computer] ${r.none}`);
}
console.log(`demo-per-computer on ${core.url} ${zh ? "zh" : "en"}`);
