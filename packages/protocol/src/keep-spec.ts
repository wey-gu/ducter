// D829 (research/266), D831 (design/auto-as-code.md): an Auto declared in a file in a repository,
// `.ducter/auto/<name>.md` (or `auto/<name>.md`). The front matter holds its rules, the prose below
// it the person's words (`said`, which every round reads first). The file is the spec, the Log keeps
// the state: what happened, rounds, asks, hand-offs, and which blob of the file this home applied
// (`KeepBody.spec`). Nothing is written back to the repository and there is no state file.
//
// D831 (brief e): the file is open to any runtime. The first field names the format (`auto: 1`),
// Ducter's own options sit in a `ducter:` block, and every other runtime's block is skipped whole.
// Fields read as plain English (`runs-on`, `task`, `when`, `inbox`, `max-per-day`, `tells-you`,
// `never`, `accounts`); the earlier names (`keeper`, `run`, `address`, `a-day`, `speaks`,
// `limits`, `needs`, top-level `every` and `at:`) are read forever and never written by Ducter.
//
// This module is pure (the web and the home both read it): it parses and checks a file, prints one
// from a Keep's spec, and says what a new file would change and whether that widens what the Auto
// may do (D61's floor: merge rights never skip the keeper's Go). Code checks shape and ranges only;
// what the words mean is the model's (principle 21), so any change to words the rounds read counts
// as widening and waits for the keeper's Go.
//
// The front matter is a small, strict subset of YAML, read line by line: `key: value`, a quoted
// string ("…" as JSON, '…' as YAML), a flow list `[a, b]` or a block list of `- a` lines, one
// nested map (`when:`, `at:` or a runtime block) of `sub: value` lines indented two spaces, and
// `#` comments. Anything else is refused with its line, as an unknown field is: the last good
// version keeps running.

import { HELPER_DAILY, HELPER_NAME_MAX } from "./helpers.ts";
import { redactWith } from "./redact.ts";
import type { KeepChange, KeepRun } from "./keeps.ts";
import { KEEP_CAP_MAX, KEEP_CAP_MIN, KEEP_RULE_MAX, KEEP_SAID_MAX, KEEP_TITLE_MAX } from "./keeps.ts";

/** D829's schema: still read, as an alias for `auto/1` with its own meaning of `keeper`. */
export const KEEP_SPEC_V1 = "keep/1";
/** D831 (design/auto-as-code.md): the older Ducter header, `ducter: auto/1`. */
export const AUTO_SPEC_V1 = "auto/1";
/** The comment line under the old header: what a teammate who never used Ducter reads first. */
export const AUTO_SPEC_COMMENT = "# Ducter runs this on its keeper's computer. Change it by pull request; see README.md.";
/** A Ducter `runs-on` (after an optional runtime prefix): a GitHub login, optionally / a name. */
const RUNS_ON_DUCTER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\/[a-z0-9][a-z0-9-]{0,62})?$/;
/** Another runtime's `runs-on`: <owner>/<instance>, anything but whitespace and #, at most 120. */
const RUNS_ON_OTHER = /^[^\s#]+\/[^\s#]+$/;
/** Where a repository keeps its Keeps (a convention; any path the person adopts works). */
export const KEEP_SPEC_DIR = ".ducter/keeps/";
/** How often a bound Keep's file is looked at besides each wake. */
export const KEEP_SPEC_EVERY_MS = 10 * 60_000;
/** A rhythm an old file may set, in minutes: the range `keeps.change` checks. */
export const KEEP_EVERY_MIN = 5;
export const KEEP_EVERY_MAX = 7 * 24 * 60;
/** A spec file larger than this is refused unread (a Keep's file is a page, not a dataset). */
export const KEEP_SPEC_BYTES_MAX = 32 * 1024;
/** At most this many names under `accounts`. */
export const KEEP_NEEDS_MAX = 12;
/** A new `inbox`: lower-case letters, digits and dashes, never the title. */
const INBOX = /^[a-z0-9][a-z0-9-]{0,47}$/;

/** A Keep on the clock, as the file says it (RoutineTrigger "time" without a one-time date). */
export interface KeepSpecAt {
  every: "day" | "weekday" | "week" | "month" | "hours" | "minutes";
  /** The days it wakes on (0 = Sunday … 6): a day filter for hours/minutes, weekdays = [1..5]. */
  days?: number[];
  /** A monthly wake's day: 1–31, or -1 for the last day. */
  dayOfMonth?: number;
  hours?: number;
  /** A rhythm of minutes (a new `every: 30m`). */
  minutes?: number;
  /** The window a rhythm runs in; the first wake is its start and the end is inclusive. */
  window?: { from: string; to: string };
  /** A monthly wake's nth weekday (`last-fri` → n: -1, weekday: 5). */
  nth?: { n: 1 | 2 | 3 | 4 | -1; weekday: number };
  /** "09:00". For a rhythm, the first wake of the day when it was written. */
  time: string;
  /** personal (default): follows the person's zone; world: pinned to `tz`. */
  zone: "personal" | "world";
  tz?: string;
  /** Whether the file wrote `time` / `zone` (so a round-trip keeps the file as it was). */
  timeGiven?: boolean;
  zoneGiven?: boolean;
}

/** One Auto's rules and words, as a file declares them (auto/1, or an older header read as an alias). */
export interface KeepSpec {
  /** Absent: the `auto: 1` header. "auto/1": `ducter: auto/1`. "keep/1": D829's header. */
  version?: "auto/1" | "keep/1";
  /** D846: the `spec:` line, an identifier of the plain-language spec the file follows (research/279). Carried, never fetched or obeyed. */
  spec?: string;
  /** D846 `owner` (归谁): the person whose yes counts, by their Mem identity. Absent in an older file: `ownerOf` reads `runs-on`'s person. */
  owner?: string;
  /** D846 `policy` (依据): the documents that rule it, Mem Artifacts (`mem:artifact/<id>`) or files in the repository. Never a rule written in the file. */
  policy?: string[];
  /** D846 `records` (记在哪): the ledger folder it writes one record into per outcome. */
  records?: string;
  /** D846 `backup` (替补): who is asked when the owner is away; nothing widens. */
  backup?: string;
  title: string;
  /** same: one task in rounds; fresh: a fresh task each round (a routine); perItem: a task per piece of work (a helper). */
  run: KeepRun;
  /** The person's words, the prose under the front matter. */
  said: string;
  /** The runtime and person that run it (`runs-on`): `<login>`, `<login>/<name>` or `<runtime>:<owner>/<instance>`. */
  keeper?: string;
  /** A task in rounds: its rhythm in minutes. */
  every?: number;
  /** A routine's times on the clock (also a task in rounds' clock wake, read but not yet run). */
  at?: KeepSpecAt;
  /** D854: `when`'s `check`, a command code runs before each wake (no model): a round
   *  starts only when it exits 0 with something on stdout, and that output is the round's input. */
  check?: KeepSpecCheck;
  /** A watch: the fact it looks at, in words (its look itself is code the partner built; it can't change by file). */
  watches?: string;
  /** A helper: its name in Bridge, the address other agents hand work to. */
  address?: string;
  /** A helper: pieces of work it starts a day before it asks. */
  aDay?: number;
  until?: string;
  speaks?: string;
  /** Its limits in words (a task in rounds, a routine). */
  limits?: string;
  /** Who does its rounds: an agent's id, or auto (a routine). */
  agent?: string;
  /** Where its rounds run: a computer's id ("local": the keeper home), or auto (a routine). */
  where?: string;
  /** The sign-ins and keys it uses, by name only (a value is never in the file). */
  needs?: string[];
  /** The other runtimes' top-level blocks this file holds, skipped whole (for the plan). */
  others?: string[];
  /** Experiment (research/277): the keeper's corrections kept as examples, the optional
   *  `## Examples` / `## 例子` section at the end of the words. Checks, never instructions: a
   *  round never reads them; a rule change is replayed against them before it applies. */
  examples?: KeepSpecExample[];
  /** D864: read from a package, `auto/<name>/AUTO.md` with its `binding.md`: what the binding gave. */
  package?: AutoPackageInfo;
  /** D899: a one-file Auto's policy documents in the repository, path → blob, when read with them
   *  (a folder's are in `package.files`). A change in one waits for the owner's Go. */
  files?: Record<string, string>;
}

/**
 * D864 (`spec/1.md` §1): what an Auto read as a folder carries besides its fields. `owner`,
 * `records` and `policy` are the spec's own fields; `never`, `when`, `max-per-day` (the binding's
 * `per-day`) and Ducter's `agent`/`computer`/`runs-on` (the binding's `ducter:` map) are merged into
 * them. The rest is here.
 */
export interface AutoPackageInfo {
  /** The folder, `auto/<name>` (no trailing slash). */
  dir: string;
  /** Each `needs` of AUTO.md with the binding's value, in AUTO.md's order (a list as `a, b`; empty: ""). */
  values: { name: string; value: string }[];
  /** The team's people file the binding names, from the repository's root. */
  people?: string;
  /** What feeds the inbox, as the binding says it (`slack #claim (C0…)`). */
  inboxFrom?: string[];
  /** Where the shared part came from. */
  from?: string;
  /** The binding names a `ducter:` map: Ducter runs it. */
  ducter: boolean;
  /** The surface's other files (the folder's, the policy, the people file), path → blob, when read with them. */
  files?: Record<string, string>;
}

/** D854: a wake's condition, as code. The path is the repository's own (under an `auto/`
 *  folder, beside the Auto, so it is pinned with it); `timeout` in seconds when the file says one. */
export interface KeepSpecCheck {
  path: string;
  timeout?: number;
}

/** D854: a check's limits: its default and longest run, and the stdout a round reads. */
export const CHECK_TIMEOUT_DEFAULT_S = 60;
export const CHECK_TIMEOUT_MAX_S = 300;
export const CHECK_STDOUT_MAX = 64 * 1024;
/** A check's path: relative to the repository root, inside an `auto/` folder, no `..`, no spaces. */
const CHECK_PATH = /^(?!\/)(?!.*(^|\/)\.\.?(\/|$))(?:[^\s:#'"`$\\]+\/)?auto\/[^\s:#'"`$\\]+$/;

/** Experiment (research/277): one example, two lines: the situation, and what the keeper wants in it. */
export interface KeepSpecExample {
  situation: string;
  want: string;
}

/** At most this many examples in one file, each line at most this many characters. */
export const KEEP_EXAMPLES_MAX = 30;
export const KEEP_EXAMPLE_LINE_MAX = 300;
const EXAMPLES_HEAD = /^##\s+(examples|例子)\s*$/i;
const WANT_LINE = /^\s+(want|想要)\s*[:：]\s*(.*)$/i;
const CJK = /[㐀-鿿]/;
const EXAMPLES_WORDS = { zh: { head: "## 例子", want: "想要：" }, en: { head: "## Examples", want: "Want: " } } as const;

/** What a home keeps of the file a Keep is bound to (`KeepBody.spec`). */
export interface KeepSpecBinding {
  /** owner/repo on GitHub. */
  repo: string;
  /** The file's path in it (".ducter/auto/pr-babysitter.md"). */
  path: string;
  /** The blob this home applied last (the file as it stood). */
  sha: string;
  /** The commit that blob came from, when known (named in every line). */
  commit?: string;
  /** When it was bound, and last read. */
  at: string;
  readAt?: string;
  /** The file's own keeper and needs as applied (not rules a Keep has elsewhere). */
  keeper?: string;
  /** D854: the file's `when.check` as applied, pinned to the script's blob; `asked`: a newer
   *  blob of the script already put to the keeper (not asked again until it changes again). */
  check?: KeepSpecCheck & { blob?: string; asked?: string };
  /** The file's version as applied: "keep/1", "auto/1" or auto/1 (absent). */
  version?: "keep/1" | "auto/1";
  needs?: string[];
  /** D831: the fields changed in Ducter and not merged yet (design/auto-as-code.md §5.1). */
  pending?: import("./auto.ts").AutoPending;
  /** D831: why it is paused by the file, the repository or this computer's rename (not by the person). */
  pausedBy?: "file" | "repo" | "home";
  /** D831: a read failed while signed in, since when (the 24h pause counts from here). */
  unreadSince?: string;
  /** D831: the last commit status this home wrote (written only when it changes). */
  status?: { sha: string; state: string; description: string };
  /** D831: the new keeper a file names while this copy still runs (until its success status). */
  moving?: string;
  /** D831: the file's own rules when Ducter's pull request last read them (the both-changed baseline). */
  prBase?: KeepSpec;
  /** D831: the commit at which the file changed a field Ducter's pull request also carries (both changed). */
  bothChanged?: string;
  /** A newer file that widens it, waiting for the keeper's Go (one ask). */
  wait?: { sha: string; commit?: string; author?: string; decisionId: string; spec: KeepSpec };
  /** A newer file the keeper said no to: not asked again until the file changes again. */
  declined?: string;
  /** A newer file that doesn't read: the last good one keeps running (one ask per blob). */
  broken?: { sha: string; commit?: string; line?: number; error: string; decisionId?: string; /** The words are too long (D891). */ long?: { n: number; max: number } };
  /** D846, D864: the file's owner, documents, records and (a package) what its binding gave, as
   *  applied, so a later look compares the file with what runs rather than with nothing. */
  neo?: { owner?: string; policy?: string[]; records?: string; backup?: string; package?: AutoPackageInfo; /** D899: a one-file Auto's policy documents as applied, path → blob. */ files?: Record<string, string> };
}

/** The fields a file holds, by their names in the file. */
export type KeepSpecField = "ducter" | "title" | "run" | "keeper" | "every" | "at" | "check" | "watches" | "address" | "a-day" | "until" | "speaks" | "limits" | "agent" | "where" | "needs" | "said" | "owner" | "policy" | "binding" | "files";

const RUN_IN: Record<string, KeepRun> = { same: "same", fresh: "fresh", "per-item": "perItem" };
const RUN_OUT: Record<KeepRun, string> = { same: "same", fresh: "fresh", perItem: "per-item" };
const TASK_IN: Record<string, KeepRun> = { one: "same", "each-wake": "fresh", "each-item": "perItem" };
const TASK_OUT: Record<KeepRun, string> = { same: "one", fresh: "each-wake", perItem: "each-item" };
/** The fields each kind of Auto may have, besides ducter, title, run, keeper, until, speaks, needs. */
const OWN: Record<KeepRun, KeepSpecField[]> = {
  same: ["every", "at", "watches", "limits", "agent", "where"],
  fresh: ["at", "watches", "limits", "agent", "where"],
  // b's helper kinds read D829's fields; a helper also holds `never` (words) and Ducter's own agent.
  perItem: ["address", "a-day", "limits", "agent", "where"],
};
const COMMON: KeepSpecField[] = ["ducter", "title", "run", "keeper", "until", "speaks", "needs"];
/** In the order a file prints them (old headers). */
const ORDER: KeepSpecField[] = ["ducter", "title", "run", "keeper", "every", "at", "watches", "address", "a-day", "until", "speaks", "limits", "agent", "where", "needs"];
const AT_KEYS = ["every", "days", "day-of-month", "hours", "time", "zone", "tz"] as const;
const WHEN_KEYS = ["every", "on", "day", "time", "between", "zone", "check", "check-timeout"] as const;
const DUCTER_KEYS = ["agent", "computer", "where", "watches"] as const;
const AGENT = /^[a-z][a-z0-9-]{1,39}$/;
/** D846: the open format's fields above the runtime's own (owner, the documents, the ledger, the stand-in). */
const NEO_KEYS = ["spec", "owner", "policy", "records", "backup"] as const;
/** A person by their Mem identity (a login-like name, optionally the team's: mia, wey-gu, nowledge/mia). */
const PERSON = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,63})?$/;
/** A document a policy line names: a Mem Artifact, or a path in the repository (no spaces, no ..). */
const POLICY_DOC = /^(mem:artifact\/[A-Za-z0-9_-]{1,80}|mem:[A-Za-z0-9_-]{1,80}@[A-Za-z0-9._-]{1,40}|(?!.*\.\.)(?!\/)[^\s:]{1,200})$/;
export const KEEP_POLICY_MAX = 8;
const NEED = /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BLOCK_NAME = /^[a-z][a-z0-9-]{1,31}$/;
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export type KeepSpecRead = { ok: true; spec: KeepSpec } | { ok: false; error: string; line?: number; /** D891: the words are too long: how long, and the most. */ long?: { n: number; max: number } };

class Bad extends Error {
  constructor(
    message: string,
    readonly line?: number,
    /** D864: the line is binding.md's, not AUTO.md's. */
    readonly file?: "binding.md",
    /** D891: the words are too long (said in the person's words by whoever shows it). */
    readonly long?: { n: number; max: number },
  ) {
    super(message);
  }
}

/**
 * Experiment (research/277): the words split from their `## Examples` (or `## 例子`) section, which,
 * when present, is the last part of the file. Each example is a `- ` line (the situation) and an
 * indented `Want:` / `想要：` line under it. `first` is the 1-based line of the words' first line
 * in the file, so a refusal names the file's own line.
 */
export function splitExamples(body: string, first = 1): { said: string; examples: KeepSpecExample[] } {
  const lines = body.split("\n");
  const head = lines.findIndex((l) => EXAMPLES_HEAD.test(l.trim()));
  if (head < 0) return { said: body.trim(), examples: [] };
  const examples: KeepSpecExample[] = [];
  let cur: { situation: string; want?: string; line: number } | undefined;
  const close = () => {
    if (!cur) return;
    if (!cur.want) throw new Bad("an example is a - line (the situation) and a Want: line under it", cur.line);
    examples.push({ situation: cur.situation, want: cur.want });
    cur = undefined;
  };
  for (let i = head + 1; i < lines.length; i++) {
    const l = lines[i]!;
    const n = first + i;
    if (!l.trim()) continue;
    const item = /^[-*]\s+(.*)$/.exec(l);
    const want = WANT_LINE.exec(l);
    if (item) {
      close();
      cur = { situation: item[1]!.trim(), line: n };
    } else if (want && cur && !cur.want) cur.want = want[2]!.trim();
    else if (cur && /^\s+/.test(l)) {
      if (cur.want) cur.want = `${cur.want} ${l.trim()}`;
      else cur.situation = `${cur.situation} ${l.trim()}`;
    } else throw new Bad("under Examples, each example is a - line and a Want: line; nothing else follows them", n);
    if (cur && (chars(cur.situation) > KEEP_EXAMPLE_LINE_MAX || chars(cur.want ?? "") > KEEP_EXAMPLE_LINE_MAX)) throw new Bad(`an example's line is at most ${KEEP_EXAMPLE_LINE_MAX} characters`, n);
  }
  close();
  if (examples.length > KEEP_EXAMPLES_MAX) throw new Bad(`at most ${KEEP_EXAMPLES_MAX} examples`, first + head);
  return { said: lines.slice(0, head).join("\n").trim(), examples };
}

/** Experiment (research/277): the examples as the file's last section, in the language of the words. */
export function examplesSection(examples: KeepSpecExample[], said = ""): string[] {
  if (!examples.length) return [];
  // The section is written in the file's own language (the words or its examples hold Han), a fact of the file.
  const w = EXAMPLES_WORDS[CJK.test(said) || examples.some((e) => CJK.test(e.situation + e.want)) ? "zh" : "en"];
  const out = ["", w.head, ""];
  for (const e of examples) out.push(`- ${e.situation.trim()}`, `  ${w.want}${e.want.trim()}`);
  return out;
}

type Scalar = { s: string; quoted: boolean };
type Value = { line: number; scalar?: Scalar; list?: Scalar[]; map?: Map<string, { line: number; scalar?: Scalar; list?: Scalar[] }>; blockList?: boolean };

/** A value's comment cut off: ` #…` outside quotes. */
function uncomment(v: string): string {
  let q: string | undefined;
  for (let i = 0; i < v.length; i++) {
    const c = v[i]!;
    if (q) {
      if (c === "\\" && q === '"') i++;
      else if (c === q) q = undefined;
    } else if (c === '"' || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(v[i - 1]!))) return v.slice(0, i).trimEnd();
  }
  return v.trimEnd();
}

function scalar(raw: string, line: number): Scalar {
  const v = raw.trim();
  if (v.startsWith('"')) {
    try {
      const s = JSON.parse(v);
      if (typeof s !== "string") throw new Error();
      return { s, quoted: true };
    } catch {
      throw new Bad("a quoted value isn't closed, or has a bad escape", line);
    }
  }
  if (v.startsWith("'")) {
    if (v.length < 2 || !v.endsWith("'") || v.slice(1, -1).replace(/''/g, "").includes("'")) throw new Bad("a quoted value isn't closed", line);
    return { s: v.slice(1, -1).replace(/''/g, "'"), quoted: true };
  }
  if (/^[&*!|>%@`{]/.test(v)) throw new Bad("this file takes plain values, quoted values and lists only", line);
  return { s: v, quoted: false };
}

function flowList(v: string, line: number): Scalar[] {
  const inner = v.slice(1, -1);
  const out: Scalar[] = [];
  let cur = "";
  let q: string | undefined;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]!;
    if (q) {
      cur += c;
      if (c === "\\" && q === '"') cur += inner[++i] ?? "";
      else if (c === q) q = undefined;
    } else if (c === '"' || c === "'") (q = c), (cur += c);
    else if (c === ",") out.push(scalar(cur, line)), (cur = "");
    else if (c === "[" || c === "]") throw new Bad("a list inside a list isn't something this file has", line);
    else cur += c;
  }
  if (q) throw new Bad("a quoted value isn't closed", line);
  if (cur.trim()) out.push(scalar(cur, line));
  else if (out.length) throw new Bad("a list ends with a comma", line);
  return out;
}

function valueOf(raw: string, line: number): { scalar?: Scalar; list?: Scalar[] } {
  const v = raw.trim();
  if (v.startsWith("[")) {
    if (!v.endsWith("]")) throw new Bad("a list isn't closed with ]", line);
    return { list: flowList(v, line) };
  }
  return { scalar: scalar(v, line) };
}

/** The front matter's lines into fields: strict, every line accounted for. */
function readFront(lines: string[], first: number, o: { flowMaps?: boolean } = {}): Map<string, Value> {
  const out = new Map<string, Value>();
  // D864: a binding may write a runtime's map on one line, `ducter: {computer: hel, agent: codex}`.
  const flow = new Map<number, Map<string, { line: number; scalar?: Scalar; list?: Scalar[] }>>();
  if (o.flowMaps)
    lines.forEach((raw, i) => {
      const m = /^([A-Za-z][A-Za-z0-9-]*):\s+\{(.*)\}\s*$/.exec(uncomment(raw));
      if (!m) return;
      const map = new Map<string, { line: number; scalar?: Scalar; list?: Scalar[] }>();
      const n = first + i;
      for (const part of m[2]!.split(",").map((x) => x.trim()).filter(Boolean)) {
        const kv = /^([A-Za-z][A-Za-z0-9-]*):\s+(.+)$/.exec(part);
        if (!kv) throw new Bad("a map on one line is {name: value, name: value}", n);
        if (map.has(kv[1]!)) throw new Bad(`${kv[1]} is said twice`, n);
        map.set(kv[1]!, { line: n, ...valueOf(kv[2]!, n) });
      }
      flow.set(i, map);
    });
  let open: { key: string; v: Value; sub?: { key: string } } | undefined;
  for (let i = 0; i < lines.length; i++) {
    const n = first + i;
    const raw = lines[i]!;
    if (/\t/.test(raw.replace(/("([^"\\]|\\.)*"|'[^']*')/g, ""))) throw new Bad("a tab: indent with spaces", n);
    const text = uncomment(raw);
    if (!text.trim()) continue;
    const indent = text.length - text.trimStart().length;
    const body = text.trim();
    if (indent === 0) {
      const m = /^([A-Za-z][A-Za-z0-9-]*):(?:\s+(.*))?$/.exec(body);
      if (!m) throw new Bad("each line is `name: value`", n);
      const key = m[1]!;
      if (out.has(key)) throw new Bad(`${key} is said twice`, n);
      if (flow.has(i)) {
        out.set(key, { line: n, map: flow.get(i)! });
        open = undefined;
        continue;
      }
      const rest = (m[2] ?? "").trim();
      const v: Value = { line: n, ...(rest ? valueOf(rest, n) : {}) };
      out.set(key, v);
      open = rest ? undefined : { key, v };
      continue;
    }
    if (!open) throw new Bad("this line is indented under nothing", n);
    if (body.startsWith("- ") || body === "-") {
      if (open.v.map) throw new Bad("a list item inside a map", n);
      const item = body.slice(1).trim();
      if (!item) throw new Bad("an empty list item", n);
      if (/^[A-Za-z][A-Za-z0-9-]*:(\s|$)/.test(item)) throw new Bad("a list item is one value, not a map", n);
      open.v.blockList = true;
      (open.v.list ??= []).push(scalar(item, n));
      continue;
    }
    if (indent !== 2) throw new Bad("a nested line is indented two spaces", n);
    if (open.v.list) throw new Bad("a map line inside a list", n);
    const m = /^([A-Za-z][A-Za-z0-9-]*):\s+(.+)$/.exec(body);
    if (!m) throw new Bad("each nested line is `name: value`", n);
    const map = (open.v.map ??= new Map());
    if (map.has(m[1]!)) throw new Bad(`${m[1]} is said twice`, n);
    map.set(m[1]!, { line: n, ...valueOf(m[2]!, n) });
  }
  return out;
}

const chars = (s: string) => [...s].length;
const oneLine = (s: string) => !/[\p{Cc}\p{Cf}]/u.test(s.replace(/‍/g, ""));
const validZone = (tz: string) => {
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** A field's name as a refusal says it: the new one, plus the old one the file used. */
const named = (key: string, name: string) => (key === name ? name : `${name} (written ${key} here)`);

const isBlock = (v: Value) => !v.scalar && !v.list;

/**
 * D829: a file read and checked whole. Unknown fields, a field this kind of Auto doesn't have, a
 * value out of the ranges `keeps.change` checks, and anything shaped like a secret are refused
 * with their line; nothing in a refused file applies.
 */
/**
 * D846: whose yes counts. `owner` when the file says it; an older file falls back to `runs-on`'s
 * person (`wey-gu`, `wey-gu/night` and `ai-now:wey-gu/agent` are all wey-gu's).
 */
export function ownerOf(s: Pick<KeepSpec, "owner" | "keeper">): string | undefined {
  if (s.owner) return s.owner;
  if (!s.keeper) return undefined;
  const rest = s.keeper.replace(/^[a-z][a-z0-9-]{1,31}:/, "");
  return rest.split("/")[0] || undefined;
}

export function parseKeepSpec(text: string): KeepSpecRead {
  try {
    return { ok: true, spec: readSpec(text) };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, error: e.message, ...(e.line ? { line: e.line } : {}), ...(e.long ? { long: e.long } : {}) };
    throw e;
  }
}

// ---------- D864: an Auto as one folder ----------

/** The binding's lines are numbered from here inside the merged fields, so a refusal names its file. */
const BIND_LINE = 1_000_000;
/** The binding's own keys (spec/1.md §1.2); every other key is a `needs` name or another runtime's map. */
const BINDING_KEYS = ["owner", "records", "people", "zone", "inbox-from", "policy", "when", "never", "per-day", "from", "backup", "ducter"] as const;
/** Keys an AUTO.md never holds: they are this team's, and the folder is shared as it is. */
const NOT_IN_AUTO: Record<string, string> = {
  owner: "owner belongs in binding.md, so the folder can be shared as it is",
  records: "records belongs in binding.md, so the folder can be shared as it is",
  people: "people belongs in binding.md, so the folder can be shared as it is",
  "runs-on": "runs-on goes in binding.md's ducter: map",
  keeper: "runs-on goes in binding.md's ducter: map",
  ducter: "ducter: goes in binding.md, as this team's map",
  agent: "agent goes in binding.md's ducter: map",
  computer: "computer goes in binding.md's ducter: map",
  where: "computer goes in binding.md's ducter: map",
  watches: "watches goes in binding.md's ducter: map",
  "max-per-day": "per-day goes in binding.md",
  "a-day": "per-day goes in binding.md",
  "per-day": "per-day goes in binding.md",
  "inbox-from": "inbox-from goes in binding.md",
  zone: "zone goes in binding.md, or under when",
  backup: "backup goes in binding.md",
  from: "from goes in binding.md",
  accounts: "write each sign-in under needs, as name: what it may do",
  address: "inbox is its name in Bridge: inbox: <name>",
};
/** The three fixed lines under an AUTO.md's front matter (and the one-file form's first two). */
const FIXED_LINE = /^(Only the owner named in binding\.md\b|Only \S+'s yes makes this do more\.|To use it yourself: copy this folder|Kept with the neo-corp-auto skill)/;
/** The one line the round's words take the binding's values under (never written to AUTO.md). */
export const AUTO_BINDING_HEAD = "This team's values, from binding.md:";
const LOGIN = /^[A-Za-z0-9._@-]{1,64}$/;

/** D864: `auto/<name>/AUTO.md` (also under `.ducter/auto/`): an Auto that is a folder. */
export function isAutoPackagePath(path: string): boolean {
  return /(^|\/)auto\/[A-Za-z0-9_-][A-Za-z0-9._-]*\/AUTO\.md$/.test(path);
}
/** The folder of a package's AUTO.md (`auto/expense-check`). */
export const autoPackageDir = (path: string) => path.replace(/\/AUTO\.md$/, "");
/** The binding beside a package's AUTO.md. */
export const autoBindingPath = (path: string) => `${autoPackageDir(path)}/binding.md`;

/** A path the binding names, from the repository's root: `/rules/x.md` and `rules/x.md` alike; never `.` or `..`. */
function rootPath(v: string, what: string, line: number): string {
  const p = v.replace(/^\/+/, "");
  if (!p || p.split("/").some((x) => x === "." || x === ".." || x === "") || /[\s\p{Cc}]/u.test(p)) throw new Bad(`${what} is a path from the repository's root, like /${what === "people" ? "people.md" : "rules/x.md"}`, line, "binding.md");
  return p;
}
/** A file AUTO.md names: the folder's own (`policy.md`, `check.sh`), never outside it. */
function ownPath(dir: string, v: string, what: string, line: number): string {
  const p = v.replace(/^\.\/+/, "");
  if (!p || p.startsWith("/") || p.split("/").some((x) => x === "." || x === ".." || x === "") || /[\s\p{Cc}:]/u.test(p)) throw new Bad(`${what} is a file in this folder, like ${what === "policy" ? "policy.md" : "check.sh"}`, line);
  return `${dir}/${p}`;
}

/** The paths a binding names outside its folder (its policy and its people file), for a reader that pins them. */
export function autoBindingPaths(bindingText: string): { policy?: string; people?: string } {
  try {
    const { f } = readParts(bindingText, { flowMaps: true });
    const one = (k: string) => (f.get(k)?.scalar?.s.trim() || undefined);
    const policy = one("policy");
    const people = one("people");
    return { ...(policy && !policy.startsWith("mem:") ? { policy: policy.replace(/^\/+/, "") } : {}), ...(people ? { people: people.replace(/^\/+/, "") } : {}) };
  } catch {
    return {};
  }
}

/** The words a round reads, the binding's values said once under them (D864). */
function bindingBlock(s: { owner?: string; records?: string; policy?: string[] }, pkg: AutoPackageInfo): string {
  const out = [AUTO_BINDING_HEAD];
  if (s.owner) out.push(`- owner: ${s.owner}`);
  if (s.records) out.push(`- records: ${s.records}`);
  if (s.policy?.length) out.push(`- policy: ${s.policy.join(", ")}`);
  if (pkg.people) out.push(`- people: ${pkg.people}`);
  for (const v of pkg.values) out.push(`- {${v.name}}: ${v.value || "nobody yet"}`);
  return out.join("\n");
}

/** A package's own words: the round's words without the binding's block. */
export function autoPackageWords(said: string): string {
  const at = said.indexOf(`\n\n${AUTO_BINDING_HEAD}`);
  return (at >= 0 ? said.slice(0, at) : said.startsWith(AUTO_BINDING_HEAD) ? "" : said).trim();
}

/** The binding's values as one comparable list (`records: x`, `{approver}: lin`, `inbox-from: …`). */
export function autoBindingItems(s: KeepSpec): string[] {
  const p = s.package;
  // A one-file Auto's records are the same value a binding gives: moving it to a folder is no change there.
  if (!p) return s.records ? [`records: ${s.records}`] : [];
  return [
    ...(s.records ? [`records: ${s.records}`] : []),
    ...(p.people ? [`people: ${p.people}`] : []),
    ...p.values.map((v) => `${v.name}: ${v.value || "—"}`),
    ...(p.inboxFrom ?? []).map((x) => `inbox-from: ${x}`),
  ];
}

/**
 * The surface's files that differ between two reads of it (both read with their files): a folder's
 * (D864), or the policy documents a one-file Auto names (D899). A one-file Auto applied before it
 * was read with its documents has nothing to compare: what it reads now is where it starts.
 */
export function autoFilesChanged(a: KeepSpec, b: KeepSpec): string[] {
  const fb = b.package?.files ?? (b.package ? undefined : b.files);
  if (!fb) return [];
  const fa0 = a.package?.files ?? a.files;
  if (!b.package && !fa0) return [];
  const fa = fa0 ?? {};
  const dir = b.package?.dir;
  const out: string[] = [];
  for (const p of [...new Set([...Object.keys(fa), ...Object.keys(fb)])].sort()) if (fa[p] !== fb[p]) out.push(dir && p.startsWith(`${dir}/`) ? p.slice(dir.length + 1) : p);
  return out;
}

/**
 * D899: the policy documents a one-file Auto names that are files in its repository (never a Mem
 * Artifact, a link or a path out of the repository), from the repository's root. Only these are
 * read with it: the check that pins a folder's policy, never any other file.
 */
export function autoPolicyPaths(spec: Pick<KeepSpec, "policy">): string[] {
  const out: string[] = [];
  for (const raw of spec.policy ?? []) {
    const v = raw.trim();
    if (!v || v.startsWith("mem:") || /^[a-z][a-z0-9+.-]*:/i.test(v)) continue;
    const p = v.replace(/^\/+/, "");
    if (!p || p.split("/").some((x) => x === "." || x === ".." || x === "") || /[\s\p{Cc}]/u.test(p)) continue;
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

/**
 * D864 (`spec/1.md` §1): an Auto read as a folder: AUTO.md (shared as it is) and the team's
 * binding.md beside it, as one spec. AUTO.md names only its folder's files; the binding gives the
 * owner, where records go, each `needs`, the people file, what feeds the inbox, a replacing
 * `policy` or `when`, added `never`, `per-day` and Ducter's `ducter:` map (agent, computer,
 * runs-on: default the owner's own Ducter). A folder without a binding is not installed here.
 * `files` is the surface the reader saw besides the two (the folder's other files, the policy and
 * the people file, path → blob): a change in it waits for the keeper's Go.
 */
export function parseAutoPackage(path: string, autoText: string, bindingText: string | null, files?: Record<string, string>): KeepSpecRead {
  try {
    return { ok: true, spec: readPackage(path, autoText, bindingText, files) };
  } catch (e) {
    if (!(e instanceof Bad)) throw e;
    const inBinding = e.file === "binding.md" || (e.line ?? 0) >= BIND_LINE;
    if (!inBinding) return { ok: false, error: e.message, ...(e.line ? { line: e.line } : {}), ...(e.long ? { long: e.long } : {}) };
    const line = e.line && e.line >= BIND_LINE ? e.line - BIND_LINE : e.line;
    return { ok: false, error: `binding.md${line ? ` line ${line}` : ""}: ${e.message}` };
  }
}

function readPackage(path: string, autoText: string, bindingText: string | null, files?: Record<string, string>): KeepSpec {
  if (!isAutoPackagePath(path)) throw new Bad("a folder's Auto is auto/<name>/AUTO.md");
  const dir = autoPackageDir(path);
  const a = readParts(autoText);
  const firstKey = [...a.f.keys()][0];
  if (firstKey !== "auto") throw new Bad("the first field is the format: auto: 1", a.f.get(firstKey ?? "")?.line ?? 2);
  for (const [k, v] of a.f) if (NOT_IN_AUTO[k]) throw new Bad(NOT_IN_AUTO[k]!, v.line);
  const needsV = a.f.get("needs");
  if (needsV && !needsV.map) throw new Bad("needs is one `name: what it is` line each, indented two spaces", needsV.line);
  const needs = [...(needsV?.map ?? new Map())].map(([name, v]) => ({ name, line: v.line, what: v.scalar?.s.trim() ?? "" }));
  for (const n of needs) if (!n.what) throw new Bad(`needs: ${n.name} says what it is, as one question an installer can ask`, n.line);
  if (bindingText === null) throw new Bad(`${dir} is not installed here: no binding.md beside AUTO.md (its owner writes one when installing)`);

  let b: ReturnType<typeof readParts>;
  try {
    b = readParts(bindingText, { flowMaps: true });
  } catch (e) {
    if (e instanceof Bad) throw new Bad(e.message, e.line, "binding.md");
    throw e;
  }
  // The binding's lines, renumbered so a refusal from the merged fields still names binding.md.
  const bf = new Map<string, Value>();
  const shift = <T extends { line: number }>(v: T): T => ({ ...v, line: v.line + BIND_LINE });
  for (const [k, v] of b.f) bf.set(k, { ...shift(v), ...(v.map ? { map: new Map([...v.map].map(([mk, mv]) => [mk, shift(mv)])) } : {}) });
  const bad = (msg: string, v?: { line: number }) => new Bad(msg, v ? v.line - BIND_LINE : undefined, "binding.md");
  const others: string[] = [];
  for (const [k, v] of bf) {
    if ((BINDING_KEYS as readonly string[]).includes(k) || needs.some((n) => n.name === k)) continue;
    if (v.map && BLOCK_NAME.test(k)) {
      others.push(k);
      continue;
    }
    throw bad(`${k} isn't one of AUTO.md's needs or a key of binding.md`, v);
  }
  const one = (k: string): { s: string; line: number } | undefined => {
    const v = bf.get(k);
    if (!v) return undefined;
    if (!v.scalar || !v.scalar.s.trim()) throw bad(`${k} is one value on one line`, v);
    return { s: v.scalar.s.trim(), line: v.line };
  };
  const owner = one("owner");
  if (!owner) throw bad("owner is the login of the one person who answers for it, like wey-gu");
  if (!LOGIN.test(owner.s)) throw bad("owner is a login (letters, digits, . _ @ -), never a display name", owner);
  const records = one("records");
  let recordsV: string | undefined;
  if (records) {
    recordsV = records.s.startsWith("mem:") ? records.s : rootPath(records.s, "records", records.line - BIND_LINE);
    if (!recordsV.startsWith("mem:") && (recordsV.toLowerCase() === dir.toLowerCase() || recordsV.toLowerCase().startsWith(`${dir.toLowerCase()}/`))) throw bad("records go outside the Auto's folder (every record would change what the owner pinned)", records);
  }
  const people = one("people");
  const peopleV = people ? rootPath(people.s, "people", people.line - BIND_LINE) : undefined;
  const zone = one("zone");
  if (zone && !validZone(zone.s)) throw bad("zone is the owner's time zone, like Asia/Shanghai", zone);
  const from = one("from");
  const listOf = (k: string): string[] | undefined => {
    const v = bf.get(k);
    if (!v) return undefined;
    if (v.map) throw bad(`${k} is a value or a list`, v);
    return (v.list ?? (v.scalar ? [v.scalar] : [])).map((x) => x.s.trim()).filter(Boolean);
  };
  const inboxFrom = listOf("inbox-from");
  const values = needs.map((n) => {
    const v = bf.get(n.name);
    if (!v) throw bad(`binding.md gives no value for ${n.name} (AUTO.md needs it: ${n.what})`);
    if (v.map) throw bad(`${n.name} is a value or a list`, v);
    return { name: n.name, value: (v.list ?? (v.scalar ? [v.scalar] : [])).map((x) => x.s.trim()).filter(Boolean).join(", ") };
  });

  // The merged fields: AUTO.md's, the binding's in place of what it replaces, Ducter's map last.
  const m = new Map<string, Value>();
  for (const [k, v] of a.f) {
    if (k === "needs" || k === "policy" || k === "when" || k === "never") continue;
    m.set(k, v);
  }
  // policy: the binding's own document in place of the starter (from the root, or mem:), else the folder's.
  const bp = one("policy");
  const ap = a.f.get("policy");
  if (ap && !ap.scalar) throw new Bad("policy is one file in this folder, like policy.md", ap.line);
  const policy = bp ? (bp.s.startsWith("mem:") ? bp.s : rootPath(bp.s, "policy", bp.line - BIND_LINE)) : ap ? (ap.scalar!.s.trim().startsWith("mem:") ? ap.scalar!.s.trim() : ownPath(dir, ap.scalar!.s.trim(), "policy", ap.line)) : undefined;
  if (policy) m.set("policy", { line: (bp ?? ap)!.line, scalar: { s: policy, quoted: false } });
  // when: the binding's own wake in place of AUTO.md's; its check is always a file in the folder.
  const wv = bf.get("when") ?? a.f.get("when");
  if (wv) {
    if (!wv.map) throw (wv === bf.get("when") ? bad("when is a few lines under it: every, on, time and the rest", wv) : new Bad("when is a few lines under it: every, on, time and the rest", wv.line));
    const map = new Map(wv.map);
    const c = map.get("check");
    if (c?.scalar) {
      const own = wv === bf.get("when") ? ownPath(dir, c.scalar.s.trim(), "check", c.line) : ownPath(dir, c.scalar.s.trim(), "check", c.line);
      map.set("check", { ...c, scalar: { s: own, quoted: false } });
    }
    if (zone && !map.has("zone")) map.set("zone", { line: zone.line, scalar: { s: zone.s, quoted: false } });
    m.set("when", { ...wv, map });
  }
  // never: AUTO.md's, and what the binding adds (it never removes).
  const an = a.f.get("never");
  const bn = bf.get("never");
  if (an || bn) {
    const items = [...(an ? (an.list ?? (an.scalar ? [an.scalar] : [])) : []), ...(bn ? (bn.list ?? (bn.scalar ? [bn.scalar] : [])) : [])];
    m.set("never", { line: (an ?? bn)!.line, list: items, blockList: true });
  }
  if (needs.length) m.set("needs", { line: needsV!.line, list: needs.map((n) => ({ s: n.name, quoted: false })) });
  m.set("owner", { line: owner.line, scalar: { s: owner.s, quoted: false } });
  if (recordsV) m.set("records", { line: records!.line, scalar: { s: recordsV, quoted: false } });
  const backup = bf.get("backup");
  if (backup) m.set("backup", backup);
  const perDay = bf.get("per-day");
  if (perDay) {
    if (!a.f.has("inbox")) throw bad("per-day is for an Auto with an inbox", perDay);
    m.set("max-per-day", perDay);
  }
  for (const k of others) m.set(k, bf.get(k)!);
  const dv = bf.get("ducter");
  if (dv) {
    if (!dv.map) throw bad("ducter is a map: {computer: hel, agent: codex}", dv);
    const dm = new Map(dv.map);
    const runsOn = dm.get("runs-on");
    dm.delete("runs-on");
    if (dm.size) m.set("ducter", { ...dv, map: dm });
    const keeper = runsOn?.scalar?.s.trim() ?? owner.s;
    m.set("runs-on", { line: (runsOn ?? owner).line, scalar: { s: keeper, quoted: false } });
  }

  // The words: the instructions without the fixed lines, then the binding's values.
  const body = a.said.split("\n");
  let i = 0;
  while (i < body.length && (!body[i]!.trim() || FIXED_LINE.test(body[i]!.trim()))) i++;
  const words = body.slice(i).join("\n").trim();
  if (!words) throw new Bad("the instructions under the fixed lines are what every round hears first: they can't be empty");
  const pkg: AutoPackageInfo = { dir, values, ...(peopleV ? { people: peopleV } : {}), ...(inboxFrom?.length ? { inboxFrom } : {}), ...(from ? { from: from.s } : {}), ducter: !!dv, ...(files ? { files: { ...files } } : {}) };
  const said = `${words}\n\n${bindingBlock({ owner: owner.s, ...(recordsV ? { records: recordsV } : {}), ...(policy ? { policy: [policy] } : {}) }, pkg)}`;
  const spec = specFrom(m, said, a.examples, a.end, { saidMax: `the instructions and binding.md's values together are at most ${KEEP_SAID_MAX} characters` });
  spec.package = pkg;
  return spec;
}

/** D864: one reader for both forms: a folder's AUTO.md with its binding, or one file. */
export function parseAutoFile(path: string, text: string, binding?: string | null, files?: Record<string, string>): KeepSpecRead {
  if (isAutoPackagePath(path)) return parseAutoPackage(path, text, binding ?? null, files);
  const r = parseKeepSpec(text);
  // D899: the policy documents it was read with ride on its spec, as a folder's files ride on its package.
  if (r.ok && files && Object.keys(files).length) r.spec.files = { ...files };
  return r;
}

/** Which of a field's two names the file used, refusing one that names both. */
function oneName(f: Map<string, Value>, a: string, b: string, name: string): { key: string; v: Value } | undefined {
  const va = f.get(a);
  const vb = f.get(b);
  if (va && vb) throw new Bad(`${name} and ${a === name ? b : a} are the same field: keep one`, Math.max(va.line, vb.line));
  if (va) return { key: a, v: va };
  if (vb) return { key: b, v: vb };
  return undefined;
}

/** A file's front matter read into fields, its words and its examples (the parts every form shares). */
function readParts(text0: string, o: { flowMaps?: boolean } = {}): { f: Map<string, Value>; said: string; examples: KeepSpecExample[]; end: number } {
  if (new TextEncoder().encode(text0).length > KEEP_SPEC_BYTES_MAX) throw new Bad(`the file is over ${KEEP_SPEC_BYTES_MAX / 1024} KB`);
  const text = text0.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  if (lines[0]?.trim() !== "---") throw new Bad("the file starts with a --- line, then its rules", 1);
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (end < 0) throw new Bad("the rules end with a --- line, then the words");
  // Never a key in the file, anywhere: a secret is named under accounts, its value stays on the home.
  for (let i = 0; i < lines.length; i++) if (redactWith(lines[i]!, () => "", { strict: true }) !== lines[i]) throw new Bad("this line looks like a secret: name it under accounts and keep its value on the home", i + 1);
  const f = readFront(lines.slice(1, end), 2, o);
  // Experiment (research/277): an `## Examples` section at the end is checks, not words a round reads.
  const { said, examples } = splitExamples(lines.slice(end + 1).join("\n"), end + 2);
  return { f, said, examples, end };
}

function readSpec(text0: string): KeepSpec {
  const { f, said, examples, end } = readParts(text0);
  return specFrom(f, said, examples, end);
}

/** The fields, words and examples of one Auto as one spec: every check the file's form has. */
function specFrom(f: Map<string, Value>, said: string, examples: KeepSpecExample[], end: number, o: { saidMax?: string } = {}): KeepSpec {
  // The first field is the format: `auto: 1` (D831's open file), or an older header read forever.
  const keys = [...f.keys()];
  const firstKey = keys[0];
  if (!firstKey) throw new Bad("the first field is the format: auto: 1", 2);
  const first = f.get(firstKey)!;
  if (firstKey !== "auto" && firstKey !== "ducter") throw new Bad("the first field is the format: auto: 1", first.line);
  let version: KeepSpec["version"];
  if (firstKey === "auto") {
    if (first.scalar?.s !== "1") throw new Bad("auto: 1 is the version this Ducter reads", first.line);
    version = undefined;
  } else {
    const v = first.scalar?.s;
    if (v !== AUTO_SPEC_V1 && v !== KEEP_SPEC_V1) throw new Bad(`ducter: ${AUTO_SPEC_V1} or ${KEEP_SPEC_V1} is the first field`, first.line);
    version = v;
  }
  const newFormat = version === undefined;
  const headerLine = first.line;

  // The names, new or earlier: one field may not be named both ways.
  const runName = oneName(f, "task", "run", "task");
  const keeperName = oneName(f, "runs-on", "keeper", "runs-on");
  const inboxName = oneName(f, "inbox", "address", "inbox");
  const capName = oneName(f, "max-per-day", "a-day", "max-per-day");
  const speaksName = oneName(f, "tells-you", "speaks", "tells-you");
  const limitsName = oneName(f, "never", "limits", "never");
  const needsName = oneName(f, "accounts", "needs", "accounts");
  const whenName = oneName(f, "when", "every", "when");
  const atAndWhen = f.get("at") && f.get("when") ? "when" : undefined;
  if (atAndWhen) throw new Bad(`when and at are the same field: keep one`, f.get("at")!.line);
  if (f.get("at") && f.get("every")) throw new Bad(`when and at are the same field: keep one`, f.get("every")!.line);
  const whereName = oneName(f, "computer", "where", "computer");
  if (newFormat && (f.has("agent") || f.has("computer") || f.has("where") || f.has("watches"))) {
    const k = f.has("agent") ? "agent" : f.has("computer") ? "computer" : f.has("where") ? "where" : "watches";
    throw new Bad(`${k} goes under ducter:`, f.get(k)!.line);
  }
  // Ducter's own block, and every other runtime's block skipped whole.
  const ducterBlock = newFormat ? f.get("ducter") : undefined;
  if (ducterBlock && (ducterBlock.scalar || ducterBlock.list)) throw new Bad("ducter is a block: agent, computer and watches go under it", ducterBlock.line);
  const ducterSub = ducterBlock?.map;
  if (ducterSub) for (const [k, v] of ducterSub) if (!(DUCTER_KEYS as readonly string[]).includes(k)) throw new Bad(`${k} isn't part of ducter`, v.line);

  // Which top-level keys this file may have: the fields, its kind's own, and other runtimes' blocks.
  const known = new Set<string>([
    ...COMMON,
    "task",
    "run",
    "runs-on",
    "keeper",
    "when",
    "every",
    "at",
    "inbox",
    "address",
    "max-per-day",
    "a-day",
    "tells-you",
    "speaks",
    "never",
    "limits",
    "accounts",
    "needs",
    ...(newFormat ? ["ducter", ...NEO_KEYS] : ["agent", "computer", "where", "watches"]),
  ]);
  const others: string[] = [];
  for (const [k, v] of f) {
    if (k === firstKey) continue;
    if (known.has(k)) continue;
    if (isBlock(v) && BLOCK_NAME.test(k) && !(ORDER as string[]).includes(k)) {
      if (v.blockList) throw new Bad(`${k} is another runtime's block: its lines are name: value, indented two spaces`, v.line);
      if (!v.map && (v.scalar || v.list)) throw new Bad(`${k} isn't a field of an Auto`, v.line);
      others.push(k);
      continue;
    }
    throw new Bad(`${k} isn't a field of an Auto`, v.line);
  }
  const sub = (k: string) => ducterSub?.get(k);
  const agentValue = newFormat ? sub("agent") : f.get("agent");
  const whereValue = newFormat ? (sub("computer") ?? sub("where")) : whereName?.v;
  if (newFormat && sub("computer") && sub("where")) throw new Bad(`computer and where are the same field: keep one`, Math.max(sub("computer")!.line, sub("where")!.line));
  const watchesValue = newFormat ? sub("watches") : f.get("watches");
  const agentKey = newFormat ? "agent" : "agent";
  const whereKey = newFormat ? (sub("computer") ? "computer" : "where") : (whereName?.key ?? "where");
  const watchesKey = "watches";

  // The one value a field holds, checked for length and one line.
  const str = (v: Value | undefined, name: string, key: string, max: number, o: { one?: boolean } = {}): string | undefined => {
    if (!v) return undefined;
    if (!v.scalar) throw new Bad(`${name} is one value`, v.line);
    const s = v.scalar.s.trim();
    if (!s) throw new Bad(`${named(key, name)} is empty: leave it out to have none`, v.line);
    if (chars(s) > max) throw new Bad(`${named(key, name)} is at most ${max} characters`, v.line);
    if (o.one !== false && !oneLine(s)) throw new Bad(`${named(key, name)} is one line`, v.line);
    return s;
  };
  const int = (v: Value | undefined, name: string, key: string, min: number, max: number): number | undefined => {
    if (!v) return undefined;
    const s = v.scalar && !v.scalar.quoted ? v.scalar.s : "";
    if (!/^\d+$/.test(s) || Number(s) < min || Number(s) > max) throw new Bad(`${named(key, name)} is a whole number from ${min} to ${max}${name === "max-per-day" ? ", like 6" : ""}`, v.line);
    return Number(s);
  };

  // Its kind: `task` (one · each-wake · each-item), or the earlier `run`.
  let run: KeepRun | undefined;
  if (runName) {
    const s = runName.v.scalar?.s.trim();
    run = runName.key === "task" ? TASK_IN[s ?? ""] : RUN_IN[s ?? ""];
    if (!run) throw new Bad(named(runName.key, "task") + " is one of one, each-wake, each-item", runName.v.line);
  }
  // The Neo-Corp standard: `task` may be left out of an `auto: 1` file; an `inbox` makes it each-item, else each-wake.
  if (!run && newFormat) run = f.has("inbox") ? "perItem" : "fresh";
  if (!run) throw new Bad("task is one of one, each-wake, each-item", 1);
  const allowed = new Set<string>([...COMMON, ...OWN[run]]);
  const FIELD_OF_KEY: Record<string, KeepSpecField> = { title: "title", task: "run", run: "run", "runs-on": "keeper", keeper: "keeper", when: "every", every: "every", at: "at", "inbox": "address", address: "address", "max-per-day": "a-day", "a-day": "a-day", until: "until", "tells-you": "speaks", speaks: "speaks", never: "limits", limits: "limits", accounts: "needs", needs: "needs", agent: "agent", computer: "where", where: "where", watches: "watches" };
  for (const [k, v] of f) {
    if (k === firstKey) continue;
    if (others.includes(k)) continue;
    if (k === "ducter" && newFormat) continue;
    let field = FIELD_OF_KEY[k];
    if (k === "when") field = run === "same" ? "every" : "at";
    // Its kind's own refusals (a when on each-item, a cap on a one) are said below, with their line.
    if (run === "perItem" && (k === "when" || k === "at" || k === "every")) continue;
    if (run !== "perItem" && (k === "max-per-day" || k === "a-day")) continue;
    if (!field) continue;
    if (!allowed.has(field)) {
      const word = KEEP_SPEC_FIELD_WORDS.en[field];
      throw new Bad(`${named(k, word)} isn't a field of a ${TASK_OUT[run]} Auto`, v.line);
    }
  }
  const title = str(f.get("title"), "title", "title", KEEP_TITLE_MAX);
  if (!title) throw new Bad("title is its short name", 1);
  if (!said) throw new Bad("the words under the rules are what every round hears first: they can't be empty");
  if (chars(said) > KEEP_SAID_MAX) throw new Bad(`${o.saidMax ?? `the words are at most ${KEEP_SAID_MAX} characters`} (they are ${chars(said)})`, end + 2, undefined, { n: chars(said), max: KEEP_SAID_MAX });
  const spec: KeepSpec = { ...(version ? { version } : {}), title, run, said };
  if (others.length) spec.others = others;
  // The `spec:` line names the spec the file follows, like JSON's $schema: kept as text, never fetched.
  const specId = newFormat ? str(f.get("spec"), "spec", "spec", 200) : undefined;
  if (specId) spec.spec = specId;
  // D846: whose yes counts, the documents that rule it, where its records go, and who stands in.
  if (newFormat) {
    const owner = str(f.get("owner"), "owner", "owner", 120);
    if (owner) {
      if (!PERSON.test(owner)) throw new Bad("owner is a person, by their Mem identity, like mia or wey-gu", f.get("owner")!.line);
      spec.owner = owner;
    }
    const pv = f.get("policy");
    if (pv) {
      const list = pv.list ?? (pv.scalar ? [pv.scalar] : []);
      const docs = list.map((x) => x.s.trim());
      if (!docs.length) throw new Bad("policy is a list of documents: mem:artifact/<id> or a file in the repository", pv.line);
      if (docs.length > KEEP_POLICY_MAX) throw new Bad(`policy names at most ${KEEP_POLICY_MAX} documents`, pv.line);
      for (const d of docs) if (!POLICY_DOC.test(d)) throw new Bad("policy names documents, never rules: mem:artifact/<id> or a file in the repository, like policy/expenses.md", pv.line);
      if (new Set(docs).size !== docs.length) throw new Bad("policy names one document twice", pv.line);
      spec.policy = docs;
    }
    const records = str(f.get("records"), "records", "records", 120);
    if (records) spec.records = records;
    const backup = str(f.get("backup"), "backup", "backup", 120);
    if (backup) {
      if (!PERSON.test(backup) || backup === spec.owner) throw new Bad(backup === spec.owner ? "backup is someone other than the owner" : "backup is a person, by their Mem identity", f.get("backup")!.line);
      spec.backup = backup;
    }
  }
  if (examples.length) spec.examples = examples;

  // `runs-on`: required in the open format; a bare login, a named Ducter, or another runtime.
  let keeper: string | undefined;
  if (keeperName) {
    keeper = str(keeperName.v, "runs-on", keeperName.key, 120);
    if (!keeper) throw new Bad("runs-on is <github-login>, like wey-gu", keeperName.v.line);
    if (version === KEEP_SPEC_V1) {
      // D829's bare computer name, shown and not checked.
      spec.keeper = keeper;
    } else {
      const m = /^(?:([a-z][a-z0-9-]{1,31}):)?(.*)$/.exec(keeper);
      const runtime = m?.[1];
      const rest = m?.[2] ?? "";
      if (!runtime || runtime === "ducter") {
        if (!RUNS_ON_DUCTER.test(rest)) throw new Bad("runs-on is <github-login>, like wey-gu, or <github-login>/<name> for a second Ducter", keeperName.v.line);
      } else if (!RUNS_ON_OTHER.test(rest) || rest.length > 120) {
        throw new Bad(`runs-on is ${runtime}:<owner>/<instance>, like ai-now:space/agent`, keeperName.v.line);
      }
      spec.keeper = keeper;
    }
  } else if ((newFormat && !spec.owner) || version === AUTO_SPEC_V1) {
    throw new Bad("runs-on is <github-login>, like wey-gu, or <github-login>/<name> for a second Ducter", 1);
  }

  for (const k of ["until"] as const) {
    const v = str(f.get(k), k, k, KEEP_RULE_MAX);
    if (v) spec[k] = v;
  }
  const speaksV = speaksName ? str(speaksName.v, "tells-you", speaksName.key, KEEP_RULE_MAX) : undefined;
  if (speaksV) spec.speaks = speaksV;
  const limitsV = limitsName ? readNever(limitsName.v) : undefined;
  if (limitsV) spec.limits = limitsV;
  const watchesV = watchesValue ? str(watchesValue, "watches", watchesKey, KEEP_RULE_MAX) : undefined;
  if (watchesV) spec.watches = watchesV;

  // Its wake: `when:` (new), the earlier top-level `every`, or `at:`.
  let at: KeepSpecAt | undefined;
  if (f.get("when")) at = readWhen(f.get("when")!);
  else if (f.get("at")) at = readAt(f.get("at")!);
  const check = f.get("when") ? readCheck(f.get("when")!) : undefined;
  if (check) spec.check = check;
  const everyV = f.get("every");
  let every: number | undefined;
  if (everyV) {
    const s = everyV.scalar && !everyV.scalar.quoted ? everyV.scalar.s : "";
    const m = /^(\d+)(m|h|d)$/.exec(s);
    every = m ? Number(m[1]) * (m[2] === "d" ? 1440 : m[2] === "h" ? 60 : 1) : NaN;
    if (!(every >= KEEP_EVERY_MIN && every <= KEEP_EVERY_MAX)) throw new Bad(`every is a rhythm from ${KEEP_EVERY_MIN}m to 7d (45m, 2h, 1d)`, everyV.line);
  }
  if (run === "same") {
    if (at) {
      if (at.window || at.days) spec.at = at;
      else if (at.every === "hours") spec.every = (at.hours ?? 1) * 60;
      else if (at.every === "minutes") spec.every = at.minutes ?? 15;
      else spec.at = at;
    } else if (every !== undefined) spec.every = every;
    if ((spec.every !== undefined || spec.at) && spec.watches) throw new Bad("a task in rounds wakes on when or watches, one of them", watchesValue!.line);
    if (spec.every === undefined && !spec.at && !spec.watches) throw new Bad("a task in rounds wakes on when or watches, one of them: when", 1);
  }
  if (run === "fresh") {
    if (at) spec.at = at;
    if (spec.at && spec.watches) throw new Bad("an each-wake Auto wakes on when or watches, one of them", watchesValue!.line);
    if (!spec.at && !spec.watches) throw new Bad("an each-wake Auto wakes on when or watches, one of them: when", 1);
  }
  if (run === "perItem") {
    if (at || everyV) throw new Bad("an each-item Auto wakes when work is handed to it", at ? (f.get("when")?.line ?? f.get("at")?.line ?? headerLine) : everyV!.line);
    const inbox = inboxName ? str(inboxName.v, "inbox", inboxName.key, HELPER_NAME_MAX) : undefined;
    if (!inbox) throw new Bad("inbox is its name in Bridge, the one other agents hand it work by", 1);
    if (inboxName!.key === "inbox" && (!INBOX.test(inbox) || inbox === title)) throw new Bad(inbox === title ? "inbox is its name in Bridge, not its title" : "inbox is a slug: lower-case letters, digits and dashes, at most 48", inboxName!.v.line);
    spec.address = inbox;
    const cap = capName ? int(capName.v, "max-per-day", capName.key, KEEP_CAP_MIN, KEEP_CAP_MAX) : undefined;
    if (cap !== undefined) spec.aDay = cap;
  } else if (capName) {
    throw new Bad(`${named(capName.key, "max-per-day")} is for each-item only: work handed in has no natural bound`, capName.v.line);
  }

  const agent = agentValue ? str(agentValue, "agent", agentKey, 40) : undefined;
  if (agent) {
    if (agent === "auto" ? run === "same" : !AGENT.test(agent)) throw new Bad(run === "same" && agent === "auto" ? "a task in rounds has one agent: name it" : "agent is an agent's id (codex, claude-code) or auto", agentValue!.line);
    spec.agent = agent;
  }
  const where = whereValue ? str(whereValue, "computer", whereKey, 64) : undefined;
  if (where) {
    if (where === "auto" && run === "same") throw new Bad("a task in rounds runs on one computer: name it", whereValue!.line);
    if (/\s/.test(where)) throw new Bad("computer is a computer's id (local for the keeper home) or auto", whereValue!.line);
    spec.where = where;
  }
  const nd = needsName?.v;
  if (nd) {
    const list = nd.list ?? (nd.scalar ? [nd.scalar] : []);
    if (!list.length) throw new Bad("accounts is a list of names", nd.line);
    if (list.length > KEEP_NEEDS_MAX) throw new Bad(`accounts names at most ${KEEP_NEEDS_MAX}`, nd.line);
    const names = list.map((x) => x.s.trim());
    for (const x of names) if (!NEED.test(x)) throw new Bad("accounts names a sign-in or a key (github, key:OPENAI_API_KEY), never its value", nd.line);
    if (new Set(names).size !== names.length) throw new Bad("accounts names one twice", nd.line);
    spec.needs = names;
  }
  return spec;
}

/** `never`: a list of items joined with a newline (an item never contains one), or one string. */
function readNever(v: Value): string {
  const list = v.list ?? (v.scalar ? [v.scalar] : []);
  if (!list.length) throw new Bad("never is a list of things it must not do", v.line);
  const items = list.map((x) => x.s.trim());
  for (const x of items) {
    if (!x) throw new Bad("never is a list of things it must not do", v.line);
    if (chars(x) > KEEP_RULE_MAX) throw new Bad(`never's items are at most ${KEEP_RULE_MAX} characters`, v.line);
  }
  return items.join("\n");
}

const minutesOf = (s: string): number => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** `when:`: the orthogonal schedule (D831 (23)–(24), the fifth cold read). */
function readWhen(w: Value): KeepSpecAt {
  if (!w.map) throw new Bad("when is a few lines under it: every, on, time and the rest", w.line);
  for (const [k, v] of w.map) if (!(WHEN_KEYS as readonly string[]).includes(k)) throw new Bad(`${k} isn't part of when`, v.line);
  const one = (k: string) => {
    const v = w.map!.get(k);
    if (!v) return undefined;
    if (!v.scalar) throw new Bad(`when's ${k} is one value`, v.line);
    return { s: v.scalar.s.trim(), line: v.line, quoted: v.scalar.quoted };
  };
  const ev = one("every");
  if (!ev) throw new Bad("when names its rhythm: every: day, week, month, 30m or 2h", w.line);
  const zone = one("zone");
  const time = one("time");
  const between = one("between");
  const day = one("day");
  const on = w.map.get("on");
  // every: day · week · month · <n>h · <n>m · the retired weekday (read as day + weekdays)
  let every: KeepSpecAt["every"];
  let hours: number | undefined;
  let minutes: number | undefined;
  let rhythm = false;
  if (ev.s === "day" || ev.s === "week" || ev.s === "month") every = ev.s;
  else if (ev.s === "weekday") every = "day";
  else {
    const m = /^(\d+)(m|h)$/.exec(ev.s);
    if (!m) throw new Bad("every is day, week, month or a number of hours, like 2h", ev.line);
    const n = Number(m[1]);
    if (m[2] === "h" && n >= 1 && n <= 24) (every = "hours"), (hours = n), (rhythm = true);
    else if (m[2] === "m" && n >= 15 && n <= 59) (every = "minutes"), (minutes = n), (rhythm = true);
    else if (m[2] === "m") throw new Bad("every is 15m to 59m, or day, week, month or a number of hours, like 2h", ev.line);
    else throw new Bad("every is day, week, month or a number of hours, like 2h", ev.line);
  }
  const weekdayAlias = ev.s === "weekday";
  let days: number[] | undefined;
  if (on) {
    const list = on.list ?? (on.scalar ? [on.scalar] : []);
    if (!list.length) throw new Bad("on names at least one day", on.line);
    if (every === "month") throw new Bad("a monthly wake names its day: day: 15, last or last-fri", on.line);
    const vals = list.map((x) => x.s.trim().toLowerCase());
    if (vals.length === 1 && vals[0] === "weekdays") days = [1, 2, 3, 4, 5];
    else {
      for (const v of vals) if (!(DAY_NAMES as readonly string[]).includes(v)) throw new Bad("on names days: [mon, thu]", on.line);
      const mapped = vals.map((v) => DAY_NAMES.indexOf(v as (typeof DAY_NAMES)[number]));
      if (new Set(mapped).size !== mapped.length) throw new Bad("on names a day twice", on.line);
      days = mapped;
    }
    if (every === "week" && days.length !== 1) throw new Bad("a weekly wake names one day: on: [fri]", on.line);
  } else if (weekdayAlias) days = [1, 2, 3, 4, 5];
  if (every === "week" && !days) days = [1];
  if (rhythm && time) throw new Bad("time is for a day, a week or a month, not a rhythm", time.line);
  if (!rhythm && !time) throw new Bad(`when's time is like "09:00"`, w.line);
  if (!rhythm && time && !TIME.test(time.s)) throw new Bad('time is like "09:00"', time.line);
  if (rhythm && between) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/.exec(between.s);
    if (!m) throw new Bad('between is like "09:00-19:00"', between.line);
    if (minutesOf(between.s.slice(0, 5)) >= minutesOf(between.s.slice(6))) throw new Bad("between starts before it ends", between.line);
  } else if (!rhythm && between) throw new Bad("between is for a rhythm like 2h", between.line);
  if (day) {
    if (every !== "month") throw new Bad("day is for a monthly wake", day.line);
  } else if (every === "month") throw new Bad("a monthly wake names its day: day: 15, last or last-fri", w.line);
  let z: Pick<KeepSpecAt, "zone"> & Partial<Pick<KeepSpecAt, "tz" | "zoneGiven">> = { zone: "personal" };
  if (zone) {
    if (zone.s === "mine") (z = { zone: "personal", zoneGiven: true });
    else if (validZone(zone.s)) z = { zone: "world", tz: zone.s, zoneGiven: true };
    else throw new Bad("zone is mine or a time zone like Asia/Shanghai", zone.line);
  }
  if (z.zone === "world" && !z.tz) throw new Bad("a world zone names its tz", zone!.line);
  const out = { every, ...(days ? { days } : {}), time: time?.s ?? "00:00", ...z, ...(time ? { timeGiven: true } : {}) } as KeepSpecAt;
  if (rhythm) {
    if (hours !== undefined) out.hours = hours;
    if (minutes !== undefined) out.minutes = minutes;
    if (between) out.window = { from: between.s.slice(0, 5), to: between.s.slice(6) };
  }
  if (every === "month" && day) {
    if (/^\d+$/.test(day.s)) {
      const n = Number(day.s);
      if (n < 1 || n > 31) throw new Bad("day is 1 to 31, last, or last-fri", day.line);
      out.dayOfMonth = n;
    } else if (day.s === "last") out.dayOfMonth = -1;
    else {
      const m = /^(1st|2nd|3rd|4th|last)-(mon|tue|wed|thu|fri|sat|sun)$/.exec(day.s);
      if (!m) throw new Bad("day is 1 to 31, last, or last-fri", day.line);
      const n = m[1] === "last" ? -1 : Number(m[1]![0]);
      out.nth = { n: n as 1 | 2 | 3 | 4 | -1, weekday: DAY_NAMES.indexOf(m[2] as (typeof DAY_NAMES)[number]) };
    }
  }
  return out;
}

/** D854: `when`'s `check` and `check-timeout` lines (the rest of `when` is its clock). */
function readCheck(w: Value): KeepSpecCheck | undefined {
  const c = w.map?.get("check");
  const t = w.map?.get("check-timeout");
  if (!c) {
    if (t) throw new Bad("check-timeout is for a check", t.line);
    return undefined;
  }
  if (!c.scalar) throw new Bad("check is one path: auto/checks/my-prs.sh", c.line);
  const path = c.scalar.s.trim().replace(/^\.\/+/, "");
  if (!CHECK_PATH.test(path) || path.length > 200) throw new Bad("check is a script in the repository under an auto/ folder, beside the Auto: auto/checks/my-prs.sh", c.line);
  const out: KeepSpecCheck = { path };
  if (t) {
    const m = t.scalar && !t.scalar.quoted ? /^(\d+)(s|m)$/.exec(t.scalar.s.trim()) : null;
    const n = m ? Number(m[1]) * (m[2] === "m" ? 60 : 1) : NaN;
    if (!(n >= 1 && n <= CHECK_TIMEOUT_MAX_S)) throw new Bad(`check-timeout is 1s to ${CHECK_TIMEOUT_MAX_S / 60}m, like 30s`, t.line);
    out.timeout = n;
  }
  return out;
}

/** `at:`: D829's clock, read forever (its `every: weekday` and many-day `week` become `on`). */
function readAt(a: Value): KeepSpecAt {
  if (!a.map) throw new Bad("at is a few lines under it: every, time and the rest", a.line);
  for (const [k, v] of a.map) if (!(AT_KEYS as readonly string[]).includes(k)) throw new Bad(`${k} isn't part of at`, v.line);
  const one = (k: string) => {
    const v = a.map!.get(k);
    if (!v) return undefined;
    if (!v.scalar) throw new Bad(`at's ${k} is one value`, v.line);
    return { s: v.scalar.s.trim(), line: v.line, quoted: v.scalar.quoted };
  };
  const ev = one("every");
  if (!ev || !["day", "weekday", "week", "month", "hours"].includes(ev.s)) throw new Bad("at's every is day, weekday, week, month or hours", ev?.line ?? a.line);
  const tm = one("time");
  if (!tm || !TIME.test(tm.s)) throw new Bad('at\'s time is like "09:00"', tm?.line ?? a.line);
  const zone = one("zone");
  if (zone && zone.s !== "personal" && zone.s !== "world") throw new Bad("at's zone is personal or world", zone.line);
  const out: KeepSpecAt = { every: ev.s as KeepSpecAt["every"], time: tm.s, zone: (zone?.s as KeepSpecAt["zone"]) ?? "personal", timeGiven: true, ...(zone ? { zoneGiven: true } : {}) };
  const tz = one("tz");
  if (tz) {
    if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(tz.s)) throw new Bad("at's tz is a time zone (Asia/Shanghai)", tz.line);
    out.tz = tz.s;
  }
  if (out.zone === "world" && !out.tz) throw new Bad("a world time names its tz", zone!.line);
  const days = a.map.get("days");
  const dom = one("day-of-month");
  const hrs = one("hours");
  const num = (v: { s: string; line: number; quoted: boolean }, min: number, max: number, what: string) => {
    if (v.quoted || !/^\d+$/.test(v.s) || Number(v.s) < min || Number(v.s) > max) throw new Bad(what, v.line);
    return Number(v.s);
  };
  if (out.every === "week" || out.every === "weekday") {
    if (out.every === "weekday" && !days) out.days = [1, 2, 3, 4, 5];
    else {
      const list = days?.list ?? (days?.scalar ? [days.scalar] : undefined);
      if (out.every === "week" && !list?.length) throw new Bad("a weekly time names its days (0 = Sunday … 6)", days?.line ?? a.line);
      if (list?.length) {
        const mapped = list.map((x) => num({ s: x.s.trim(), line: days!.line, quoted: x.quoted }, 0, 6, "days are 0 (Sunday) to 6"));
        if (new Set(mapped).size !== mapped.length) throw new Bad("days names a day twice", days!.line);
        out.days = mapped;
      }
    }
    // The earlier `weekday` and a week with several days become one day filter (brief e §9).
    if (out.every === "weekday") out.every = "day";
    else if (out.every === "week" && (out.days?.length ?? 0) > 1) out.every = "day";
  } else if (days) throw new Bad("days is for a weekly time", days.line);
  if (out.every === "month") {
    if (!dom) throw new Bad("a monthly time names its day-of-month (1–31)", a.line);
    out.dayOfMonth = num(dom, 1, 31, "day-of-month is 1 to 31");
  } else if (dom) throw new Bad("day-of-month is for a monthly time", dom.line);
  if (out.every === "hours") {
    if (!hrs) throw new Bad("an hourly time names its hours (1–24)", a.line);
    out.hours = num(hrs, 1, 24, "hours is 1 to 24");
  } else if (hrs) throw new Bad("hours is for an hourly time", hrs.line);
  return out;
}

// ---------- printing a file ----------

const PLAIN_BAD = /^[\s\-?:,[\]{}#&*!|>'"%@`]|: | #|\s$|^$/;
const LOOKS_TYPED = /^(true|false|yes|no|on|off|null|~|[-+]?\d[\d_.]*(e[-+]?\d+)?)$/i;
/** A value as the file prints it: plain when YAML reads it back as the same string, else quoted. */
function show(s: string): string {
  return PLAIN_BAD.test(s) || LOOKS_TYPED.test(s) || !oneLine(s) ? JSON.stringify(s) : s;
}
const rhythm = (min: number) => (min % 1440 === 0 ? `${min / 1440}d` : min % 60 === 0 ? `${min / 60}h` : `${min}m`);
/** A plain rhythm as a `when` line, when the new grammar can say it; undefined for an old odd one. */
function everyWord(min: number): string | undefined {
  if (min >= 15 && min <= 59) return `${min}m`;
  if (min % 60 === 0 && min / 60 >= 1 && min / 60 <= 24) return `${min / 60}h`;
  return undefined;
}
const dayWord = (d: number) => DAY_NAMES[d] ?? "mon";
const nthWord = (n: number, d: number) => `${n === -1 ? "last" : `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`}-${dayWord(d)}`;

/** One field's lines exactly as an older header prints them ([] when the spec leaves it out). */
function oldFieldLines(s: KeepSpec, k: KeepSpecField): string[] {
  switch (k) {
    case "ducter":
      return [`ducter: ${s.version === KEEP_SPEC_V1 ? KEEP_SPEC_V1 : AUTO_SPEC_V1}`];
    case "title":
      return [`title: ${show(s.title)}`];
    case "run":
      return [`run: ${RUN_OUT[s.run]}`];
    case "keeper":
      return s.keeper ? [`keeper: ${show(s.keeper)}`] : [];
    case "every":
      return s.every !== undefined ? [`every: ${rhythm(s.every)}`] : [];
    case "at": {
      if (!s.at) return [];
      const out = ["at:", `  every: ${s.at.every}`];
      if (s.at.days) out.push(`  days: [${s.at.days.join(", ")}]`);
      if (s.at.dayOfMonth !== undefined) out.push(`  day-of-month: ${s.at.dayOfMonth}`);
      if (s.at.hours !== undefined) out.push(`  hours: ${s.at.hours}`);
      out.push(`  time: "${s.at.time}"`, `  zone: ${s.at.zone}`);
      if (s.at.tz) out.push(`  tz: ${s.at.tz}`);
      return out;
    }
    case "watches":
      return s.watches ? [`watches: ${show(s.watches)}`] : [];
    case "address":
      return s.address ? [`address: ${show(s.address)}`] : [];
    case "a-day":
      return s.aDay !== undefined ? [`a-day: ${s.aDay}`] : [];
    case "until":
    case "speaks":
    case "limits":
    case "agent":
    case "where":
      return s[k] ? [`${k}: ${show(s[k]!)}`] : [];
    case "needs":
      return s.needs?.length ? [`needs: [${s.needs.map(show).join(", ")}]`] : [];
    case "said":
    case "owner": // D846's fields exist only in the open format
    case "policy":
    case "check":
    case "binding": // D864: a folder's, never a line of one file
    case "files":
      return [];
  }
}

/** The `when:` block as the open format writes it (new names, `zone` when the file had one). */
function whenLines(s: KeepSpec): string[] {
  const a = s.at;
  if (!a) {
    if (s.every === undefined) return [];
    const ev = everyWord(s.every);
    // An old rhythm the new grammar can't say (`5m`, `90m`, `2d`) stays in its earlier top-level form.
    return ev ? ["when:", `  every: ${ev}`, ...checkLines(s)] : [`every: ${rhythm(s.every)}`];
  }
  const out = ["when:"];
  let ev: string;
  if (a.every === "hours") ev = `${a.hours ?? 1}h`;
  else if (a.every === "minutes") ev = `${a.minutes ?? 15}m`;
  else if (a.every === "weekday") ev = "day";
  else ev = a.every;
  out.push(`  every: ${ev}`);
  const days = a.every === "weekday" ? [1, 2, 3, 4, 5] : a.days;
  if (days?.length) {
    const all = days.length === 7;
    const weekdays = days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d));
    if (!all) out.push(`  on: ${weekdays && a.every !== "week" ? "weekdays" : `[${days.map(dayWord).join(", ")}]`}`);
  }
  if (a.every === "month") out.push(`  day: ${a.nth ? nthWord(a.nth.n, a.nth.weekday) : a.dayOfMonth === -1 ? "last" : String(a.dayOfMonth ?? 1)}`);
  if (a.every !== "hours" && a.every !== "minutes") out.push(`  time: "${a.time}"`);
  if (a.window) out.push(`  between: "${a.window.from}-${a.window.to}"`);
  if (a.zone === "world") out.push(`  zone: ${a.tz}`);
  else if (a.zoneGiven) out.push("  zone: mine");
  return [...out, ...checkLines(s)];
}

/** D854: the check's lines inside `when:`. */
function checkLines(s: KeepSpec): string[] {
  if (!s.check) return [];
  const t = s.check.timeout;
  return [`  check: ${show(s.check.path)}`, ...(t !== undefined ? [`  check-timeout: ${t % 60 === 0 && t >= 60 ? `${t / 60}m` : `${t}s`}`] : [])];
}

/** Ducter's own block: the options only this runtime can honour. */
function ducterLines(s: KeepSpec): string[] {
  const out: string[] = [];
  if (s.agent) out.push(`  agent: ${show(s.agent)}`);
  if (s.where) out.push(`  computer: ${show(s.where)}`);
  if (s.watches) out.push(`  watches: ${show(s.watches)}`);
  return out.length ? ["ducter:", ...out] : [];
}

/** `never` as a block list; an item is a sentence, so it always gets its own line. */
function neverLines(s: KeepSpec): string[] {
  if (!s.limits) return [];
  return ["never:", ...s.limits.split("\n").filter(Boolean).map((x) => `  - ${show(x)}`)];
}

/** The open format's front matter, field by field. */
function newFrontLines(s: KeepSpec): string[] {
  const out = ["auto: 1"];
  if (s.spec) out.push(`spec: ${show(s.spec)}`);
  out.push(`title: ${show(s.title)}`);
  out.push(`task: ${TASK_OUT[s.run]}`);
  if (s.owner) out.push(`owner: ${show(s.owner)}`);
  if (s.keeper) out.push(`runs-on: ${show(s.keeper)}`);
  if (s.policy?.length) out.push(`policy: [${s.policy.map(show).join(", ")}]`);
  if (s.records) out.push(`records: ${show(s.records)}`);
  if (s.backup) out.push(`backup: ${show(s.backup)}`);
  for (const l of whenLines(s)) out.push(l);
  // A new `inbox` must be a slug and not the title; an old non-slug address keeps its earlier name.
  if (s.address) out.push(s.address !== s.title && INBOX.test(s.address) ? `inbox: ${show(s.address)}` : `address: ${show(s.address)}`);
  if (s.aDay !== undefined) out.push(`max-per-day: ${s.aDay}`);
  if (s.until) out.push(`until: ${show(s.until)}`);
  if (s.speaks) out.push(`tells-you: ${show(s.speaks)}`);
  for (const l of neverLines(s)) out.push(l);
  if (s.needs?.length) out.push(`accounts: [${s.needs.map(show).join(", ")}]`);
  for (const l of ducterLines(s)) out.push(l);
  return out;
}

/**
 * D831 (design/auto-as-code.md §4): an Auto's spec as its file: the rules first, then the
 * person's words every round hears first. The open format writes `auto: 1` and the new names;
 * an older header writes its own fields exactly as before (a file it already holds is unchanged).
 */
export function renderKeepSpec(s: KeepSpec): string {
  if (s.version === KEEP_SPEC_V1 || s.version === AUTO_SPEC_V1) {
    const out = ["---", ...oldFieldLines(s, "ducter"), AUTO_SPEC_COMMENT];
    for (const k of ORDER) if (k !== "ducter") out.push(...oldFieldLines(s, k));
    out.push("---", "", s.said.trim(), ...examplesSection(s.examples ?? [], s.said), "");
    return out.join("\n");
  }
  const out = ["---", ...newFrontLines(s), "---", "", s.said.trim(), ...examplesSection(s.examples ?? [], s.said), ""];
  return out.join("\n");
}

// ---------- changing only some fields of a file ----------

/** A line's ` # comment`, outside quotes: its start index, or -1. */
function commentAt(line: string): number {
  let q: string | undefined;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) {
      if (c === "\\" && q === '"') i++;
      else if (c === q) q = undefined;
    } else if (c === '"' || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]!))) return i;
  }
  return -1;
}

/** Where a field's line is: its key line and the indented lines under it (its block list or map). */
function fieldAt(lines: string[], key: string): { start: number; end: number } | undefined {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = /^([A-Za-z][A-Za-z0-9-]*):(?:\s|$)/.exec(line);
    if (!m || m[1] !== key) continue;
    let end = i + 1;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j]!;
      const t = next.trim();
      if (!t) break;
      if (!/^\s/.test(next)) break;
      // Never a comment line: a comment is not ours to remove or replace.
      if (t.startsWith("#")) break;
      end = j + 1;
    }
    return { start: i, end };
  }
  return undefined;
}

/** The `when:`-family field's place: `when:` (new), or the earlier top-level `at:` / `every:`. */
function whenFieldAt(lines: string[]): { start: number; end: number; key: string } | undefined {
  for (const key of ["when", "at", "every"]) {
    const at = fieldAt(lines, key);
    if (at) return { ...at, key };
  }
  return undefined;
}

/** A field's canonical lines, re-keyed to the line it replaces (its indent and its ` # comment` kept). */
function rekeyed(canonical: string[], old: string): string[] {
  const comment = commentAt(old);
  const trailing = comment >= 0 ? `${/\s*$/.exec(old.slice(0, comment))?.[0] ?? " "}${old.slice(comment)}` : "";
  const indent = /^\s*/.exec(old)![0];
  const colon = canonical[0]!.indexOf(":");
  const first = `${indent}${canonical[0]!.slice(0, colon)}${canonical[0]!.slice(colon)}${trailing}`;
  return [first, ...canonical.slice(1)];
}

/** A changed field's line under the open format's name (the earlier name never written there). */
function newFieldLines(s: KeepSpec, f: KeepSpecField): string[] {
  switch (f) {
    case "title":
      return [`title: ${show(s.title)}`];
    case "run":
      return [`task: ${TASK_OUT[s.run]}`];
    case "keeper":
      return s.keeper ? [`runs-on: ${show(s.keeper)}`] : [];
    case "every":
    case "at":
    case "check":
      return whenLines(s);
    case "address": {
      if (!s.address) return [];
      // A new `inbox` must be a slug and not the title; an old non-slug address keeps its earlier name.
      return s.address !== s.title && INBOX.test(s.address) ? [`inbox: ${show(s.address)}`] : [`address: ${show(s.address)}`];
    }
    case "a-day":
      return s.aDay !== undefined ? [`max-per-day: ${s.aDay}`] : [];
    case "until":
    case "speaks":
      return s[f] ? [`${f === "speaks" ? "tells-you" : f}: ${show(s[f]!)}`] : [];
    case "limits":
      return neverLines(s);
    case "needs":
      return s.needs?.length ? [`accounts: [${s.needs.map(show).join(", ")}]`] : [];
    case "agent":
    case "where":
    case "watches":
    case "ducter":
    case "said":
      return [];
    case "owner":
      return s.owner ? [`owner: ${show(s.owner)}`] : [];
    case "policy":
      return s.policy?.length ? [`policy: [${s.policy.map(show).join(", ")}]`] : [];
    case "binding":
    case "files":
      return [];
  }
}

/** The top-level key an open-format field is written under. */
const NEW_KEY: Partial<Record<KeepSpecField, string>> = { title: "title", run: "task", keeper: "runs-on", address: "inbox", "a-day": "max-per-day", until: "until", speaks: "tells-you", limits: "never", needs: "accounts", owner: "owner", policy: "policy" };
const OLD_KEY: Partial<Record<KeepSpecField, string>> = { title: "title", run: "run", keeper: "keeper", every: "every", at: "at", address: "address", "a-day": "a-day", until: "until", speaks: "speaks", limits: "limits", agent: "agent", where: "where", watches: "watches", needs: "needs" };

/**
 * D831: change only the named fields' lines in `text` (design/auto-as-code.md §5.2). A present
 * field keeps its key, indentation and trailing ` # comment`; an added one lands after the nearest
 * earlier field in the render order; a removed one takes its block list or map sub-lines with it.
 * In the open format the changed line is written under its new name; an earlier-named line that
 * didn't change stays as it was. Ducter's own options live in the `ducter:` block, and every other
 * runtime's block is left byte for byte. `said` replaces the words below the rules.
 */
export function patchSpecText(text: string, want: KeepSpec, fields: KeepSpecField[]): string {
  let lines = text.split("\n");
  const open = lines.findIndex((l) => l.trim() === "---");
  if (open < 0) return text;
  const closeOf = () => lines.findIndex((l, i) => i > open && l.trim() === "---");
  if (closeOf() < 0) return text;
  const firstField = lines.slice(open + 1, closeOf()).find((l) => /^[A-Za-z][A-Za-z0-9-]*:/.test(l));
  const newFormat = /^auto:/.test(firstField?.trim() ?? "");
  const done = new Set<KeepSpecField>();
  for (const f of fields) {
    if (f === "ducter" || f === "said") continue;
    if (done.has(f)) continue;
    if (newFormat && (f === "every" || f === "at" || f === "check")) {
      if (done.has("every") || done.has("at") || done.has("check")) continue;
      done.add("every");
      done.add("at");
      done.add("check");
      const at = whenFieldAt(lines.slice(0, closeOf()));
      const wantLines = whenLines(want);
      if (at) {
        if (wantLines.length) lines.splice(at.start, at.end - at.start, ...rekeyed(wantLines, lines[at.start]!));
        else lines.splice(at.start, at.end - at.start);
      } else if (wantLines.length) {
        insertTop(lines, fields, "every", wantLines, closeOf);
      }
      continue;
    }
    done.add(f);
    if (newFormat && (f === "agent" || f === "where" || f === "watches")) {
      lines = patchDucter(lines, want, f, closeOf);
      continue;
    }
    const key = newFormat ? NEW_KEY[f] : OLD_KEY[f];
    if (!key) continue;
    // A file may use either name under either header; a changed line is written under this
    // format's name for the field.
    const alias = newFormat ? OLD_KEY[f] : NEW_KEY[f];
    const keys = [...new Set([key, alias ?? "", f === "where" ? "computer" : ""])].filter((x): x is string => !!x);
    let at: { start: number; end: number } | undefined;
    for (const k of keys) {
      at = fieldAt(lines.slice(0, closeOf()), k);
      if (at) break;
    }
    const wantLines = newFormat ? newFieldLines(want, f) : oldFieldLines(want, f);
    if (at) {
      if (wantLines.length) lines.splice(at.start, at.end - at.start, ...rekeyed(wantLines, lines[at.start]!));
      else lines.splice(at.start, at.end - at.start);
      continue;
    }
    if (!wantLines.length) continue;
    insertTop(lines, fields, f, wantLines, closeOf);
  }
  if (fields.includes("said")) {
    const close = closeOf();
    // Experiment (research/277): the examples section below the words stays as the file has it.
    const head = lines.findIndex((l, i) => i > close && EXAMPLES_HEAD.test(l.trim()));
    const tail = head >= 0 ? ["", ...lines.slice(head)] : [""];
    lines = [...lines.slice(0, close + 1), "", ...want.said.trim().split("\n"), ...tail];
  }
  return lines.join("\n");
}

/** Put a new field's lines after the nearest earlier field in the render order (at the end if none). */
function insertTop(lines: string[], _fields: KeepSpecField[], f: KeepSpecField, wantLines: string[], closeOf: () => number) {
  const order = ORDER.indexOf(f);
  let insertAt = closeOf();
  for (let i = order - 1; i >= 0; i--) {
    const earlier = fieldAt(lines.slice(0, closeOf()), ORDER[i]!);
    if (earlier) {
      insertAt = earlier.end;
      break;
    }
  }
  lines.splice(insertAt, 0, ...wantLines);
}

/** Change one option inside the open format's `ducter:` block, creating it or dropping it when empty. */
function patchDucter(lines: string[], want: KeepSpec, f: KeepSpecField, closeOf: () => number): string[] {
  const subKey = f === "agent" ? "agent" : f === "where" ? "computer" : "watches";
  // In the open format `where` was renamed `computer`; a file that still says `where` is patched
  // to the new name (a changed line is always written under the new name).
  const subKeys = f === "where" ? ["computer", "where"] : [subKey];
  const value = f === "agent" ? want.agent : f === "where" ? want.where : want.watches;
  const block = fieldAt(lines.slice(0, closeOf()), "ducter");
  const canonical = value ? `  ${subKey}: ${show(value)}` : undefined;
  if (!block) {
    if (!canonical) return lines;
    const tail = closeOf();
    // The block goes last, after every other runtime's block.
    lines.splice(tail, 0, "ducter:", canonical);
    return lines;
  }
  const blockLines = lines.slice(block.start + 1, block.end);
  let found = false;
  for (let i = 0; i < blockLines.length; i++) {
    const m = /^\s+([A-Za-z][A-Za-z0-9-]*):/.exec(blockLines[i]!);
    if (!m?.[1] || !subKeys.includes(m[1])) continue;
    found = true;
    if (canonical) blockLines[i] = rekeyed([canonical.trim()], blockLines[i]!)[0]!;
    else blockLines.splice(i, 1);
    break;
  }
  if (!found && canonical) {
    const order = ["agent", "computer", "watches"];
    let at = blockLines.length;
    for (let i = order.indexOf(subKey) - 1; i >= 0; i--) {
      const j = blockLines.findIndex((l) => new RegExp(`^\\s+${order[i]}:`).test(l));
      if (j >= 0) {
        at = j + 1;
        break;
      }
    }
    blockLines.splice(at, 0, canonical);
  }
  if (!blockLines.length) lines.splice(block.start, block.end - block.start);
  else lines.splice(block.start + 1, block.end - block.start - 1, ...blockLines);
  return lines;
}

/**
 * D864: a change made in Ducter written back into a folder: each field into the file it lives in.
 * AUTO.md takes the words (its fixed lines kept, the binding's values never copied in), title,
 * until, tells-you, its own `never` items and its `when` (unless the binding has its own); the
 * binding takes `per-day`, Ducter's map, the `never` items it added and a `when` of its own.
 * Nothing team-specific is ever written into AUTO.md.
 */
export function patchAutoPackage(path: string, autoText: string, bindingText: string, want: KeepSpec, fields: KeepSpecField[]): { auto: string; binding: string } {
  const dir = autoPackageDir(path);
  const bLines0 = bindingText.split("\n");
  const bClose0 = bLines0.findIndex((l, i) => i > 0 && l.trim() === "---");
  const bindingFront = bClose0 > 0 ? bLines0.slice(1, bClose0) : [];
  const bindingHas = (k: string) => !!fieldAt(bindingFront, k);
  // The binding's own never items: what AUTO.md doesn't have.
  let bindingNever: string[] = [];
  try {
    const bn = readParts(bindingText, { flowMaps: true }).f.get("never");
    bindingNever = bn ? (bn.list ?? (bn.scalar ? [bn.scalar] : [])).map((x) => x.s.trim()) : [];
  } catch {
    bindingNever = [];
  }
  const wantNever = neverItems(want.limits);
  const relCheck = want.check ? { ...want.check, path: want.check.path.startsWith(`${dir}/`) ? want.check.path.slice(dir.length + 1) : want.check.path } : undefined;
  const whenInBinding = bindingHas("when");
  const isWhen = (f: KeepSpecField) => f === "every" || f === "at" || f === "check";

  // AUTO.md: its fixed lines stay above the words.
  const autoFields = fields.filter((f) => ["title", "said", "until", "speaks", "limits", "address"].includes(f) || (isWhen(f) && !whenInBinding));
  const aLines = autoText.split("\n");
  const aClose = aLines.findIndex((l, i) => i > 0 && l.trim() === "---");
  const body = aLines.slice(aClose + 1);
  const fixed: string[] = [];
  for (const l of body) {
    if (!l.trim() && !fixed.length) continue;
    if (FIXED_LINE.test(l.trim())) fixed.push(l);
    else break;
  }
  const wantAuto: KeepSpec = { ...want, said: [...(fixed.length ? [fixed.join("\n"), ""] : []), autoPackageWords(want.said)].join("\n"), ...(relCheck ? { check: relCheck } : {}) };
  // The binding's zone stays the binding's: AUTO.md's `when` is written without it.
  const zoneLine = /^zone:\s*(\S+)/m.exec(bindingFront.join("\n"));
  if (wantAuto.at && zoneLine && wantAuto.at.zone === "world" && wantAuto.at.tz === zoneLine[1]) {
    const at = { ...wantAuto.at, zone: "personal" as const };
    delete at.tz;
    delete at.zoneGiven;
    wantAuto.at = at;
  }
  const autoOwnNever = wantNever.filter((x) => !bindingNever.includes(x));
  if (autoOwnNever.length) wantAuto.limits = autoOwnNever.join("\n");
  else delete wantAuto.limits;
  const auto = autoFields.length ? patchSpecText(autoText, wantAuto, autoFields) : autoText;

  // binding.md: per-day, Ducter's map, its never items, its own when.
  let lines = bindingText.split("\n");
  const closeOf = () => lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (closeOf() < 0) return { auto, binding: bindingText };
  const set = (key: string, wantLines: string[]) => {
    const at = fieldAt(lines.slice(0, closeOf()), key);
    if (at) lines.splice(at.start, at.end - at.start, ...(wantLines.length ? rekeyed(wantLines, lines[at.start]!) : []));
    else if (wantLines.length) lines.splice(closeOf(), 0, ...wantLines);
  };
  for (const f of fields) {
    if (f === "a-day") set("per-day", want.aDay !== undefined ? [`per-day: ${want.aDay}`] : []);
    else if (f === "agent" || f === "where" || f === "watches") {
      // A map written on one line is opened into lines first, so one option can change.
      const at = fieldAt(lines.slice(0, closeOf()), "ducter");
      const flowM = at ? /^ducter:\s+\{(.*)\}\s*$/.exec(lines[at.start]!.trim()) : null;
      if (at && flowM) {
        const parts = flowM[1]!.split(",").map((x) => x.trim()).filter(Boolean).map((x) => `  ${x}`);
        lines.splice(at.start, 1, "ducter:", ...parts);
      }
      lines = patchDucter(lines, want, f, closeOf);
    } else if (f === "limits") {
      const keep = bindingNever.filter((x) => wantNever.includes(x));
      if (keep.join("\n") !== bindingNever.join("\n")) set("never", neverLines({ ...want, limits: keep.join("\n") }));
    } else if (isWhen(f) && whenInBinding) set("when", whenLines({ ...want, ...(relCheck ? { check: relCheck } : {}) }));
  }
  return { auto, binding: lines.join("\n") };
}

/** D831: who a file runs on: a runtime, and for Ducter a login and (for a second Ducter) its name. */
export function keeperOf(s: KeepSpec): { runtime: string; login?: string; home?: string; rest?: string } {
  if (!s.keeper) return { runtime: "ducter" };
  if (s.version === KEEP_SPEC_V1) return { runtime: "ducter", home: s.keeper };
  const m = /^(?:([a-z][a-z0-9-]{1,31}):)?(.*)$/.exec(s.keeper);
  const runtime = m?.[1] ?? "ducter";
  const rest = m?.[2] ?? s.keeper;
  if (runtime !== "ducter") return { runtime, rest };
  const slash = rest.indexOf("/");
  return slash < 0 ? { runtime: "ducter", login: rest } : { runtime: "ducter", login: rest.slice(0, slash), home: rest.slice(slash + 1) };
}

/** D831 (D820's names): a computer's name as a keeper writes it: lower case, letters, digits and dashes. */
export function homeSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "");
}

// ---------- what a new file changes ----------

/** What one field of a new file does: applies at once (it narrows or moves, or changes nothing it
 *  may do), waits for the keeper's Go (it widens, or changes words the rounds read), or can't
 *  change by file. */
export type KeepSpecMove = "narrows" | "widens" | "moves" | "neither" | "cant";

export interface KeepSpecDiff {
  /** The change through `keeps.change(by: "file")`, for the fields a Keep has. */
  change: KeepChange;
  /** Each field that differs and what it does. */
  fields: { field: KeepSpecField; move: KeepSpecMove }[];
  /** The file's own keeper and needs (the binding keeps them). */
  keeper?: string;
  needs?: string[];
}

const sameList = (a: unknown[] | undefined, b: unknown[] | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
/** A value as JSON with its keys sorted, so two schedules built in a different key order compare equal. */
const canon = (x: unknown): string => (x && typeof x === "object" && !Array.isArray(x) ? `{${Object.keys(x).sort().filter((k) => (x as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon((x as Record<string, unknown>)[k])}`).join(",")}}` : Array.isArray(x) ? `[${x.map(canon).join(",")}]` : JSON.stringify(x ?? null));
const sameAt = (a?: KeepSpecAt, b?: KeepSpecAt) => canon(a ?? null) === canon(b ?? null);

/** A schedule as a week of wall-clock minutes (0 = Sunday 00:00 … 6 = Saturday 23:59). */
type Week = { kind: "week"; set: Set<number>; zone: string; at: KeepSpecAt };
type Month = { kind: "month"; count: number; zone: string; at: KeepSpecAt };
type Every = { kind: "every"; minutes: number };

function daysOf(a: KeepSpecAt): number[] {
  if (a.every === "weekday") return [1, 2, 3, 4, 5];
  if (a.every === "week") return a.days?.length ? a.days : [1];
  if (a.every === "day") return a.days?.length ? a.days : [0, 1, 2, 3, 4, 5, 6];
  return a.days?.length ? a.days : [0, 1, 2, 3, 4, 5, 6];
}

function weekOf(a: KeepSpecAt): Week {
  const set = new Set<number>();
  const days = daysOf(a);
  const rhythm = a.every === "hours" || a.every === "minutes";
  const start = minutesOf(a.window?.from ?? (rhythm ? "00:00" : a.time));
  const end = rhythm ? (!a.window || a.window.to === "24:00" ? 1440 : minutesOf(a.window.to)) : start;
  const step = a.every === "hours" ? (a.hours ?? 1) * 60 : a.every === "minutes" ? (a.minutes ?? 15) : 0;
  for (const d of days) {
    if (!step) {
      set.add(d * 1440 + start);
      continue;
    }
    for (let m = start; m <= end && m < 1440; m += step) set.add(d * 1440 + m);
  }
  return { kind: "week", set, zone: a.zone === "world" ? (a.tz ?? "") : "personal", at: a };
}

function schedOf(s: KeepSpec): Week | Month | Every | undefined {
  if (s.at) {
    if (s.at.every === "month") return { kind: "month", count: 1, zone: s.at.zone === "world" ? (s.at.tz ?? "") : "personal", at: s.at };
    return weekOf(s.at);
  }
  if (s.every !== undefined) {
    const set = new Set<number>();
    for (let m = 0; m < 7 * 1440; m += s.every) set.add(m);
    return { kind: "every", minutes: s.every };
  }
  return undefined;
}

const asWeek = (x: Week | Month | Every): Set<number> => (x.kind === "week" ? x.set : x.kind === "every" ? new Set(Array.from({ length: Math.ceil((7 * 1440) / x.minutes) }, (_, i) => i * x.minutes)) : new Set());
const countOf = (x: Week | Month | Every) => (x.kind === "month" ? 1 / 4.35 : x.kind === "every" ? (7 * 1440) / x.minutes : x.set.size);

/** Only these parts of an `at` differ: the fields whose change is a move, not more or less. */
const sameExcept = (a: KeepSpecAt, b: KeepSpecAt, keys: (keyof KeepSpecAt)[]) => keys.every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));
const MOVING_TIME: (keyof KeepSpecAt)[] = ["time", "zone", "tz", "timeGiven", "zoneGiven"];
const MOVING_DAY: (keyof KeepSpecAt)[] = ["days", "dayOfMonth", "nth"];
const STRUCTURE: (keyof KeepSpecAt)[] = ["every", "hours", "minutes", "window"];

function atMove(oldA: KeepSpecAt, newA: KeepSpecAt): KeepSpecMove {
  if (sameAt(oldA, newA)) return "neither";
  if (oldA.every === "month" && newA.every === "month") return "moves";
  if (oldA.every === "month" || newA.every === "month") return oldA.every === "month" ? "widens" : "narrows";
  const o = weekOf(oldA);
  const n = weekOf(newA);
  const sameSet = o.set.size === n.set.size && [...n.set].every((m) => o.set.has(m));
  const zoneMoved = o.zone !== n.zone;
  const structureSame = sameExcept(oldA, newA, STRUCTURE);
  const ALL: (keyof KeepSpecAt)[] = ["every", "days", "dayOfMonth", "hours", "minutes", "window", "nth", "time", "zone", "tz", "timeGiven", "zoneGiven"];
  const timeMoved = sameExcept(oldA, newA, ALL.filter((k) => !MOVING_TIME.includes(k)));
  const dayMoved = sameExcept(oldA, newA, ALL.filter((k) => !MOVING_DAY.includes(k)));
  const step = (a: KeepSpecAt) => (a.every === "hours" ? (a.hours ?? 1) * 60 : a.every === "minutes" ? (a.minutes ?? 15) : 0);
  const rhythmChanged = oldA.every !== newA.every || step(oldA) !== step(newA);
  // A longer rhythm over the same days and window does less (the test says so), whatever the sets.
  const daySame = JSON.stringify(oldA.days ?? null) === JSON.stringify(newA.days ?? null);
  const clockSame = oldA.time === newA.time && oldA.zone === newA.zone && (oldA.tz ?? "") === (newA.tz ?? "");
  const windowSame = oldA.window?.from === newA.window?.from && oldA.window?.to === newA.window?.to && (!!oldA.window) === (!!newA.window) && (oldA.every === "hours" || oldA.every === "minutes") && (newA.every === "hours" || newA.every === "minutes");
  if (rhythmChanged && daySame && clockSame && windowSame) return step(newA) > step(oldA) ? "narrows" : "widens";
  if (sameSet) return zoneMoved || timeMoved || dayMoved || !structureSame ? "moves" : "neither";
  if (n.set.size > o.set.size) return "widens";
  if (n.set.size < o.set.size) return [...n.set].every((m) => o.set.has(m)) ? "narrows" : "widens";
  // The same number of wakes: a moved clock is nobody's ask; a shifted window covers new minutes.
  if (structureSame && (timeMoved || dayMoved || zoneMoved)) return "moves";
  return "widens";
}

/** What a change to its wake does (brief e §9/§10). */
function whenMove(oldS: KeepSpec, newS: KeepSpec): KeepSpecMove | undefined {
  const a = schedOf(oldS);
  const b = schedOf(newS);
  if (!a && !b) return undefined;
  if (!a || !b) return "cant";
  if (a.kind === "month" || b.kind === "month") {
    if (a.kind === "month" && b.kind === "month") return sameAt(a.at, (b as Month).at) ? undefined : "moves";
    return countOf(b) > countOf(a) ? "widens" : "narrows";
  }
  if (a.kind === "every" && b.kind === "every") return a.minutes === b.minutes ? undefined : b.minutes < a.minutes ? "widens" : "narrows";
  if (a.kind === "every" || b.kind === "every") {
    const o = asWeek(a);
    const n = asWeek(b);
    const same = o.size === n.size && [...n].every((m) => o.has(m));
    if (same) return "neither";
    if (n.size > o.size) return "widens";
    if (n.size < o.size) return [...n].every((m) => o.has(m)) ? "narrows" : "widens";
    return "moves";
  }
  const move = atMove(a.at, b.at);
  return move === "neither" ? undefined : move;
}

/** `never`'s items, in order. */
const neverItems = (s?: string) => (s ?? "").split("\n").map((x) => x.trim()).filter(Boolean);

/** Adding items to `never` (or the field) does less; editing or removing one does more. */
function neverLess(oldS?: string, newS?: string): boolean {
  const oldI = neverItems(oldS);
  const newI = neverItems(newS);
  if (!newI.length) return false;
  if (!oldI.length) return true;
  let i = 0;
  for (const x of newI) if (x === oldI[i]) i++;
  return i === oldI.length;
}

/**
 * D891 (hel, 3be387d): an inbox written as its address (`mem-release`) names the same
 * inbox as the helper's own name (`Mem release`): one Bridge identity (helperIdentity's slug), so
 * no change and nothing that does more. A name with no Latin letters or digits compares as written.
 */
export function sameInbox(a: string | undefined, b: string | undefined): boolean {
  const x = (a ?? "").trim();
  const y = (b ?? "").trim();
  if (x.toLowerCase() === y.toLowerCase()) return true;
  const slug = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
  return !!slug(x) && slug(x) === slug(y);
}

/**
 * D829: what a new file changes on a Keep whose spec is `now`, and whether each change widens what
 * it may do. Widening (the keeper's Go first, D61): a higher cap or a more frequent wake (it does
 * more), a new inbox or another agent or computer (it acts as or runs on something new), a new
 * account, a new watch, and any change to words its rounds read (said, until, tells-you, never
 * except an added item): code can't tell whether new words grant more, so the person decides.
 * Narrowing or neutral (at once): a lower cap, a longer or narrower wake, other times on the clock
 * (a move: nobody asked), a title, an account dropped, the keeper's name. Its kind and what it
 * watches' removal can't change by file.
 */
export function diffKeepSpec(now: KeepSpec, want: KeepSpec): KeepSpecDiff {
  const fields: KeepSpecDiff["fields"] = [];
  const change: KeepChange = {};
  const mark = (field: KeepSpecField, move: KeepSpecMove) => fields.push({ field, move });
  if (now.run !== want.run) mark("run", "cant");
  if (now.watches || want.watches) {
    if (!want.watches) mark("watches", "narrows");
    else if ((now.watches ?? "") !== want.watches) mark("watches", "widens");
  }
  if (now.title !== want.title) mark("title", "narrows"), (change.title = want.title);
  // D864: a folder's words and its binding's values are named apart; either one changes what a round reads.
  if (now.package || want.package) {
    if (autoPackageWords(now.said) !== autoPackageWords(want.said)) mark("said", "widens");
    if (autoBindingItems(now).join("\n") !== autoBindingItems(want).join("\n")) mark("binding", "widens");
    if (autoFilesChanged(now, want).length) mark("files", "widens");
    if (now.said.trim() !== want.said.trim()) change.said = want.said.trim();
  } else {
    if (now.said.trim() !== want.said.trim()) mark("said", "widens"), (change.said = want.said.trim());
    // D899: a one-file Auto's policy documents are read with it as a folder's are: one that changed can rule more.
    if (autoFilesChanged(now, want).length) mark("files", "widens");
  }
  // D854: a check is code the keeper's home runs, so a new one, another path or a
  // longer timeout waits for the keeper's Go; dropping one wakes more. Either way the person decides.
  if (JSON.stringify(now.check ?? null) !== JSON.stringify(want.check ?? null)) mark("check", "widens");
  const wake = whenMove(now, want);
  if (wake) {
    const field: KeepSpecField = want.at || now.at ? "at" : "every";
    mark(field, wake);
    if (wake !== "cant") {
      if (want.every !== undefined && !want.at) change.everyMinutes = want.every;
      if (want.at) change.at = { kind: "time", ...want.at, tz: want.at.tz ?? now.at?.tz ?? "" } as KeepChange["at"];
    }
  }
  if (!sameInbox(now.address, want.address)) {
    if (!want.address) mark("address", "cant");
    else mark("address", "widens"), (change.address = want.address);
  }
  // A helper's cap: absent in the file is the default a home gives (HELPER_DAILY).
  if (want.run === "perItem" && (now.aDay ?? HELPER_DAILY) !== (want.aDay ?? HELPER_DAILY)) {
    const to = want.aDay ?? HELPER_DAILY;
    mark("a-day", to > (now.aDay ?? HELPER_DAILY) ? "widens" : "narrows");
    change.cap = to;
  }
  for (const k of ["until", "speaks"] as const) if ((now[k] ?? "") !== (want[k] ?? "")) mark(k, "widens"), (change[k] = want[k] ?? "");
  if ((now.limits ?? "") !== (want.limits ?? "")) {
    const less = neverLess(now.limits, want.limits);
    mark("limits", less ? "narrows" : "widens");
    change.limits = want.limits ?? "";
  }
  // Who and where: a file that names none leaves them as the keeper home has them. Neither does more.
  for (const k of ["agent", "where"] as const)
    if (want[k] !== undefined && (now[k] ?? "auto") !== want[k]) {
      mark(k, "neither");
      change[k] = want[k]!;
    }
  if (!sameList(now.needs, want.needs)) mark("needs", (want.needs ?? []).some((x) => !(now.needs ?? []).includes(x)) ? "widens" : "narrows");
  if ((now.keeper ?? "") !== (want.keeper ?? "")) mark("keeper", "narrows");
  // D846: whose yes counts never changes by a file (the owner moves it themselves); a document added
  // or swapped can rule more, so any change to policy waits for the owner's Go; one dropped is less.
  if ((now.owner ?? "") !== (want.owner ?? "") && (now.owner || ownerOf(now) !== want.owner)) mark("owner", "cant");
  if (!sameList(now.policy, want.policy)) mark("policy", (want.policy ?? []).some((x) => !(now.policy ?? []).includes(x)) ? "widens" : "narrows");
  return { change, fields, ...(want.keeper ? { keeper: want.keeper } : {}), ...(want.needs ? { needs: want.needs } : {}) };
}

/** Each field of a file as a person says it, where a change to it is named (an ask, the CLI's plan). */
export const KEEP_SPEC_FIELD_WORDS: { zh: Record<KeepSpecField, string>; en: Record<KeepSpecField, string> } = {
  zh: { binding: "binding.md（团队填的值）", files: "文件夹里的文件", said: "要做的事", until: "until（做到什么时候）", speaks: "tells-you（什么时候告诉你）", limits: "never（绝不做）", "a-day": "max-per-day（每天最多）", every: "when（什么时候醒）", check: "when: check（先查什么）", address: "inbox（收件名）", agent: "ducter: agent（谁来做）", where: "ducter: computer（哪台电脑）", needs: "accounts（用到的账号）", title: "title（名字）", at: "when（什么时候醒）", keeper: "runs-on（在谁那儿跑）", watches: "ducter: watches（看什么）", run: "task（怎么开任务）", ducter: "auto（格式）", owner: "owner（归谁）", policy: "policy（依据）" },
  en: { binding: "binding.md", files: "the folder's files", said: "instructions", until: "until", speaks: "tells-you", limits: "never", "a-day": "max-per-day", every: "when", check: "when: check", address: "inbox", agent: "ducter: agent", where: "ducter: computer", needs: "accounts", title: "title", at: "when", keeper: "runs-on", watches: "ducter: watches", run: "task", ducter: "auto", owner: "owner", policy: "policy" },
};

/** A repository as `owner/repo` (or its GitHub URL), or undefined. */
export function specRepo(raw: string): string | undefined {
  const s = raw.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/+$/, "");
  return REPO.test(s) ? s : undefined;
}

/** A path in a repository: relative, no `..`, a Markdown file. */
export function specPath(raw: string): string | undefined {
  let s = raw.trim().replace(/^\.\/+/, "");
  // D864: a folder names its AUTO.md (`auto/pr-babysitter`, `auto/pr-babysitter/`).
  if (/(^|\/)auto\/[A-Za-z0-9_-]+\/?$/.test(s)) s = `${s.replace(/\/+$/, "")}/AUTO.md`;
  if (!s || s.startsWith("/") || s.split("/").some((x) => x === ".." || x === "") || !/\.md$/i.test(s) || /[\s\p{Cc}]/u.test(s)) return undefined;
  return s;
}

/** The file on GitHub at a commit (or the default branch). */
export function specUrl(b: Pick<KeepSpecBinding, "repo" | "path" | "commit">): string {
  return `https://github.com/${b.repo}/blob/${b.commit ?? "HEAD"}/${b.path.split("/").map(encodeURIComponent).join("/")}`;
}

/** A commit as a line says it: its first seven characters. */
export const shortSha = (sha: string | undefined) => (sha ?? "").slice(0, 7);

/** D829: what `ducter keep adopt` shows before the Go: the Keep it binds, the file's rules and
 *  what binding changes on it now. Fields that narrow apply on the Go; widening fields wait for
 *  the same ask the reconcile files. */
export interface KeepAdoptPlan {
  keepId: string;
  title: string;
  repo: string;
  path: string;
  sha: string;
  commit?: string;
  /** The file as read. */
  text: string;
  fields: KeepSpecDiff["fields"];
  /** Already bound to this file (adopting again changes nothing). */
  already?: true;
}
