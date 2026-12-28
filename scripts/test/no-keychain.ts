// A program run under a made-up HOME on a Mac finds no login keychain there, and macOS then puts a dialog on
// the person's screen ("A keychain cannot be found to store ..."). A scratch Ducter's looks at this computer
// start real programs that keep things in the keychain (gh, agy, claude), so under a made-up HOME only
// macOS's own programs and the running Bun are in reach, and Ducter's own key goes in a file. Under the
// person's real HOME nothing changes. Loaded by every demo (apps/web/demo-core.ts) and every test (bunfig.toml).
import { realpathSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname } from "node:path";

type Env = Record<string, string | undefined>;

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

export function noKeychain(env: Env, o: { platform?: string; home?: string; bun?: string } = {}): boolean {
  if ((o.platform ?? process.platform) !== "darwin" || !env.HOME) return false;
  if (real(env.HOME) === real(o.home ?? userInfo().homedir)) return false;
  env.DUCTER_SAVED_KEY = "file";
  env.PATH = [dirname(o.bun ?? process.execPath), "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");
  return true;
}

noKeychain(process.env);
