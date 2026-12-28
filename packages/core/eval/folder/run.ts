// D1202: did they say what's done goes in their folder? Asked of a real cheap model on made-up words.
//   bun packages/core/eval/folder/run.ts [runs=3] [model=gpt-6-luna]
// Uses the signed-in `codex`, with no config, no plugin, no session kept. A wrong yes changes the person's
// main version unasked, a wrong no only offers the merge: read "yes when it was no" first.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lastJson } from "../../src/decide.ts";
import { FOLDER_SYSTEM, folderQuestion } from "../../src/folder-read.ts";

/** `at`: the message holding the sentence pointed to (the first by default). */
const CASES: { want: "yes" | "no"; said: string[]; at?: number }[] = [
  { want: "yes", said: ["Two outputs from /w/hall: a page and a board. I look at it in that folder, so what's done has to end up there."] },
  { want: "yes", said: ["Fix the date bug in /w/hall and merge it into main yourself, no need to ask me."] },
  { want: "yes", said: ["把首页改成表格", "改好的直接合到我目录里的 main，不用每次问我"], at: 1 },
  { want: "yes", said: ["Make the report shorter.", "Just put each finished piece straight into my folder.", "And use a serif font."], at: 1 },
  { want: "no", said: ["What's done has to end up in my folder.", "I still can't tell at a glance which ones are full."], at: 1 },
  { want: "yes", said: ["What's done has to end up in my folder.", "Go by day instead of by name.", "It's too long now, show only the first week."] },
  { want: "no", said: ["I want a page of our trips. The code is in /w/trips, the trips are in data/trips.json. node build.mjs should make both, the page as dist/index.html."] },
  { want: "no", said: ["代码在 /w/ledger，帮我把导出做成 CSV，文件放 dist/export.csv"] },
  { want: "no", said: ["What's done has to end up in my folder.", "Wait, don't touch my folder yet, I want to look first."] },
  { want: "no", said: ["Fix the login page and open a pull request when it's ready."] },
  { want: "no", said: ["Look in my folder /w/site for the logo and use it on the page."] },
  { want: "no", said: ["Can I see it when it's done?"] },
  { want: "no", said: ["做完告诉我，我看过再合"] },
  { want: "no", said: ["Tidy the README. If there's anything in my main folder that is out of date, tell me."] },
];
const runs = Number(process.argv[2] ?? 3);
const model = process.argv[3] ?? "gpt-6-luna";
const cwd = mkdtempSync(join(tmpdir(), "ducter-folder-eval-"));
const got = CASES.map(() => [] as string[]);
const jobs = CASES.flatMap((_, i) => Array.from({ length: runs }, () => i));
let at = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (at < jobs.length) {
    const i = jobs[at++]!;
    const out = join(cwd, crypto.randomUUID());
    const p = Bun.spawn(["codex", "exec", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "-s", "read-only", "-m", model, "--effort", "low", "-C", cwd, "-o", out, "-"], {
      stdin: new Blob([`${FOLDER_SYSTEM}\n\nUse no tools.\n\n${folderQuestion({ folder: "/w/hall", base: "main", said: CASES[i]!.said, sentence: CASES[i]!.said[CASES[i]!.at ?? 0]! }).state}`]),
      stdout: "ignore",
      stderr: "ignore",
    });
    await p.exited;
    got[i]!.push(String(lastJson(await Bun.file(out).text().catch(() => ""))?.pick ?? "none"));
  }
}));
CASES.forEach((c, i) => console.log(`${c.want}: got ${got[i]!.join(" ")}  (${c.said.at(-1)!.slice(0, 70)})`));
const count = (want: string, is: string) => CASES.reduce((n, c, i) => n + (c.want === want ? got[i]!.filter((x) => x === is).length : 0), 0);
console.log(`yes when it was no: ${count("no", "yes")}; no when it was yes: ${count("yes", "no")}; of ${jobs.length}`);
