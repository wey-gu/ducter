// D1146 (design/carry.md): the work a task hasn't committed goes with it to another computer.
// Only committed work used to move: changes to tracked files stopped the move, and new files were
// left behind without a word.
//
//   a repository's working copy: a snapshot commit on no branch (a scratch index, so the task's own
//     index is untouched), kept on the computer it leaves under refs/ducter/carried/<task>, taken
//     across as a git bundle, and put into the working copy there as the same uncommitted changes;
//   a task's own folder (no repository): its files, without what a build makes again; a clone in it
//     is named, not taken.
//
// It goes through the person's own home between their own computers, never to origin.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Place } from "@ducter/protocol";
import { ghEnv, gitEnv } from "@ducter/protocol/src/tool-env.ts";
import { git } from "./places.ts";

/** What may cross in one frame (the socket takes 64 MB, base64 adds a third). */
export const WORK_MAX = 32 << 20;

const refOf = (taskId: string) => `refs/ducter/carried/${taskId.replace(/[^\w-]/g, "_")}`;
const treeOf = (place: Place): string | undefined => (place.kind === "repo" ? (place.worktree ?? undefined) : undefined);

/** How many files here no commit holds, new ones included. */
export async function openWork(place: Place): Promise<{ files: number }> {
  const w = treeOf(place);
  if (!w || !existsSync(w)) return { files: 0 };
  const s = await git(w, ["status", "--porcelain", "--untracked-files=all"]);
  return { files: s.ok && s.out ? s.out.split("\n").length : 0 };
}

async function gitWith(cwd: string, args: string[], env: Record<string, string>): Promise<{ ok: boolean; out: string; err: string }> {
  const p = Bun.spawn(["git", "-C", cwd, ...args], { env: { ...gitEnv(), ...env }, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { ok: code === 0, out: out.trim(), err: err.trim() };
}

/** The working copy as it is now, as a commit on no branch whose parent is the branch's own. */
async function snapshot(w: string, ref: string): Promise<{ sha: string; tree: string; head: string }> {
  const tmp = mkdtempSync(join(tmpdir(), "ducter-carry-"));
  try {
    const must = (r: { ok: boolean; out: string; err: string }, what: string) => {
      if (!r.ok) throw new Error(`${what}: ${r.err.split("\n")[0]}`);
      return r.out;
    };
    const head = must(await git(w, ["rev-parse", "HEAD"]), "no commit yet");
    const own = must(await git(w, ["rev-parse", "--path-format=absolute", "--git-path", "index"]), "no index");
    const index = join(tmp, "index");
    if (existsSync(own)) copyFileSync(own, index);
    const env = { GIT_INDEX_FILE: index, GIT_AUTHOR_NAME: "Ducter", GIT_AUTHOR_EMAIL: "ducter@localhost", GIT_COMMITTER_NAME: "Ducter", GIT_COMMITTER_EMAIL: "ducter@localhost" };
    must(await gitWith(w, ["add", "-A"], env), "couldn't read the changes");
    const tree = must(await gitWith(w, ["write-tree"], env), "couldn't save the changes");
    const sha = must(await gitWith(w, ["commit-tree", tree, "-p", head, "-m", "Unfinished work, carried by Ducter"], env), "couldn't save the changes");
    must(await git(w, ["update-ref", ref, sha]), "couldn't keep the changes");
    return { sha, tree, head };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export type WorkTaken = { none: true } | { sha: string; head: string; files: number; bundle: string } | { why: string; files: number };

/** What the branch here has past `base` (the commit origin holds), committed or not, as a bundle. */
export async function takeWork(o: { place: Place; taskId: string; base: string }): Promise<WorkTaken> {
  const w = treeOf(o.place);
  if (!w || !existsSync(w)) return { none: true };
  const { files } = await openWork(o.place);
  const head = await git(w, ["rev-parse", "HEAD"]);
  if (!files && head.out === o.base) return { none: true };
  const ref = refOf(o.taskId);
  const tmp = mkdtempSync(join(tmpdir(), "ducter-carry-"));
  try {
    const s = await snapshot(w, ref);
    const file = join(tmp, "work.bundle");
    const made = await git(w, ["bundle", "create", "-q", file, ref, `^${o.base}`]);
    if (!made.ok) return { why: made.err.split("\n")[0] || "git bundle failed", files };
    if (statSync(file).size > WORK_MAX) return { why: "too large to take along", files };
    return { sha: s.sha, head: s.head, files, bundle: readFileSync(file).toString("base64") };
  } catch (err) {
    return { why: (err as Error).message, files };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Puts it into the working copy here: the branch at the commit it had there, the rest as
 * uncommitted changes. Anything uncommitted here before is kept first, under its own ref.
 */
export async function putWork(o: { place: Place; taskId: string; sha: string; head: string; bundle: string }): Promise<{ ok: true; kept?: string } | { ok: false; why: string }> {
  const w = treeOf(o.place);
  if (!w || !existsSync(w)) return { ok: false, why: "its working copy isn't there" };
  if (![o.sha, o.head].every((x) => /^[0-9a-f]{40,64}$/.test(x))) return { ok: false, why: "not a commit" };
  const tmp = mkdtempSync(join(tmpdir(), "ducter-carry-"));
  try {
    const file = join(tmp, "work.bundle");
    writeFileSync(file, Buffer.from(o.bundle, "base64"), { mode: 0o600 });
    const ref = refOf(o.taskId);
    const run = async (args: string[]) => {
      const r = await git(w, args);
      if (!r.ok) throw new Error(r.err.split("\n")[0] || `git ${args[0]} failed`);
      return r.out;
    };
    let kept: string | undefined;
    if ((await openWork(o.place)).files) {
      kept = `${refOf(o.taskId)}-before`;
      await snapshot(w, kept);
    }
    await run(["fetch", "-q", "--no-tags", file, `+${ref}:${ref}`]);
    if ((await run(["rev-parse", ref])) !== o.sha) return { ok: false, why: "what arrived isn't what left" };
    const here = await run(["rev-parse", "HEAD"]);
    if (here !== o.head && !(await git(w, ["merge-base", "--is-ancestor", here, o.head])).ok) return { ok: false, why: "the branch here has commits of its own" };
    // Everything here is in a commit or a kept ref by now, so the working copy can become the one that left.
    await run(["add", "-A"]);
    await run(["reset", "-q", "--hard", o.head]);
    await run(["read-tree", "--reset", "-u", o.sha]);
    await run(["reset", "-q", "--mixed", o.head]);
    return { ok: true, ...(kept ? { kept } : {}) };
  } catch (err) {
    return { ok: false, why: (err as Error).message };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * The work arrived: Ducter's own working copy it left goes back to its last commit, so the task can
 * come back to it. Only when it is still exactly what was taken, which its ref keeps.
 */
export async function leftWork(o: { place: Place; taskId: string; sha: string }): Promise<boolean> {
  const w = treeOf(o.place);
  if (!w || !existsSync(w) || o.place.kind !== "repo" || w === o.place.repoPath || !(await openWork(o.place)).files) return false;
  const now = await snapshot(w, `${refOf(o.taskId)}-left`).catch(() => undefined);
  const was = await git(w, ["rev-parse", `${o.sha}^{tree}`]);
  if (!now || !was.ok || now.tree !== was.out) return false;
  return (await git(w, ["add", "-A"])).ok && (await git(w, ["reset", "-q", "--hard", "HEAD"])).ok;
}

// ---------- a task's own folder ----------

/** Made again by a build or an install, or a session's own temporary files. */
const AGAIN = ["node_modules", "target", ".venv", "venv", "__pycache__", ".next", ".turbo", ".gradle", ".cache", "tmp", ".DS_Store"];

export interface FilesLook {
  /** What in it goes along, how many files that is, and their size (counted no further than where it is surely too much). */
  names: string[];
  files: number;
  bytes: number;
  /** A clone in it stays: which, what it was a copy of, and what of it is nowhere else. */
  clones: { name: string; origin?: string; branch?: string; open: number; unpushed?: number }[];
}

export interface FilesTaken extends Pick<FilesLook, "files" | "clones"> {
  tar?: string;
  /** Not taken, and why. */
  why?: string;
}

async function tar(args: string[], cwd: string): Promise<{ ok: boolean; err: string }> {
  try {
    const p = Bun.spawn(["tar", ...args], { cwd, env: ghEnv(), stdout: "ignore", stderr: "pipe", stdin: "ignore" });
    const [err, code] = await Promise.all([new Response(p.stderr).text(), p.exited]);
    return { ok: code === 0, err: err.trim() };
  } catch (err) {
    return { ok: false, err: (err as Error).message };
  }
}

function weigh(dir: string, names: readonly string[], max: number): { bytes: number; files: number } {
  let bytes = 0, files = 0;
  const stack = names.map((n) => join(dir, n));
  while (stack.length && bytes <= max) {
    const p = stack.pop()!;
    const st = (() => {
      try {
        return statSync(p);
      } catch {
        return undefined;
      }
    })();
    if (!st) continue;
    if (!st.isDirectory()) (bytes += st.size), files++;
    else for (const n of readdirSync(p)) if (!AGAIN.includes(n)) stack.push(join(p, n));
  }
  return { bytes, files };
}

/** What is in a task's own folder, before anything is packed. */
export async function lookFiles(dir: string): Promise<FilesLook> {
  const out: FilesLook = { names: [], files: 0, bytes: 0, clones: [] };
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (AGAIN.includes(e.name) || e.isSymbolicLink()) continue;
    const at = join(dir, e.name);
    if (e.isDirectory() && existsSync(join(at, ".git"))) {
      const [origin, branch, open, ahead] = await Promise.all([git(at, ["remote", "get-url", "origin"]), git(at, ["rev-parse", "--abbrev-ref", "HEAD"]), git(at, ["status", "--porcelain"]), git(at, ["rev-list", "--count", "--branches", "HEAD", "--not", "--remotes"])]);
      // An address with a sign-in in it is never repeated.
      out.clones.push({ name: e.name, ...(origin.ok ? { origin: origin.out.replace(/\/\/[^/@]+@/, "//") } : {}), ...(branch.ok ? { branch: branch.out } : {}), open: open.ok && open.out ? open.out.split("\n").length : 0, ...(ahead.ok && Number(ahead.out) ? { unpushed: Number(ahead.out) } : {}) });
    } else out.names.push(e.name);
  }
  return { ...out, ...weigh(dir, out.names, WORK_MAX * 4) };
}

export async function takeFiles(dir: string): Promise<FilesTaken> {
  const { names, bytes, ...out } = await lookFiles(dir);
  if (!out.files) return out;
  if (bytes > WORK_MAX * 4) return { ...out, why: "too large to take along" };
  const tmp = mkdtempSync(join(tmpdir(), "ducter-carry-"));
  try {
    const file = join(tmp, "files.tgz");
    const made = await tar(["-czf", file, ...AGAIN.map((n) => `--exclude=${n}`), "--", ...names.map((n) => `./${n}`)], dir);
    if (!made.ok) return { ...out, why: made.err.split("\n")[0] || "tar failed" };
    if (statSync(file).size > WORK_MAX) return { ...out, why: "too large to take along" };
    return { ...out, tar: readFileSync(file).toString("base64") };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Unpacks them here. A file that is here already (the task was here before) gives way to the newer one. */
export async function putFiles(dir: string, data: string): Promise<{ ok: true } | { ok: false; why: string }> {
  const tmp = mkdtempSync(join(tmpdir(), "ducter-carry-"));
  try {
    const file = join(tmp, "files.tgz");
    writeFileSync(file, Buffer.from(data, "base64"), { mode: 0o600 });
    mkdirSync(dir, { recursive: true });
    const r = await tar(["-xzf", file], dir);
    return r.ok ? { ok: true } : { ok: false, why: r.err.split("\n")[0] || "tar failed" };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
