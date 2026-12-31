// 添加文件夹 / Add a folder (D455), from Tasks's project column: one sheet, the computer first
// (the home, each reachable computer that does its tasks; the one the latest work was on already
// chosen), then the folder there: chosen in that computer's own folders, listed by that computer
// through Ducter (the browser can't reach a disk, so every computer is looked through the same
// way), cloned there from a Git address, or new. The ways are the New task card's own panels.
// D457: each computer is its own small clay (its drawn device, its name, its state), home first;
// the ways are one segmented track; the browser is an instrument (breadcrumb, keys); the button
// says what will happen, on which computer.
import { useEffect } from "preact/hooks";
import type { DeviceView } from "@ducter/protocol";
import { A, placeKey, placeLine } from "./app.ts";
import { Btn, MenuRow, Seg } from "./controls.tsx";
import { CloneField, Folder, FolderBrowser, NewFolderField, Plus } from "./newtask.tsx";
import { leftIn } from "./transcript.tsx";
import { SheetFrame } from "./sheet-frame.tsx";
import { useSheetMotion } from "./sheetmotion.ts";
import { GhSignIn } from "./gh-signin.tsx";
import { deviceArt } from "./devcard.tsx";

const t = (key: string, ...args: unknown[]) => A.L.t(key, ...args);

const WAYS = ["choose", "clone", "new"] as const;

/** A computer's one state word in the sheet: the home says Ducter runs there; the others awake or asleep. */
export function afStateWord(d: DeviceView): string {
  if (d.home) return t("addfolder.dev.home", A.S.personaName || "Ducter");
  return t(d.state === "asleep" ? "device.state.asleep" : "device.state.awake");
}

/** D457: the computers a folder can go on, home first, then as the home lists them. */
export function afOrder(cs: DeviceView[]): DeviceView[] {
  return [...cs.filter((c) => c.home), ...cs.filter((c) => !c.home)];
}

function DeviceTile({ d, on }: { d: DeviceView; on: boolean }) {
  return (
    <button class={`adf-dev${on ? " on" : ""}`} role="radio" aria-checked={on} aria-label={`${d.name}, ${afStateWord(d)}`} onClick={() => !on && A.afPick(d.id)}>
      <img class="adf-dev-art" src={deviceArt(d)} alt="" aria-hidden="true" draggable={false} />
      <span class="adf-dev-t">
        <b>{d.name}</b>
        <small>{afStateWord(d)}</small>
      </span>
    </button>
  );
}

export function AddFolderSheet() {
  const { sheet, body, scrim, close } = useSheetMotion(() => A.closeAddFolder());
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  const nt = A.nt;
  const ok = afOrder(A.ntBrowsable());
  const old = A.ntBrowsable(true);
  const d = A.addf.device;
  // D472: opened from a task that couldn't start: the folder chosen here is where it starts.
  const forTask = A.addf.forTask ? A.S.tasks.get(A.addf.forTask) : undefined;
  // D1283: opened from an Auto's card: the projects known on that computer first, any other folder behind them.
  const forAsk = A.addf.forAsk ? A.S.decisions.get(A.addf.forAsk) : undefined;
  const auto = forAsk?.routineId ? A.S.routines().find((r) => r.routineId === forAsk.routineId)?.name : undefined;
  const known = forAsk && A.addf.known ? A.afKnown() : [];
  // D1266: one that works already starts over there; what it changed is never lost, nor carried along.
  const left = forTask ? leftIn(forTask) : "";
  const head = forAsk || forTask ? t("cant.pick.title") : t("addfolder.title");
  return (
    <SheetFrame label={head} class="newtask addfolder" frame={sheet} body={body} scrim={scrim} onScrim={close}>
      <h2>{head}</h2>
      {auto && <p class="adf-for">{t("cant.pick.sub", auto)}</p>}
      {forTask && <p class="adf-for">{left ? t("cant.pick.over", forTask.card?.title ?? "", left) : t("cant.pick.sub", forTask.card?.title ?? "")}</p>}
      {ok.length + old.length > 1 && (
        <div class="adf-computers">
          <small class="adf-h">{t("addfolder.computer")}</small>
          <div class="adf-devs" role="radiogroup" aria-label={t("addfolder.computer")}>
            {ok.map((c) => (
              <DeviceTile key={c.id} d={c} on={c.id === d} />
            ))}
          </div>
          {old.map((c) => (
            <div key={c.id} class="nt-empty small sub">
              {t("newtask.old", c.name)}
            </div>
          ))}
        </div>
      )}
      {known.length > 0 && (
        <div class="nt-list af-known" role="radiogroup" aria-label={head}>
          {known.map((p) => (
            <MenuRow key={placeKey(p.place)} label={p.name || placeLine(p).path} on={false} onClick={() => A.afPlaced(p)}>
              <Folder />
              <span class="mr-t">
                <b>{p.name || placeLine(p).path}</b>
                <code>{placeLine(p).path}</code>
              </span>
            </MenuRow>
          ))}
          <MenuRow key="other" label={t("addfolder.other")} on={false} onClick={() => ((A.addf.known = false), A.changed())}>
            <Plus />
            <span class="mr-t">
              <b>{t("addfolder.other")}</b>
            </span>
          </MenuRow>
        </div>
      )}
      {!known.length && <><div class="adf-ways">
        <Seg label={t("addfolder.title")} value={A.addf.way} options={WAYS.map((w) => ({ v: w, label: t(`addfolder.way.${w}`) }))} onPick={(w) => A.afWay(w)} />
      </div>
      <div class="af-body">
        {nt.list === "gh" && nt.ghPanel ? <GhSignIn which="nt" /> : nt.list === "newfolder" && nt.newFolder ? <NewFolderField /> : nt.list === "clone" && nt.clone ? <CloneField /> : nt.browse ? <FolderBrowser /> : null}
        {nt.err && <div class="nt-err" role="status">{nt.err}</div>}
      </div></>}
      {/* D1016: every sheet has a way out a finger can see (an iPad has no Escape, its scrim is a margin).
          D1266: a folder that came from their words may be none at all. */}
      <div class="af-foot">
        {forTask && !!(forTask.card?.placeBy || forTask.card?.placing) && <Btn kind="text" label={t("newtask.nowhere")} about={head} onClick={() => A.afPlaced({ place: { kind: "none" }, name: "" })} />}
        <Btn kind="secondary" class="sheet-close" label={t("sheet.close")} onClick={close} />
      </div>
    </SheetFrame>
  );
}
