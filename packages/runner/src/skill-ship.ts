// D1088 (#386): a skill the person picked from the home's own skills goes whole to the computer its
// task runs on: the home packs the skill's folder (SKILL.md, its scripts and references; keys and
// the agents' own folders never, the D1021 packer's never-list), the one send to the worker carries
// it, and the worker writes it once under its own data folder by the bytes' hash and names its own
// path in the words. Nothing is written into the worker's skill folders (D17). A folder too big to go
// with a message, or a worker too old to take one, gets D798's carried text instead.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { SKILL_CARRY_MAX, shippedSkills, unshipSkills, type SkillCarry } from "@ducter/protocol/src/mentions.ts";
import { isOldOp, type WorkerLink } from "@ducter/protocol/src/internal.ts";
import { bringLook, bringPack } from "./bring-files.ts";

/** What a skill folder may weigh to go with a message by itself (larger: its text only, D798). */
export const SKILL_SHIP_LIMITS = { bytes: 8 * 1024 * 1024, files: 500 } as const;

/** Files that run (#386). */
const SCRIPT_EXT = new Set([".sh", ".bash", ".zsh", ".fish", ".py", ".js", ".mjs", ".cjs", ".ts", ".rb", ".pl", ".php", ".ps1", ".psm1", ".bat", ".cmd", ".exe", ".lua", ".go", ".jar"]);

/** What a skill's folder holds besides its SKILL.md (#386): anything that runs (a scripts/ or bin/
 *  folder, a script by its extension, an executable file), and any other file (a reference, a
 *  template). A bounded walk (three levels, 400 entries); hidden names (.DS_Store, .git) are not counted. */
export function folderHolds(dir: string): { scripts: boolean; files: boolean } {
  let seen = 0;
  let scripts = false;
  let files = false;
  const walk = (d: string, depth: number): void => {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      if ((scripts && files) || ++seen > 400) return;
      if (n === "node_modules" || n.startsWith(".")) continue;
      if (depth === 1 && n === "SKILL.md") continue;
      const p = join(d, n);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (n === "scripts" || n === "bin") scripts = true;
        else if (depth < 3) walk(p, depth + 1);
      } else if (SCRIPT_EXT.has(extname(n).toLowerCase()) || (st.mode & 0o111) !== 0) scripts = true;
      else files = true;
    }
  };
  walk(dir, 1);
  return { scripts, files };
}

/** A SKILL.md on this computer, as a task elsewhere gets it in the words (D798): its head
 *  (SKILL_CARRY_MAX) and whether its folder holds scripts or other files (not carried that way). */
export function readSkillHere(path: string): { md: string; total: number; scripts: boolean; files?: boolean } | undefined {
  try {
    const all = readFileSync(path, "utf8");
    const held = folderHolds(dirname(path));
    return { md: all.slice(0, SKILL_CARRY_MAX), total: all.length, scripts: held.scripts, ...(held.files ? { files: true } : {}) };
  } catch {
    return undefined;
  }
}

/** The folder a SKILL.md path is in, followed to where it really is (a skill manager's link). */
const realDir = (path: string): string | undefined => {
  try {
    return realpathSync(dirname(path));
  } catch {
    return undefined;
  }
};

/** Whether a SKILL.md's folder can go whole with a message: it is there, its SKILL.md is a file in it
 *  (a linked one would be left out by the packer), and it is within SKILL_SHIP_LIMITS. */
export function skillShippable(path: string): boolean {
  const dir = realDir(path);
  if (!dir) return false;
  try {
    if (!lstatSync(join(dir, "SKILL.md")).isFile()) return false;
  } catch {
    return false;
  }
  const look = bringLook(dir);
  return look.ok && look.item.kind === "dir" && look.item.bytes <= SKILL_SHIP_LIMITS.bytes && (look.item.files ?? 0) <= SKILL_SHIP_LIMITS.files;
}

/** One skill as it goes to a worker: the folder the words name (as the home wrote it) and its tar. */
export type ShippedSkill = { dir: string; data: string };

/** The home's side: a SKILL.md's folder packed (the D1021 packer: keys and agents' folders never). */
export function packSkill(path: string): ShippedSkill {
  const dir = realDir(path);
  if (!dir) throw new Error(`${path}: not there`);
  const f = bringPack(dir);
  return { dir: dirname(path), data: Buffer.from(f.bytes).toString("base64") };
}

/** The worker's side: each folder written once under `<dataDir>/skills-in/<hash>/`, by the bytes'
 *  hash (the same version again is not written twice); answers each home folder's path here. */
export function unpackSkills(dataDir: string, items: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(items)) return out;
  const root = join(dataDir, "skills-in");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  for (const it of items as { dir?: unknown; data?: unknown }[]) {
    const from = String(it?.dir ?? "");
    const bytes = Buffer.from(String(it?.data ?? ""), "base64");
    if (!from || !bytes.length) continue;
    const dest = join(root, createHash("sha256").update(bytes).digest("hex").slice(0, 16));
    if (!existsSync(dest)) {
      const tmp = mkdtempSync(join(root, ".in-"));
      try {
        writeFileSync(join(tmp, "skill.tar"), bytes, { mode: 0o600 });
        mkdirSync(join(tmp, "x"));
        // The system's own tar (bsdtar, GNU tar, Windows 10+ tar.exe) refuses names that leave the folder.
        const r = spawnSync("tar", ["-xf", join(tmp, "skill.tar"), "-C", join(tmp, "x")], { encoding: "utf8", timeout: 120_000 });
        if (r.status !== 0) throw new Error(`tar failed: ${(r.stderr || r.error?.message || "").trim().slice(0, 200)}`);
        renameSync(join(tmp, "x"), dest);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
    const top = readdirSync(dest).find((n) => !n.startsWith(".") && statSync(join(dest, n)).isDirectory());
    if (top) out[from] = join(dest, top);
  }
  return out;
}


/** D798's carried text for a folder that could not go whole. */
const asText = (path: string, from: string): SkillCarry => {
  const s = readSkillHere(path);
  return s ? { md: s.md, from, ...(s.total > s.md.length ? { total: s.total } : {}), ...(s.scripts ? { scripts: true } : {}), ...(s.files ? { files: true } : {}) } : { away: from };
};

/** The home's side of a send to a worker: the folders the words say were brought go first (one
 *  `skills_put`), and the words then name the worker's own paths. A folder that can't be packed, or
 *  a worker too old to take one, gets the carried text instead; nothing is ever left pointing at a
 *  path the worker can't read. */
export async function shipSkills(link: Pick<WorkerLink, "call">, text: string): Promise<string> {
  const said = shippedSkills(text);
  if (!said.length) return text;
  const packed: ShippedSkill[] = [];
  const failed = new Set<string>();
  for (const s of said) {
    try {
      packed.push(packSkill(s.path));
    } catch {
      failed.add(s.path);
    }
  }
  let paths: Record<string, string> = {};
  if (packed.length) {
    try {
      const r = await link.call<{ paths?: Record<string, string> }>("skills_put", { items: packed }, 120_000);
      paths = r?.paths ?? {};
    } catch (err) {
      if (!isOldOp(err)) console.warn(`[ducter] skill folders not brought: ${String((err as Error)?.message ?? err).slice(0, 200)}`);
    }
  }
  const out = unshipSkills(text, (path, from) => {
    const here = paths[dirname(path)];
    return here && !failed.has(path) ? { ship: join(here, basename(path)), from } : asText(path, from);
  });
  return out;
}

/** D1088: a session's start carries its brief in the spec (a system prompt, the first input): each
 *  of its words that say a folder was brought, shipped the same way. */
export async function shipSpec<T extends object>(link: Pick<WorkerLink, "call">, spec: T): Promise<T> {
  const out: Record<string, unknown> = { ...(spec as Record<string, unknown>) };
  for (const [k, v] of Object.entries(out)) if (typeof v === "string" && shippedSkills(v).length) out[k] = await shipSkills(link, v);
  return out as T;
}
