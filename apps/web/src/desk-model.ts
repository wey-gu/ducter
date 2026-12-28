// D1092, D1154: a group's layout as data: which layout a task stands in, its columns of tabs, which tab
// is in front, a tab moved, and where something dropped goes. Pure: desk.tsx draws it and the tests read
// it. The Mac lays the same (apps/desktop/internal/views/deskmodel.go).
import { cleanCols, FOCUS_COLS, focusCols, foldCols, sameRef, type SidebarRef, type SidebarView, type TaskGroupView } from "@ducter/protocol";

/** What stands on the right: a group in its layout, or one task on its own. */
export interface Desk {
  /** "task:<id>" or "group:<id>"; two tasks still on their way to a group: "pair:<id>". */
  key: string;
  group?: TaskGroupView;
  /** Its columns, whole, whatever the window's width. */
  cols: string[][];
}

/** Two tasks just put side by side, until the home has made their group. */
export type Pair = { ids: [string, string]; cols: string[][] };
/** A task just put in a group, until the home says so. */
export type Joining = { id: string; groupId: string };
/** What this device asked for and the home hasn't said yet. */
export interface Ahead {
  pair?: Pair;
  joining?: Joining;
  layouts?: Record<string, string[][]>;
  /** Taken out of its group a moment ago. */
  out?: Joining;
}

export const groupTasks = (g: Pick<TaskGroupView, "members">): string[] => g.members.flatMap((m) => ("taskId" in m ? [m.taskId] : []));

/** A group's columns; `known` leaves out what can't be opened (dropped, or a task this device never heard of). */
export function groupDesk(g: TaskGroupView, sv: Pick<SidebarView, "layouts">, ahead: Ahead = {}, known: (id: string) => boolean = () => true): Desk {
  let ids = groupTasks(g);
  const { joining: j, out } = ahead;
  if (j) ids = j.groupId === g.id ? (ids.includes(j.id) ? ids : [...ids, j.id]) : ids.filter((x) => x !== j.id);
  if (out?.groupId === g.id) ids = ids.filter((x) => x !== out.id);
  return { key: `group:${g.id}`, group: g, cols: focusCols(ahead.layouts?.[g.id] ?? sv.layouts?.[g.id], ids.filter(known)) };
}

/** How the opened task stands: in its group's layout when that holds two or more, else on its own. */
export function deskOf(id: string, groups: TaskGroupView[], sv: Pick<SidebarView, "layouts">, ahead: Ahead = {}, known?: (id: string) => boolean): Desk {
  if (ahead.pair?.ids.includes(id)) return { key: `pair:${ahead.pair.ids[0]}`, cols: ahead.pair.cols };
  for (const g of groups) {
    const d = groupDesk(g, sv, ahead, known);
    const all = d.cols.flat();
    if (all.length > 1 && all.includes(id)) return d;
  }
  return { key: `task:${id}`, cols: [[id]] };
}

/** Whether it has tabs: one task alone has none. */
export const isLayout = (d: Desk) => d.cols.flat().length > 1;

/** The pinned tasks, and the pinned groups' own in the order they stand: a phone's one row of tabs, each
 *  once. starts: the tabs a group begins at, or that stand first after one, where a hairline parts them. */
export function pinRow(desks: Desk[]): { tabs: string[]; starts: Set<string> } {
  const tabs: string[] = [], starts = new Set<string>();
  let before: Desk | undefined;
  for (const d of desks) {
    const mine = d.cols.flat().filter((id) => !tabs.includes(id));
    if (!mine.length) continue;
    if (before && (before.group || d.group)) starts.add(mine[0]!);
    tabs.push(...mine);
    before = d;
  }
  return { tabs, starts };
}

/** The tab in front of a column: the one this device looked at last, else the first. recent: newest last. */
export function frontOf(col: string[], recent: string[]): string {
  for (let i = recent.length - 1; i >= 0; i--) if (col.includes(recent[i]!)) return recent[i]!;
  return col[0]!;
}

/** The columns a width shows, each with its tab in front; the opened task is always in front of its own. */
export function shownCols(cols: string[][], room: number, open: string, recent: string[]): { tabs: string[]; front: string }[] {
  return foldCols(cols, room).map((tabs) => ({ tabs, front: tabs.includes(open) ? open : frontOf(tabs, recent) }));
}

/** Where a tab goes: before or after another tab (in that one's own column), or a new column at the end. */
export type TabTo = { before: string } | { after: string } | "new";

/** The columns after a tab moved, or one more came; the same columns when nothing would change. */
export function moveTab(cols: string[][], id: string, to: TabTo): string[][] {
  const rest = cols.map((c) => c.filter((x) => x !== id));
  if (to === "new") {
    if (rest.filter((c) => c.length).length < FOCUS_COLS) return cleanCols([...rest, [id]]);
    // Three stand already: one more is a tab of the last; one that is there stays where it is.
    if (cols.some((c) => c.includes(id))) return cols;
    return cleanCols([...rest.slice(0, -1), [...rest.at(-1)!, id]]);
  }
  const next = "before" in to ? to.before : to.after;
  if (next === id) return cols;
  const col = rest.find((c) => c.includes(next));
  if (!col) return cols;
  col.splice(col.indexOf(next) + ("after" in to ? 1 : 0), 0, id);
  return cleanCols(rest);
}

/** The tab that takes the front when one leaves: its neighbour in the column, else the nearest column's. */
export function neighbour(cols: string[][], id: string): string | undefined {
  const at = cols.findIndex((c) => c.includes(id));
  if (at < 0) return cols[0]?.[0];
  const c = cols[at]!;
  const i = c.indexOf(id);
  return c[i + 1] ?? c[i - 1] ?? cols[at - 1]?.[0] ?? cols[at + 1]?.[0];
}

/** A pin or an unpin just sent, that the home may not have said back yet. */
export type PinSent = { on: boolean; ref: SidebarRef; before?: SidebarRef };
/** The pins as they are once the home has done what was sent: an Undo pressed at once goes by these, never by a pin that is on its way out. */
export function pinsAfter(home: SidebarRef[], sent: PinSent[]): SidebarRef[] {
  let pins = home;
  for (const s of sent) {
    const has = pins.some((p) => sameRef(p, s.ref));
    if (has === s.on) continue;
    if (!s.on) pins = pins.filter((p) => !sameRef(p, s.ref));
    else {
      const at = s.before ? pins.findIndex((p) => sameRef(p, s.before!)) : -1;
      pins = at < 0 ? [...pins, s.ref] : [...pins.slice(0, at), s.ref, ...pins.slice(at)];
    }
  }
  return pins;
}

/** The pins to put back so they read as they did: each missing one with the pin it stood before. */
export function repins(was: SidebarRef[], now: SidebarRef[]): { ref: SidebarRef; before?: SidebarRef }[] {
  const have = [...now];
  const out: { ref: SidebarRef; before?: SidebarRef }[] = [];
  for (let i = was.length - 1; i >= 0; i--) {
    if (have.some((p) => sameRef(p, was[i]!))) continue;
    const before = was.slice(i + 1).find((p) => have.some((q) => sameRef(p, q)));
    out.push({ ref: was[i]!, ...(before ? { before } : {}) });
    have.push(was[i]!);
  }
  return out;
}

// ---------- the window ----------

/** From here two stand side by side, and from here three. */
export const TWO_FROM = 1040;
export const THREE_FROM = 1500;
export const columnsAt = (width: number): number => (width >= THREE_FROM ? 3 : width >= TWO_FROM ? 2 : 1);

type Box = { left: number; right: number; top: number; bottom: number };
const over = (b: Box, x: number, y: number) => x >= b.left && x < b.right && y >= b.top && y < b.bottom;

/** The columns as drawn: each one's box, the tabs' strip and each tab in it. */
export type DrawnCol = { box: Box; strip?: Box; tabs: { id: string; box: Box }[]; all: string[] };

/**
 * Where something let go at x, y goes. Over the tabs: before or after the one under it. At the right
 * edge, while there is room for one more: a column of its own (as wide as the share it is about to have; a
 * tab carried along the strip, which starts there, has 96). Anywhere else in a column: its last tab. One
 * task alone takes only its right edge, so a row carried past it changes nothing; where there is no room
 * for two, the whole of it.
 */
export function landAt(o: { area: Box; cols: DrawnCol[]; id: string; x: number; y: number; room: number; layout: boolean; tab?: boolean }): TabTo | undefined {
  const { area, id, x, y } = o;
  if (!over(area, x, y) || !o.cols.length) return undefined;
  const alone = o.cols.some((c) => c.all.length === 1 && c.all[0] === id);
  if (o.tab && alone && o.cols.length === 1) return undefined;
  const col = o.cols.find((c) => over(c.box, x, y));
  const tabs = col?.tabs.filter((t) => t.id !== id) ?? [];
  const inStrip = !!col?.strip && y < col.strip.bottom;
  const edge = area.right - (o.tab ? 96 : (area.right - area.left) / (o.cols.length + 1));
  const grows = !alone && o.cols.length < Math.min(FOCUS_COLS, o.room);
  if (grows && x > edge && !(inStrip && !o.tab && tabs.some((t) => over(t.box, x, y)))) return "new";
  if (!o.layout && !o.tab) return o.room < 2 ? { after: o.cols[0]!.all.at(-1)! } : undefined;
  if (inStrip && tabs.length) {
    const next = tabs.find((t) => x < (t.box.left + t.box.right) / 2);
    return next ? { before: next.id } : { after: tabs.at(-1)!.id };
  }
  const last = col?.all.filter((t) => t !== id).at(-1);
  return last ? { after: last } : undefined;
}
