// D838 (#437): 在对话里找 / Find in the conversation. ⌘F on the wide web, the magnifier in the
// phone's header, and a group in 找什么都行 / Find anything. The home searches the Log's conversation
// streams (words either side said, task cards and reports shown), newest first, 30 a page; a tap
// lands on the message, pages back until it is held, and briefly marks it.
import type { ConvFindHit, ServerFrame } from "@ducter/protocol";
import { useEffect, useRef } from "preact/hooks";
import { A } from "./app.ts";
import { FindField, Toggle, OptionRow } from "./controls.tsx";
import { applyConvFind, CF, resetConvFind } from "./conv-find-state.ts";
import { Snippet } from "./conv-find-mark.tsx";
import { when } from "./format.ts";
import { Sheet } from "./views.tsx";

const t = (key: string, ...args: unknown[]) => A.L.t(key, ...args);

queueMicrotask(() => (A.convFind = { frame: (f) => onConvFindFrame(f), reset: () => resetConvFind() }));

type Result = Extract<ServerFrame, { t: "conv_find_result" }>;

/** Ask the home: the words once they rest, or the next page (beforeSeq). */
export function askConvFind(more = false) {
  const q = CF.q.trim();
  if (!q) return;
  if (more && (!CF.more || CF.loading)) return;
  if (CF.timer) clearTimeout(CF.timer);
  const before = more ? CF.hits.at(-1)?.seq : undefined;
  const send = () => {
    CF.timer = 0;
    CF.asked = `cf${++CF.n}`;
    CF.loading = true;
    A.send({ t: "conv_find", id: CF.asked, q, ...(CF.all ? { partner: "all" as const } : {}), ...(before ? { beforeSeq: before } : {}) });
    A.changed();
  };
  if (more) send();
  else CF.timer = setTimeout(send, 120);
}

/** The home's answer; a stale one is dropped. */
export function onConvFindFrame(f: Result) {
  if (applyConvFind(f)) A.changed();
}

function whoOf(h: ConvFindHit): string {
  return h.who === "you" ? t("reply.you") : A.nameOf(h.partner);
}

/** A tap lands on the message, in the partner it is in, paging back as needed. */
export function openConvHit(h: ConvFindHit) {
  CF.opened = true;
  CF.landing = true;
  A.sheet = null;
  A.openAtSeq(h.seq, h.partner);
}

/** The sheet: one shared find field, the all-partners switch, the hits. */
export function ConvFindSheet() {
  const ref = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  useEffect(() => {
    if (CF.q.trim()) askConvFind();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const q = CF.q.trim();
  const at = Math.min(CF.at, Math.max(0, CF.hits.length - 1));
  const keys = (e: KeyboardEvent) => {
    if (!CF.hits.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      CF.at = (CF.at + (e.key === "ArrowDown" ? 1 : CF.hits.length - 1)) % CF.hits.length;
      A.changed();
    }
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      openConvHit(CF.hits[at]!);
    }
  };
  const nearBottom = (el: HTMLElement) => el.scrollTop + el.clientHeight > el.scrollHeight - 180;
  return (
    <Sheet
      label={t("convfind.label")}
      frameClass="conv-find-sheet"
      resetKey={q}
      onClose={() => {
        if (CF.opened && !CF.landing) A.toLatestConversation();
      }}
    >
      <div class="cf-head">
        <h2 class="cf-title">{t("convfind.label")}</h2>
        <FindField
          id="conv-find"
          class="cf-field"
          inputRef={ref}
          value={CF.q}
          label={t("convfind.field")}
          onInput={(v) => {
            CF.q = v;
            CF.at = 0;
            CF.hits = [];
            CF.more = false;
            A.changed();
            askConvFind();
          }}
          onKeyDown={keys}
        />
        {A.manyPartners() && (
          <div class="cf-all">
            <Toggle
              label={t("convfind.all")}
              help={t("convfind.all.help")}
              checked={CF.all}
              onChange={(v) => {
                CF.all = v;
                CF.at = 0;
                CF.hits = [];
                CF.more = false;
                A.changed();
                askConvFind();
              }}
            />
          </div>
        )}
      </div>
      <div
        class="cf-results"
        ref={list}
        role="listbox"
        aria-label={t("convfind.label")}
        onScroll={(e) => {
          if (nearBottom(e.currentTarget as HTMLElement)) askConvFind(true);
        }}
      >
        {!q && <p class="cf-hint">{t("convfind.hint")}</p>}
        {q && CF.loading && !CF.hits.length && <p class="cf-hint" role="status">{t("convfind.looking")}</p>}
        {q && !CF.loading && !CF.hits.length && (
          <div class="cf-none" role="status">
            <p class="cf-none-say">{t("convfind.none", q)}</p>
            <p class="cf-none-hint">{CF.backTo ? t("convfind.back", when(A.L, CF.backTo)) : t("convfind.none.hint")}</p>
          </div>
        )}
        {CF.hits.map((h, i) => (
          <OptionRow key={`${h.partner}:${h.seq}`} class="cf-hit" at={i === at} onClick={() => openConvHit(h)} onHover={() => i !== CF.at && ((CF.at = i), A.changed())}>
            <span class="cf-meta">
              <b class="cf-who">{whoOf(h)}</b>
              <span class="cf-when">{when(A.L, h.ts)}</span>
            </span>
            <span class="cf-line" dir="auto">
              <Snippet text={h.snippet} marks={h.marks} />
            </span>
          </OptionRow>
        ))}
        {q && !CF.loading && CF.hits.length > 0 && CF.backTo && <p class="cf-hint">{t("convfind.back", when(A.L, CF.backTo))}</p>}
        {q && CF.loading && CF.hits.length > 0 && (
          <p class="cf-hint" role="status">
            {t("convfind.looking")}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/** ⌘F (Ctrl+F) in the conversation: this find, never the browser's. */
export function convFindKey(e: KeyboardEvent): boolean {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f") return false;
  if (A.route.name !== "conv") return false;
  e.preventDefault();
  A.openConvFind();
  return true;
}
