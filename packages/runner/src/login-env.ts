// D940: the person's login-shell environment, for the harnesses a computer of theirs launches.
//
// Ducter.app and its worker are started by the Dock or launchd, never from a terminal, so they
// never run ~/.zshrc: a variable the person exports there (an MCP server's bearer token, a tool's
// home) was missing from every task, and an agent the person runs by hand had it. So, once at
// start, a computer that was not started from a terminal asks the person's own login shell for its
// environment: `$SHELL -l -i -c` printing `env -0` between two markers made fresh for this read,
// stdin closed, a hard 5 s limit. Only what lies between the markers counts (an rc file may print a
// banner, a prompt, anything); a shell that hangs, fails or prints no markers leaves today's
// environment, with one line in the log, and never holds a start.
//
// What is kept is only what the login shell adds or changes over the environment it was started
// with (the layer), minus:
//   - Ducter's own names: DUCTER_*, NMEM_* (the relay and the persona's identity, D141/D393/D938),
//     OO_CONFIG_DIR (D122) and the GitHub tokens a task never carries (D272);
//   - every agent's sign-in key (HARNESS_KEYS): those keep D102's route (Ducter's key file, a kept
//     key), so a key in .zshrc never quietly moves a signed-in agent onto API billing;
//   - the shell's own session marks (PWD, SHLVL, a terminal's session ids).
// A task started from untrusted content (D780) gets none of the layer's secret-shaped names, except
// one the person's own config of that agent names for an MCP server (oar.ts harnessEnv,
// mcp-env-names.ts: Codex's bearer_token_env_var / env_vars / env_http_headers, Claude Code's
// user-scope ${NAME} references; names only, never a value read from the config).
// child-env.ts lays it over the process environment and lets its names through the allowlist; the
// variables Ducter sets for a task are applied after it and always win. PATH: the shell's first,
// then the app's (D386's preferred nmem folder stays ahead of both).
//
// Held in memory only (values are never written or logged; the log says at most how many names).
// Read again at every start, so an update or a restart reads it fresh; rereadLoginEnv() is the way
// to read it again in between (Settings can call it). Never on Windows, never as root, never in a
// container (an ad-hoc sandbox runner has no login shell of the person's), never under `bun test`
// unless a test passes its own (fake) shell, and DUCTER_LOGIN_ENV=0 turns it off.
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { HARNESS_KEYS } from "@ducter/protocol";
import { inImage } from "@ducter/protocol/src/image.ts";

/** How long the login shell may take before Ducter goes on without it. */
export const LOGIN_ENV_TIMEOUT_MS = 5_000;

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Names that are Ducter's to set, never the login shell's. */
const DUCTER_OWNS = /^(?:DUCTER_|NMEM_)/;
const DUCTER_NAMES = new Set(["OO_CONFIG_DIR", "GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]);
/** The shell's own session marks: true of that one shell, not of the person's setup. */
const SESSION_MARKS = new Set(["PWD", "OLDPWD", "SHLVL", "_", "PS1", "PS2", "PS3", "PS4", "TERM_SESSION_ID", "ITERM_SESSION_ID", "TMUX", "TMUX_PANE", "STY", "WINDOWID", "SECURITYSESSIONID"]);
const SIGN_IN_KEYS = new Set(Object.values(HARNESS_KEYS).flat());

/** Whether a name the login shell has may join a harness's environment. */
export function fromLoginShell(name: string): boolean {
  if (!NAME.test(name)) return false;
  if (DUCTER_OWNS.test(name) || DUCTER_NAMES.has(name) || SESSION_MARKS.has(name)) return false;
  return !SIGN_IN_KEYS.has(name);
}

/** `NAME=value` entries, NUL-separated, between the two markers; undefined when they aren't both there. */
export function parseLoginEnv(out: string, begin: string, end: string): Record<string, string> | undefined {
  const b = out.indexOf(begin);
  if (b < 0) return undefined;
  const e = out.indexOf(end, b + begin.length);
  if (e < 0) return undefined;
  const env: Record<string, string> = {};
  for (const entry of out.slice(b + begin.length, e).split("\0")) {
    const eq = entry.indexOf("=");
    if (eq <= 0) continue;
    const k = entry.slice(0, eq);
    if (NAME.test(k)) env[k] = entry.slice(eq + 1);
  }
  return env;
}

/** What the login shell adds or changes over `started` (the env it was started with), Ducter's names left out. */
export function loginLayer(shell: Record<string, string>, started: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(shell)) if (fromLoginShell(k) && started[k] !== v) out[k] = v;
  return out;
}

export interface LoginEnvRun {
  (argv: string[], o: { env: Record<string, string>; timeoutMs: number }): Promise<string | undefined>;
}

/** Runs the shell with stdin closed and stderr dropped; its stdout, or undefined when it is not done in time. */
const realRun: LoginEnvRun = async (argv, o) => {
  try {
    const p = Bun.spawn(argv, { stdin: "ignore", stdout: "pipe", stderr: "ignore", env: o.env });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((res) => (timer = setTimeout(() => (p.kill("SIGKILL"), res(undefined)), o.timeoutMs)));
    // A child of the rc file may keep stdout open after the shell is gone: never wait on it past the limit.
    const out = await Promise.race([new Response(p.stdout).text(), late]);
    clearTimeout(timer);
    return out;
  } catch {
    return undefined;
  }
};

export interface ReadLoginEnvOptions {
  /** The login shell (default $SHELL, else /bin/zsh on a Mac, /bin/bash elsewhere). */
  shell?: string;
  /** The environment the shell starts with (default process.env). */
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  /** Test seam: how the shell runs. */
  run?: LoginEnvRun;
  platform?: NodeJS.Platform;
}

/** The person's login shell's whole environment, or undefined (failed, timed out, no markers). Never throws. */
export async function readLoginEnv(o: ReadLoginEnvOptions = {}): Promise<Record<string, string> | undefined> {
  const env = o.env ?? process.env;
  const platform = o.platform ?? process.platform;
  const shell = o.shell || env.SHELL || (platform === "darwin" ? "/bin/zsh" : "/bin/bash");
  const nonce = randomBytes(8).toString("hex");
  const begin = `__DUCTER_ENV_${nonce}_BEGIN__`;
  const end = `__DUCTER_ENV_${nonce}_END__`;
  // One line every POSIX shell and fish read the same way.
  const script = `printf '%s' '${begin}'; env -0; printf '%s' '${end}'`;
  const started: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === "string") started[k] = v;
  // An rc file can tell this look from a person's terminal (and skip a tmux attach, say).
  started.DUCTER_LOGIN_ENV_LOOK = "1";
  try {
    const out = await (o.run ?? realRun)([shell, "-l", "-i", "-c", script], { env: started, timeoutMs: o.timeoutMs ?? LOGIN_ENV_TIMEOUT_MS });
    return out === undefined ? undefined : parseLoginEnv(out, begin, end);
  } catch {
    return undefined;
  }
}

export interface LoginEnvWhen {
  platform?: NodeJS.Platform;
  /** Started from a terminal (stdin a TTY): its environment already is the login shell's. */
  tty?: boolean;
  uid?: number;
  env?: Record<string, string | undefined>;
  /** Test seam: inside a container. */
  container?: boolean;
}

/**
 * How this process gets the login shell's environment: "terminal" (it was started from one: its
 * own environment is the shell's), "read" (ask the shell), or "off" (Windows, root, a container,
 * DUCTER_LOGIN_ENV=0, or `bun test`).
 */
export function loginEnvMode(o: LoginEnvWhen = {}): "terminal" | "read" | "off" {
  const env = o.env ?? process.env;
  if (env.DUCTER_LOGIN_ENV === "0") return "off";
  if ((o.platform ?? process.platform) === "win32") return "off";
  if ((o.uid ?? process.getuid?.()) === 0) return "off";
  if (o.container ?? (inImage() || existsSync("/.dockerenv") || existsSync("/run/.containerenv"))) return "off";
  if (o.tty ?? Boolean(process.stdin.isTTY)) return "terminal";
  return "read";
}

let current: Record<string, string> | undefined;
let reading: Promise<LoginEnvResult> | undefined;
let options: StartLoginEnvOptions = {};

export interface LoginEnvResult {
  ok: boolean;
  /** How many names the layer holds (never which, never their values). */
  count: number;
  mode: "terminal" | "read" | "off";
}

export interface StartLoginEnvOptions extends ReadLoginEnvOptions, LoginEnvWhen {
  log?: (line: string) => void;
}

/** The layer the last read found (undefined before it lands, when off, or when it failed). */
export function currentLoginEnv(): Record<string, string> | undefined {
  return current;
}

async function load(o: StartLoginEnvOptions): Promise<LoginEnvResult> {
  const log = o.log ?? ((s: string) => console.log(s));
  const env = o.env ?? process.env;
  const testing = !o.run && !o.shell && (process.env.NODE_ENV === "test" || process.env.BUN_ENV === "test");
  const mode = testing ? "off" : loginEnvMode(o);
  if (mode === "off") return { ok: false, count: 0, mode };
  if (mode === "terminal") {
    // The terminal's own environment, taken as the person's: its names pass the allowlist too.
    const own: Record<string, string> = {};
    for (const [k, v] of Object.entries(env)) if (typeof v === "string" && fromLoginShell(k)) own[k] = v;
    current = own;
    return { ok: true, count: Object.keys(own).length, mode };
  }
  const shell = await readLoginEnv(o);
  if (!shell) {
    log(`[ducter] login shell: no environment read (failed or took over ${Math.round((o.timeoutMs ?? LOGIN_ENV_TIMEOUT_MS) / 1000)} s); tasks keep the app's`);
    return { ok: false, count: 0, mode };
  }
  current = loginLayer(shell, env);
  log(`[ducter] login shell: ${Object.keys(current).length} variables for tasks`);
  return { ok: true, count: Object.keys(current).length, mode };
}

/** Once at start, not awaited by the caller's start: tasks begun before it lands keep the app's environment. */
export function startLoginEnv(o: StartLoginEnvOptions = {}): Promise<LoginEnvResult> {
  options = o;
  reading ??= load(o).finally(() => (reading = undefined));
  return reading;
}

/** Read it again now (Settings, after the person changed their shell setup). A failed read keeps the last one. */
export function rereadLoginEnv(o: StartLoginEnvOptions = options): Promise<LoginEnvResult> {
  return startLoginEnv(o);
}

/** Tests: set or clear the layer. */
export function setLoginEnvForTest(env: Record<string, string> | undefined): void {
  current = env;
  reading = undefined;
  options = {};
}
