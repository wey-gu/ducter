// D288: 上下文 / Context on the web: every word in both languages, a usage window worded, the
// ring's states, the compaction hairline's sizes, and the account's limits asked for at most once
// a minute (the home reads them at most every few minutes).
import { expect, test } from "bun:test";
import type { LogEvent } from "@ducter/protocol";
import { strings } from "../src/i18n.ts";

test("a usage window in words", async () => {
  const { A } = await import("../src/app.ts");
  const { limitName } = await import("../src/context-meter.tsx");
  A.L = strings("zh");
  expect(limitName({ id: "codex:secondary", label: "Codex", used: 0.4, durationMs: 604_800_000 })).toBe("7 天额度");
  expect(limitName({ id: "five_hour", label: "Current session", used: 0.1 })).toBe("5 小时额度");
  expect(limitName({ id: "model_scoped:Opus", label: "Current week (Opus)", used: 0.2, durationMs: 604_800_000 })).toBe("7 天额度（Opus）");
  A.L = strings("en");
  expect(limitName({ id: "five_hour", label: "Current session", used: 0.1 })).toBe("5-hour limit");
  expect(limitName({ label: "Usage limit", used: 0.1 })).toBe("Usage limit");
});

test("the ring: empty until a reading, butter once close, the compaction point a tick", async () => {
  const { Ring, hasMeter } = await import("../src/context-meter.tsx");
  const { contextMeter } = await import("@ducter/protocol");
  const ev = (seq: number, raw: object): LogEvent => ({ seq, ts: "2026-11-16T10:00:00.000Z", persona: "p", stream: "task:t", origin: "task", kind: "task_event", body: { taskId: "t", role: "system", raw } });
  expect(hasMeter(contextMeter([]))).toBe(false);
  const calm = contextMeter([ev(1, { kind: "context", contextTokens: 40_000, contextWindow: 200_000, compactAt: 160_000 })]);
  const near = contextMeter([ev(1, { kind: "context", contextTokens: 150_000, contextWindow: 200_000, compactAt: 160_000 })]);
  const kids = (v: any) => (Array.isArray(v.props.children) ? v.props.children : [v.props.children]).filter(Boolean);
  const a = Ring({ m: calm }) as any;
  const b = Ring({ m: near }) as any;
  expect(a.props.class).toBe("ctx-ring");
  expect(b.props.class).toBe("ctx-ring near");
  expect(kids(a).map((k: any) => k.props.class)).toEqual(["track", "fill", "tick"]);
});

test("the account's limits: asked once a minute at most, answered into the card", async () => {
  const { A, usageKey } = await import("../src/app.ts");
  const sent: any[] = [];
  A.send = (f) => void sent.push(f);
  A.accountUsage.clear();
  A.askAccountUsage("codex");
  A.askAccountUsage("codex");
  expect(sent).toEqual([{ t: "account_usage", harness: "codex" }]);
  A.askAccountUsage("codex", "local", true);
  expect(sent.at(-1)).toEqual({ t: "account_usage", harness: "codex", fresh: true });
  A.receive({ t: "account_usage", harness: "codex", usage: { harness: "codex", plan: "plus", windows: [{ id: "codex:secondary", label: "Codex", used: 0.4 }], at: "2026-11-16T10:00:00.000Z" } });
  expect(A.accountUsage.get("codex")?.usage?.plan).toBe("plus");
  // D1165: a task on another computer: that computer's account, beside the home's.
  A.askAccountUsage("codex", "w1");
  expect(sent.at(-1)).toEqual({ t: "account_usage", harness: "codex", device: "w1" });
  A.receive({ t: "account_usage", harness: "codex", device: "w1", why: "signed_out" });
  expect([A.accountUsage.get(usageKey("codex", "w1"))?.why, A.accountUsage.get("codex")?.usage?.plan]).toEqual(["signed_out", "plus"]);
  A.receive({ t: "account_usage", harness: "pi", why: "unsupported" });
  expect(A.accountUsage.get("pi")?.why).toBe("unsupported");
});

test("Compact now that a computer refuses: said once with its way on, asked again it starts clean (D1165)", async () => {
  const { A } = await import("../src/app.ts");
  const { compactAsk, compactTask } = await import("../src/context-meter.tsx");
  const sent: any[] = [];
  A.send = (f) => void sent.push(f);
  const task = A.S.task("t_compact");
  const m = (compactions: number) => ({ compactions }) as any;
  const refusal = { code: "device_old", facts: { device: "studio" }, ways: [{ do: "update", device: "w1" }] };
  compactTask(task);
  expect(sent.at(-1)).toMatchObject({ t: "task_send", taskId: "t_compact", text: "/compact" });
  expect(compactAsk(task, m(0))).toMatchObject({ asked: true });
  A.receive({ t: "error", message: "task_send: x", taskId: "t_compact", clientId: sent.at(-1).clientId, refusal } as any);
  const no = compactAsk(task, m(0)).no!;
  expect(no.why).toEqual(refusal as any);
  // Refused twice is one line, not two; done, nothing is asked any more.
  compactTask(task);
  expect(task.sends.filter((s) => s.text === "/compact")).toHaveLength(1);
  expect(compactAsk(task, m(0))).toMatchObject({ asked: true });
  expect(compactAsk(task, m(1)).asked).toBeFalsy();
  A.S.tasks.delete("t_compact");
});

test("why a task doesn't go on, and why it wasn't compacted, in the person's words (D1165)", async () => {
  const { A } = await import("../src/app.ts");
  const { computerName, deviceWait } = await import("../src/where.ts");
  const { noteOf } = await import("@ducter/protocol/src/transcript.ts");
  A.L = strings("zh");
  expect(deviceWait("device:closing:studio")).toBe("上一次的会话在 studio 上还没关掉");
  A.L = strings("en");
  expect(deviceWait("device:closing:local")).toBe(`Its last session on ${computerName("local")} hasn't ended yet`);
  expect(noteOf("x", { closing: { name: "studio" } })).toEqual({ say: "closing", name: "studio" });
  expect(noteOf("x", { slash: "compact", failed: "x", refusal: { code: "job_running" } })).toEqual({ say: "compact_failed", refusal: { code: "job_running" } });
});
