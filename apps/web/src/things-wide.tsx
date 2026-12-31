// D1263 (design/tasks-page.md §4b): the wide window by the things the person asked for. The list stands once, at the
// left, as the phone's page: the same things in the same order. Beside it is what is open: a thing, an Auto's page, or
// the conversation when nothing is. So one goes through what needs an answer without losing the place.
// A home that doesn't know things, and a fold in view, keep the two panes and All tasks (main.tsx).
import { useEffect, useRef } from "preact/hooks";
import { A } from "./app.ts";
import { SidebarApps } from "./apps-shelf.tsx";
import { FullTop, KeepPane, NewMenu, SidebarButton } from "./board.tsx";
import { useBarTight, barKey, TaskHeadActs } from "./task-head.tsx";
import { FindOpener } from "./controls.tsx";
import { BesideButton, CarryGhost, DeskRow, layoutName } from "./desk.tsx";
import { K } from "./keep.tsx";
import { keyHint } from "./keys-label.ts";
import { OnHandList, PastLinks } from "./onhand.tsx";
import { SB, sidebarStands, thingMenu, ThingMenu } from "./sidebar.tsx";
import { type Task } from "./store.ts";
import { ThingsTools } from "./things.tsx";
import { TaskMenu } from "./task-menu.tsx";
import { Conversation, stateSentenceOf } from "./views.tsx";

const t = (key: string, ...args: unknown[]) => A.L.t(key, ...args);

/** The list, on the deeper ground: Find and ＋, the partner's sentence, the things, and the way to what is past. */
function ThingsSide() {
  const box = useRef<HTMLDivElement>(null);
  const on = A.route.name === "task" ? A.route.id : K.open;
  // What is opened from anywhere else is brought into sight in the list.
  useEffect(() => box.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ block: "nearest" }), [on]);
  return (
    <nav class="sb tw" aria-label={t("nav.onhand")}>
      <div class="tw-top">
        <FindOpener label={t("palette.label")} keys={keyHint("⌘K")} onClick={() => A.command("switch")} />
        <ThingsTools side />
        <NewMenu />
      </div>
      <div class="sb-list">
        <div class="sb-in tw-in" ref={box} onContextMenu={thingMenu}>
          <OnHandList room="side" aside />
          <SidebarApps />
        </div>
        <span class="sb-fade" aria-hidden="true" />
      </div>
      <div class="tw-foot">
        <PastLinks />
      </div>
      <ThingMenu />
      <CarryGhost />
    </nav>
  );
}

/** bench: the open task's workbench stands at the right; tight: it takes the list's place, as there is no room for both. */
export function ThingsFull({ width, bench, tight }: { width: number; bench: boolean; tight: boolean }) {
  const r = A.route;
  const row = useRef<HTMLDivElement>(null);
  const it: Task | undefined = r.name === "task" ? A.S.tasks.get(r.id) : undefined;
  const layout = r.name === "task" ? layoutName() : "";
  const narrow = useBarTight(row, `${barKey(it)}|${layout}`, !!it && !layout);
  SB.tight = r.name === "task" && !layout && tight;
  const side = sidebarStands();
  const keep = r.name === "onhand" && !!K.open;
  // One place with one address: a task beside the list is the whole screen's, and the list alone is the conversation's.
  useEffect(() => {
    if (r.name === "task" && !r.full) A.go({ ...r, full: true }, true);
    else if (r.name === "onhand" && !K.open) A.go({ name: "conv" }, true);
  }, [r.name, r.name === "task" ? r.id : "", K.open]);
  return (
    <div class={`sb-board tw-board${side ? "" : " folded"}`} ref={row}>
      {side && <ThingsSide />}
      <section class={`tw-pane${r.name === "conv" ? " pane conv" : ""}`} aria-label={r.name === "task" ? undefined : keep ? t("keep.section") : t("nav.conversation")}>
        {r.name === "task" ? (
          <>
            <FullTop task={it} layout={layout} pane>
              {!side && <SidebarButton />}
              {it && !layout && !narrow && <TaskHeadActs task={it} />}
              <BesideButton />
              {it && !layout && <TaskMenu task={it} state={stateSentenceOf(it)} />}
            </FullTop>
            <DeskRow width={width} bench={bench} tight={narrow} />
          </>
        ) : keep ? (
          <>
            <FullTop pane>{!side && <SidebarButton />}</FullTop>
            <KeepPane />
          </>
        ) : (
          <Conversation />
        )}
      </section>
    </div>
  );
}
