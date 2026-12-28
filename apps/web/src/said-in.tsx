// D-PENDING: where the person's words were written, when it wasn't in Ducter. One quiet line over
// the first of a run of messages from one chat app: the app's own mark and 来自 Slack / via Slack,
// in the muted ink. When the app's thread came along (D580, `user_msg.thread`), 前面 6 条 / 6 earlier
// messages unfolds what was said there before these words, as plain text under who said it: outside
// data, so never Markdown, never a link and never the partner's bubble. Nothing for words typed in
// Ducter. The Mac's: apps/desktop/internal/views/saidin.go.
import { useState } from "preact/hooks";
import type { Bodies } from "@ducter/protocol";
import { A } from "./app.ts";
import { BrandMark } from "./brand.tsx";
import { Btn } from "./controls.tsx";
import { foldAt, saidApp, threadCount } from "./said-in-run.ts";

const t = (key: string, ...args: unknown[]) => A.L.t(key, ...args);

type Said = NonNullable<NonNullable<Bodies["user_msg"]["thread"]>["said"]>[number];
const whoSaid = (s: Said) => (s.who === "user" ? t("recall.thread.you") : s.name || (s.who === "ducter" ? A.S.personaName : t("chats.thread.someone")));

/** The line over the words; `u` was written in a chat app (saidApp). */
export function SaidIn({ u }: { u: Bodies["user_msg"] }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const kind = saidApp(u);
  if (!kind) return null;
  const app = t(`chats.${kind}`);
  const said = u.thread?.said ?? [];
  const n = threadCount(u);
  const from = all ? 0 : foldAt(said.length);
  return (
    <div class="said-in">
      <div class="said-in-line">
        <span class="said-in-app">
          <BrandMark name={kind} size={14} />
          <span>{t("chats.via", app)}</span>
        </span>
        {n > 0 && <Btn kind="text" size="sm" class="said-in-more flush" chev expanded={open} label={n === 1 ? t("chats.thread.before.one") : t("chats.thread.before", String(n))} about={app} onClick={() => setOpen(!open)} />}
      </div>
      {open && (
        <div class="said-in-thread" role="group" aria-label={t("chats.thread.about", app)}>
          {from > 0 && <Btn kind="text" size="sm" class="said-in-more flush" label={t("chats.thread.more", String(from))} about={app} onClick={() => setAll(true)} />}
          {/* The bound left some out (D580): they are where they were written. */}
          {from === 0 && !!u.thread?.more && <p class="said-in-left">{t("chats.thread.left", String(u.thread.more), app)}</p>}
          {said.slice(from).map((s, i) => (
            <div class="said-in-one" key={from + i}>
              <b dir="auto">{whoSaid(s)}</b>
              <p dir="auto">{s.text}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
