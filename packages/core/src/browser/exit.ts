// D840 (issue #433): 出口 / Exit on one computer's card, under 上网 / Browse. The setting lives on
// the computer that runs Chrome (its own <dataDir>/browser-exit.json), so the home reads it here
// and a worker's own Ducter reads and writes its own; the home only carries the request over that
// worker's socket and hands its launch the password the home keeps in Passwords & cards.
import { isOldOp } from "@ducter/protocol/src/internal.ts";
import type { ExitInput, ExitProblem, ExitView } from "@ducter/protocol/src/browser-exit.ts";
import { checkExit, exitProxyKey, exitView } from "@ducter/protocol/src/browser-exit.ts";
import { readExitSettings, writeExitSettings } from "@ducter/protocol/src/browser-exit-file.ts";
import type { Workers } from "../workers.ts";

export interface ExitDeps {
  dataDir: string;
  workers?: () => Workers | undefined;
  /** A password is kept on the home for this proxy (its host:port). */
  passwordKept: (proxyKey: string) => boolean;
  /** Ducter's browser is running on this computer now (a change waits for its next start). */
  running: (device: string) => boolean;
}

export interface ExitApi {
  /** The Exit as that computer stores it, with whether a password is kept and whether it is running. */
  view(device?: string): { exit?: ExitView; problem?: ExitProblem };
  /** Set it there: this computer's own file, or a worker's through its socket. */
  set(device: string | undefined, input: ExitInput): Promise<{ ok: boolean; exit?: ExitView; problem?: ExitProblem }>;
}

const isHome = (device?: string) => !device || device === "local";

export function createExit(o: ExitDeps): ExitApi {
  const patched = (v: ExitView | undefined, device: string): ExitView | undefined => {
    if (!v) return undefined;
    const p = v.proxy;
    const exit = p ? { ...v, proxy: { ...p, passwordKept: o.passwordKept(exitProxyKey(p)) } } : v;
    return o.running(device) ? { ...exit, running: true } : exit;
  };
  const hello = (device: string) => {
    const ws = o.workers?.();
    return ws?.online().find((w) => w.deviceId === device)?.hello ?? ws?.away().get(device)?.hello;
  };
  const local = () => {
    const e = readExitSettings(o.dataDir);
    return exitView(e, !!e.proxy && o.passwordKept(exitProxyKey(e.proxy)), o.running("local"));
  };
  return {
    view(device) {
      if (isHome(device)) return { exit: local() };
      const v = hello(device!);
      if (!v?.exit) return { problem: "worker_old" };
      return { exit: patched(v.exit, device!)! };
    },
    async set(device, input) {
      const checked = checkExit(input);
      if (!checked.ok) return { ok: false, problem: checked.problem };
      if (isHome(device)) {
        const saved = writeExitSettings(o.dataDir, checked.exit);
        return { ok: true, exit: exitView(saved, !!saved.proxy && o.passwordKept(exitProxyKey(saved.proxy)), o.running("local")) };
      }
      const link = o.workers?.()?.link(device!);
      if (!link) return { ok: false, problem: "worker_offline" };
      try {
        const r = await link.call<{ ok: boolean; problem?: ExitProblem; exit?: ExitView }>("exitSet", { exit: checked.exit }, 30_000);
        if (!r?.ok) return { ok: false, problem: r?.problem ?? "worker_offline" };
        const exit = patched(r.exit ?? hello(device!)?.exit, device!);
        return { ok: true, ...(exit ? { exit } : {}) };
      } catch (e) {
        return { ok: false, problem: (e as { offline?: boolean }).offline ? "worker_offline" : isOldOp(e) ? "worker_old" : "worker_offline" };
      }
    },
  };
}
