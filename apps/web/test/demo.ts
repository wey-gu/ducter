// A demo home of its own for a rendered test: the real client on a scratch folder. The home picks its port and
// says it. A port picked here and let go could be another test's by the time the home asked for it, and then
// that one answered as if it were the demo.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface Demo {
  url: string;
  stop(): void;
}

/** Start apps/web/<script> with `env`; resolves with its address once it is up. */
export async function startDemo(script: string, env: Record<string, string>): Promise<Demo> {
  const dir = mkdtempSync(join(tmpdir(), "demo-"));
  const kid = spawn("bun", [join(import.meta.dir, "..", script)], {
    env: { ...process.env, GH_CONFIG_DIR: dir, DUCTER_PORT: "0", DUCTER_DATA_DIR: mkdtempSync(join(dir, "home")), ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stop = () => {
    kid.kill("SIGKILL");
    rmSync(dir, { recursive: true, force: true });
  };
  let said = "";
  try {
    const url = await new Promise<string>((ok, bad) => {
      const late = setTimeout(() => bad(new Error("the demo did not start in 50 s")), 50_000);
      const hear = (b: Buffer) => {
        said += b;
        const at = /^\[demo\].* at (http:\/\/127\.0\.0\.1:\d+)\/app/m.exec(said)?.[1];
        if (at) clearTimeout(late), ok(at);
      };
      kid.stdout.on("data", hear);
      kid.stderr.on("data", hear);
      kid.once("exit", (code, sig) => (clearTimeout(late), bad(new Error(`the demo ended (code ${code}, signal ${sig})`))));
    });
    return { url, stop };
  } catch (e) {
    stop();
    throw new Error(`${(e as Error).message}: ${said.slice(-800)}`);
  }
}

/** A home from before the things asked for (D1259), for a page that opens next: the layouts it keeps (D1263). */
export const OLDER_HOME = `(() => { const P = JSON.parse; JSON.parse = function (s, r) { const v = P(s, r); if (v && v.onHand) delete v.onHand.things; if (v && v.t === "on_hand_change" && v.set) delete v.set.things; return v; }; })()`;
