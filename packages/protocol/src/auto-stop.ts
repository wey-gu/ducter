// D946 (design/auto-debug.md): why an Auto's run stopped, named, and the way to change that rule.
//
// Three parts, one record each:
//   - `AutoRule` / `AutoCheck`: what the task names when a rule of the Auto's own file (or a document
//     it names) or an outside check stopped it (report_to_main `rule` / `check`). The task's words;
//     never a link: the link is Ducter's.
//   - `AutoStop`: what Ducter puts on the report and the card. Ducter's own gates (the push gate, a
//     widening waiting for the owner's Go) are named by code; a rule the task named carries the link
//     code built from the Auto's repository and the applied commit, only when that path exists there.
//   - `AutoRuleChange`: a change to a rule, drafted by the partner (or relayed by the run from the
//     owner's own words in the thread), that Ducter opens as a pull request. Merging is the owner's.
//
// Types and pure words only; core/src/auto-stop.ts builds them.

/** At most this many characters of a rule's own words are quoted. */
export const RULE_QUOTE_MAX = 160;

/** A rule of the Auto's file, or of a document it names, as the task names it. */
export interface AutoRule {
  /** The file's path as the Auto's file or the task wrote it (relative to the Auto's file, or from the repository's root). */
  file: string;
  /** The heading it stands under, when it has one. */
  section?: string;
  /** Its line, when the task knows it. */
  line?: number;
  /** The rule's own words, at most RULE_QUOTE_MAX characters. */
  quote: string;
}

/** An outside check that refused (a CI admission, a required review), as the task names it. */
export interface AutoCheck {
  name: string;
  /** Its run's page (https only). */
  url?: string;
}

export type AutoStopKind = "push_gate" | "pr_gate" | "widening" | "rule" | "check";

/** Why an Auto's run stopped or asks, as Ducter puts it on the report and the card. */
export interface AutoStop {
  kind: AutoStopKind;
  /** The Auto: its Keep's id and title. */
  keepId: string;
  title: string;
  /** owner/repo of the Auto's file, when it has one. */
  repo?: string;
  /** push_gate: the ref the run would push, when Ducter knows it (the task's branch). */
  ref?: string;
  /** The file it names, as a path from the repository's root (checked at `commit` when `link` is set). */
  file?: string;
  section?: string;
  line?: number;
  quote?: string;
  /** The commit the link is read at: the applied one, or the waiting one for a widening. */
  commit?: string;
  /** Built by code: the file on GitHub at `commit` (with #L<line>), or a check's run page. Never a model's. */
  link?: string;
  /** check: the check's name. */
  check?: string;
  /** widening: who must say yes (the owner's name as the file says it). */
  owner?: string;
}

/** A change to one rule, as Ducter opens it (one pull request, every edit it needs). */
export interface AutoRuleChange {
  /** owner/repo and the file's path from the root. */
  repo: string;
  file: string;
  /** The exact words replaced (once in the file), and what replaces them. */
  find: string;
  replace: string;
  /** The person's own words the change comes from, quoted on the pull request. */
  said: string;
  /** Who said them: "you" (in Ducter) or their name in the thread. */
  by: string;
  /** D957: the other edits the same rule needs (in the Auto's files or one they link to), in the one pull request. */
  also?: RuleEdit[];
}

/** D957: one more edit of a rule change: a file, the exact words replaced (once) and what replaces them. */
export interface RuleEdit {
  file: string;
  find: string;
  replace: string;
}

/** D957: at most this many more edits ride in one rule change. */
export const RULE_ALSO_MAX = 5;

// One sentence a person reads, never labels stacked with colons; no line number or section mark (the
// link carries the line), no field syntax (the push list, not `ducter: push`).
const WORDS = {
  zh: {
    push_gate: "卡在 Ducter 的推送关卡：Auto 文件的 push 里没有 {ref}",
    pushNoRef: "卡在 Ducter 的推送关卡：要推的分支不在 Auto 文件的 push 里",
    pr_gate: "卡在 Ducter 的 PR 关卡：开 PR 和合并要 {owner} 点头",
    widening: "卡在还没生效的改动：Auto 文件在 {commit} 加了这一条，还在等 {owner} 点头",
    rule: "卡在 {file} 的 {section} 一节：「{quote}」",
    ruleNoSection: "卡在 {file}：「{quote}」",
    ruleBare: "卡在 {file} 的 {section} 一节",
    ruleFile: "卡在 {file}",
    check: "卡在外部检查：{check} 没通过",
    owner: "负责人",
  },
  en: {
    push_gate: "Stopped at Ducter's push gate: {ref} isn't in the Auto file's push list",
    pushNoRef: "Stopped at Ducter's push gate: the branch isn't in the Auto file's push list",
    pr_gate: "Stopped at Ducter's PR gate: opening or merging a PR waits for {owner}",
    widening: "Stopped at a change not yet in effect: the Auto file added this at {commit}, still waiting for {owner} to say yes",
    rule: "Stopped at {file}, {section}: “{quote}”",
    ruleNoSection: "Stopped at {file}: “{quote}”",
    ruleBare: "Stopped at {file}, {section}",
    ruleFile: "Stopped at {file}",
    check: "Stopped at an outside check: {check} refused",
    owner: "the owner",
  },
};

const fillIn = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

/** One line naming what stopped the run, in the reader's language (no link: a client draws it; a thread line adds it). */
export function autoStopLine(s: AutoStop, lang: string): string {
  const W = lang.toLowerCase().startsWith("zh") ? WORDS.zh : WORDS.en;
  const owner = s.owner?.trim() || W.owner;
  const ref = (s.ref ?? "").replace(/^refs\/heads\//, "");
  switch (s.kind) {
    case "push_gate":
      return ref ? fillIn(W.push_gate, { ref }) : W.pushNoRef;
    case "pr_gate":
      return fillIn(W.pr_gate, { owner });
    case "widening":
      return fillIn(W.widening, { commit: (s.commit ?? "").slice(0, 7), owner });
    case "rule": {
      const v = { file: s.file ?? "", section: (s.section ?? "").replace(/^[§#\s]+/, "").trim(), quote: s.quote ?? "" };
      return fillIn(v.quote ? (v.section ? W.rule : W.ruleNoSection) : v.section ? W.ruleBare : W.ruleFile, v);
    }
    case "check":
      return fillIn(W.check, { check: s.check ?? "" });
  }
}

/** A path inside a repository, or undefined: no leading slash, no `..`, no empty part, no control or space characters at the ends. */
export function repoPath(p: string): string | undefined {
  const s = p.trim().replace(/^\.\//, "");
  if (!s || s.startsWith("/") || s.includes("\\") || /[\p{Cc}]/u.test(s)) return undefined;
  const parts = s.split("/");
  if (parts.some((x) => x === "" || x === "." || x === "..")) return undefined;
  return s;
}

/** The file on GitHub at a commit, with its line. */
export function ruleUrl(repo: string, file: string, commit: string, line?: number): string {
  return `https://github.com/${repo}/blob/${commit}/${file.split("/").map(encodeURIComponent).join("/")}${line && line > 0 ? `#L${line}` : ""}`;
}

/**
 * Where a path an Auto's file names lives (D942 (3)): from that file's folder first, else from the
 * repository's root. Both candidates, in that order, each a clean repository path.
 */
export function rulePathCandidates(autoFile: string, named: string): string[] {
  const raw = named.trim().replace(/^\.\//, "");
  const dir = autoFile.includes("/") ? autoFile.slice(0, autoFile.lastIndexOf("/")) : "";
  const out: string[] = [];
  const add = (p: string | undefined) => {
    if (p && !out.includes(p)) out.push(p);
  };
  if (raw.startsWith("/")) add(repoPath(raw.slice(1)));
  else {
    // `../x` from the file's folder, resolved by hand (never above the root).
    if (dir) {
      const st: string[] = [];
      let bad = false;
      for (const p of [...dir.split("/"), ...raw.split("/")]) {
        if (p === "..") {
          if (!st.length) bad = true;
          st.pop();
        } else if (p !== "." && p !== "") st.push(p);
      }
      if (!bad) add(repoPath(st.join("/")));
    }
    add(repoPath(raw));
  }
  return out;
}

/** The line (1-based) where a rule's quote stands in a file's text: its first 40 characters, spacing and case ignored. */
export function quoteLine(text: string, quote: string): number | undefined {
  const flat = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const q = flat(quote).replace(/…$/, "").slice(0, 40);
  if ([...q].length < 4) return undefined;
  const i = text.split("\n").findIndex((l) => flat(l).includes(q));
  return i >= 0 ? i + 1 : undefined;
}

/**
 * D946 phase 4: the sections a change touched, from the two texts (code builds the notice from the
 * diff; the model reads the words). The changed run of lines (from the first line that differs to the
 * last), then the Markdown headings it stands under or holds, in the newer text; none when only the
 * part before any heading changed.
 */
export function changedSections(before: string, after: string): string[] {
  const a = before.replace(/\r\n?/g, "\n").split("\n");
  const b = after.replace(/\r\n?/g, "\n").split("\n");
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  if (top === a.length && top === b.length) return [];
  let ea = a.length - 1;
  let eb = b.length - 1;
  while (ea >= top && eb >= top && a[ea] === b[eb]) {
    ea--;
    eb--;
  }
  const heading = (l: string) => /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(l)?.[1]?.trim();
  const out: string[] = [];
  for (let i = Math.min(top, b.length - 1); i >= 0; i--) {
    const h = heading(b[i] ?? "");
    if (h) {
      out.push(h);
      break;
    }
  }
  for (let i = top; i <= eb; i++) {
    const h = heading(b[i] ?? "");
    if (h && !out.includes(h)) out.push(h);
  }
  return out.slice(0, 6);
}
