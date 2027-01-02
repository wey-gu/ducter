// D1284: coming back. 你不在的时候 / While you were away: what waits for the person first (its card, views.tsx), then
// one row per thing, what changed and what ended first, then one line for all that goes on. While the person is
// there, no block: the newest folded words are one quiet line at the conversation's end, in room it always has.
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { AWAY_SHOWN, awayRest, awayRows, awayWords, type AwayAt, type AwayRow } from "@ducter/protocol/src/away.ts";
import { plainWords } from "@ducter/protocol/src/reply.ts";
import { A } from "./app.ts";
import { Btn, Chev, FoldRow, MarkRow } from "./controls.tsx";
import { markdown } from "./markdown.ts";
import { RowMark, TaskMark } from "./row.tsx";
import { LANE } from "./store.ts";

const t = (key: string, ...args: unknown[]) => A.L.t(key, ...args);

const clock = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function markOf(r: AwayRow): ComponentChildren {
  if (r.mark === "changed") return <RowMark k="changed" />;
  if (r.mark === "done") return <RowMark k="new" />;
  if (r.mark === "failed") return <RowMark k="failed" />;
  const x = r.taskId ? A.S.tasks.get(r.taskId) : undefined;
  return x ? <TaskMark x={x} rest /> : <RowMark k="going" />;
}

const wordOf = (r: AwayRow) => (r.mark === "changed" ? t("back.changed") : r.mark === "done" ? t("subject.done") : r.mark === "failed" ? t("subject.failed") : undefined);
const wordsOf = (l: AwayAt) => plainWords(awayWords(l));

/** The rows they opened, kept while the message above them is written again. */
const opened = new Set<string>();

function Row({ r }: { r: AwayRow }) {
  const k = `${r.stand.at(-1)!.seq}`;
  const [open, setOpen] = useState(opened.has(k));
  const set = (o: boolean) => (o ? opened.add(k) : opened.delete(k), setOpen(o));
  const [newest, ...beside] = r.stand;
  const was = r.stand.find((l) => l.body.was)?.body.was;
  const word = wordOf(r);
  const full = r.stand.filter((l) => awayRest(l));
  const more = full.length > 0 || r.behind.length > 0;
  const openTask = r.taskId && A.S.tasks.get(r.taskId) ? () => A.openTaskPage(r.taskId!) : undefined;
  return (
    <MarkRow
      mark={markOf(r)}
      title={r.title || newest!.body.line}
      word={word}
      tone={r.mark}
      line={r.title ? wordsOf(newest!) : undefined}
      whole={!!newest!.body.own}
      also={[...beside.map(wordsOf), ...(was ? [t("back.was", was)] : [])]}
      open={open}
      onClick={() => (more ? set(!open) : openTask?.())}
    >
      {full.map((l) => (
        <div key={l.seq} class="md" dir="auto" dangerouslySetInnerHTML={{ __html: markdown(awayRest(l), t("reply.copy")) }} />
      ))}
      {r.behind.length > 0 && (
        <ul class="away-was">
          {r.behind.map((l) => (
            <li key={l.seq}>
              <time>{clock(l.ts)}</time>
              <span dir="auto">{l.body.line}</span>
            </li>
          ))}
        </ul>
      )}
      {openTask && (
        <div class="btns">
          <Btn kind="secondary" label={t("back.open")} onClick={openTask} />
        </div>
      )}
    </MarkRow>
  );
}

/** What goes on without them, in one line; a tap opens Tasks. */
function underWay(rows: AwayRow[]): string | undefined {
  const here = new Set(rows.flatMap((r) => r.taskId ?? []));
  const b = A.S.board();
  const n = (lane: number) => b.lanes[lane]!.filter((x) => !here.has(x.id)).length;
  const working = n(LANE.working);
  const waiting = n(LANE.waiting);
  if (!working && !waiting) return undefined;
  if (!waiting) return A.L.n("back.working", working, working);
  if (!working) return A.L.n("back.waiting", waiting, waiting);
  return t("back.both", working, waiting);
}

export function AwayBlock({ lines, asked }: { lines: AwayAt[]; /** Tasks whose question stands right above. */ asked?: string[] }) {
  const [all, set] = useState(false);
  const rows = awayRows(lines).filter((r) => !r.taskId || !asked?.includes(r.taskId));
  // One more is as short as the line that would say so.
  const shown = all || rows.length <= AWAY_SHOWN + 1 ? rows : rows.slice(0, AWAY_SHOWN);
  const rest = underWay(rows);
  if (!rows.length) return null;
  return (
    <div class="things away" role="group" aria-label={t("living.away")}>
      {shown.map((r) => (
        <Row key={r.subject} r={r} />
      ))}
      {shown.length < rows.length && <FoldRow label={t("back.more", rows.length - shown.length)} open={false} onClick={() => set(true)} />}
      {rest && <FoldRow label={rest} onClick={() => A.goTasks()} />}
    </div>
  );
}

/** They are here: the newest folded words, at the end, in room the conversation keeps free, so nothing moves. */
export function NowLine({ l }: { l: AwayAt }) {
  const b = l.body;
  const go = b.taskId && A.S.tasks.get(b.taskId) ? () => A.openTaskPage(b.taskId!) : undefined;
  return (
    <button type="button" class="now-line" disabled={!go} onClick={go}>
      <span class="now-in" key={l.seq}>
        {b.title && <b dir="auto">{b.title}</b>}
        <span dir="auto">{b.line}</span>
      </span>
      {go && <Chev />}
    </button>
  );
}
