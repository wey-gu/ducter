// D815: 说一声就改 / a setting changed by saying it. The quiet line under the partner's reply
// that says what the partner did with a setting (core setting-talk.ts), in the Noted line's look
// (D329, D444: `proof noted-line`, one `qlink` action), shown while the person hasn't spoken since:
//   set     改好了「免打扰」 , 23:00 到 08:00, 撤销 (each its own element; Undo goes back through Settings' write)
//   undone  改回去了「免打扰」
//   device  each device's own (the look, the interface language, an opened task's density, reading
//           aloud; D866). On the page the words were sent from it changes as the line
//           arrives: 这台改好了「界面语言」, English, 撤销 (back to what this page had), then
//           这台改回去了「界面语言」. On any other device: 「界面语言」每台设备各自设, 这台用英文 (on the
//           tap), or 这台：English when it already is.
//   kept    记下了：推送它自己的分支不用先问, 在所有任务里, 收回 (D1282: the step and how wide, Settings' own words)
//   where   「Telegram」要你自己在设置里弄, 在设置里打开 (D663's jump, landed on its row)
// The words name the setting as its pane draws it (setfind.ts's index), never words from the home.
import type { Bodies, LogEvent } from "@ducter/protocol";
import { DEVICE_VALUES } from "@ducter/protocol/src/setting-talk.ts";
import { A, type UiLang } from "./app.ts";
import type { Entry } from "./store.ts";
import { spoken } from "./format.ts";
import { entryTitle, jumpTo, SET_INDEX } from "./setfind.ts";
import { savedDensity, savedPaper, setDensity, setPaper, type Density } from "./settings-more.tsx";
import { readbackOn, setReadbackOn } from "./voice.tsx";
import { standingStep, standingWhere } from "./partner-story.tsx";
import type { Paper } from "./theme.ts";

const t = (key: string, ...args: unknown[]) => A.L.t(key, ...args);
type Line = Bodies["setting_said"] & { seq: number };

/** The setting lines answering the same message as e, under the last partner message that answers it, while fresh. */
export function setLinesFor(e: Entry): Line[] {
  const replyTo = e.ai?.replyTo ?? e.job?.ack?.replyTo;
  if (replyTo == null) return [];
  const S = A.S;
  const last = [...S.channel].reverse().find((x) => (x.ai?.replyTo ?? x.job?.ack?.replyTo) === replyTo);
  if (last !== e) return [];
  return S.setLines.filter((n) => n.replyTo === replyTo && n.did !== "undone" && S.lastUserSeq < n.seq && (n.kept || SET_INDEX.some((x) => x.id === n.id)));
}

/** A device's own setting as this page keeps it: its value now, the write its Settings row makes, the value's words. */
interface Own {
  now(): string;
  set(v: string): void;
  label(v: string): string;
}
const langKey = (v: string) => (v === "system" ? "auto" : v);
const OWN: Record<string, Own> = {
  theme: { now: () => savedPaper(), set: (v) => setPaper(v as Paper), label: (v) => t(`settings.look.mode.${v}`) },
  uilang: { now: () => (A.uiLang === "auto" ? "system" : A.uiLang), set: (v) => A.setUiLang(langKey(v) as UiLang), label: (v) => t(`settings.lang.${langKey(v)}`) },
  density: { now: () => savedDensity(), set: (v) => setDensity(v as Density), label: (v) => t(`density.${v}`) },
  readback: { now: () => (readbackOn() ? "on" : "off"), set: (v) => setReadbackOn(v === "on"), label: (v) => t(v === "on" ? "setfind.on" : "setfind.off") },
};
const ownTo = (n: Line) => (OWN[n.id] && n.to && DEVICE_VALUES[n.id]?.includes(n.to) ? n.to : undefined);

/** The lines this page changed by itself (seq → the value it had, for Undo), and those taken back. */
const changedHere = new Map<number, string>();
const backHere = new Set<number>();

/**
 * After new events: a device line answering words this page sent changes this page at once, once.
 * Another page, a reload or a chat app's words never match, so there the line offers the tap.
 */
export function applyOwnLines(events: LogEvent[]) {
  for (const ev of events) {
    if (ev.kind !== "setting_said" || changedHere.has(ev.seq)) continue;
    const n = { ...(ev.body as Bodies["setting_said"]), seq: ev.seq };
    const to = n.did === "device" ? ownTo(n) : undefined;
    if (!to || n.replyTo == null) continue;
    const asked = A.S.channel.find((e) => e.user && e.ev.seq === n.replyTo)?.user;
    if (!A.sentHere(asked?.clientId)) continue;
    const own = OWN[n.id]!;
    changedHere.set(n.seq, own.now());
    if (own.now() !== to) own.set(to);
  }
}

A.ownLines = applyOwnLines;

const undoneOf = (seq: number) => A.S.setLines.some((n) => n.did === "undone" && n.of === seq);

export function SetLine({ n }: { n: Line }) {
  // D1282: a permission just kept: the step and exactly how wide, as Settings says it; 收回 is Settings' own word for it.
  if (n.did === "kept" && n.kept) {
    const step = standingStep(n.kept);
    const where = standingWhere(n.kept);
    if (undoneOf(n.seq))
      return (
        <div class="proof noted-line undone set-said">
          <span class="mk">{t("standing.revoked")}</span>
        </div>
      );
    return (
      <div class="proof noted-line set-said kept">
        <span class="mk">{t("setsaid.kept", step)}</span>
        <span class="wide">
          {where && <span class="nq">{where}</span>}
          <button class="qlink" aria-label={spoken(A.L, t("standing.revoke"), step)} onClick={() => A.send({ t: "setting_undo", seq: n.seq })}>
            {t("standing.revoke")}
          </button>
        </span>
      </div>
    );
  }
  const e = SET_INDEX.find((x) => x.id === n.id)!;
  const title = entryTitle(e);
  // D1073 (#782): rules dropped because the person said so: each rule in its own words, Undo puts them back.
  if (n.did === "removed") {
    const words = (n.rules ?? []).map((r) => (
      <span class="nq" key={r}>
        {t("setsaid.rule", r)}
      </span>
    ));
    if (undoneOf(n.seq))
      return (
        <div class="proof noted-line undone set-said">
          <span class="mk">{t("setsaid.restored")}</span>
          {words}
        </div>
      );
    return (
      <div class="proof noted-line set-said">
        <span class="mk">{t("setsaid.removed")}</span>
        {words}
        <button class="qlink" aria-label={spoken(A.L, t("setsaid.undo"), t("setsaid.removed"))} onClick={() => A.send({ t: "setting_undo", seq: n.seq })}>
          {t("setsaid.undo")}
        </button>
      </div>
    );
  }
  if (n.did === "set") {
    if (undoneOf(n.seq))
      return (
        <div class="proof noted-line undone set-said">
          <span class="mk">{t("setsaid.undone", title)}</span>
        </div>
      );
    const value = e.value?.() ?? "";
    return (
      <div class="proof noted-line set-said">
        <span class="mk">{t("setsaid.set", title)}</span>
        {value && <span class="nq">{value}</span>}
        <button class="qlink" aria-label={spoken(A.L, t("setsaid.undo"), title)} onClick={() => A.send({ t: "setting_undo", seq: n.seq })}>
          {t("setsaid.undo")}
        </button>
      </div>
    );
  }
  const to = n.did === "device" ? ownTo(n) : undefined;
  if (to) {
    const own = OWN[n.id]!;
    const was = changedHere.get(n.seq);
    if (was !== undefined && backHere.has(n.seq))
      return (
        <div class="proof noted-line undone set-said">
          <span class="mk">{t("setsaid.device.back", title)}</span>
        </div>
      );
    if (was !== undefined && was !== to)
      return (
        <div class="proof noted-line set-said">
          <span class="mk">{t("setsaid.device.here", title)}</span>
          <span class="nq">{own.label(to)}</span>
          <button class="qlink" aria-label={spoken(A.L, t("setsaid.undo"), title)} onClick={() => (backHere.add(n.seq), own.set(was))}>
            {t("setsaid.undo")}
          </button>
        </div>
      );
    return (
      <div class="proof noted-line set-said">
        <span class="mk">{t("setsaid.device", title)}</span>
        {own.now() === to ? (
          <span class="nq">{t("setsaid.device.now", own.label(to))}</span>
        ) : (
          <button class="qlink" onClick={() => own.set(to)}>
            {t(`setsaid.device.go.${n.id}.${to}`)}
          </button>
        )}
      </div>
    );
  }
  return (
    <div class="proof noted-line set-said">
      <span class="mk">{t("setsaid.where", title)}</span>
      <button class="qlink" aria-label={spoken(A.L, t("setsaid.where.go"), title)} onClick={() => jumpTo(e)}>
        {t("setsaid.where.go")}
      </button>
    </div>
  );
}

/** The fresh setting lines under one reply. */
export function SetLines({ e }: { e: Entry }) {
  const ls = setLinesFor(e);
  if (!ls.length) return null;
  return (
    <>
      {ls.map((n) => (
        <SetLine key={n.seq} n={n} />
      ))}
    </>
  );
}
