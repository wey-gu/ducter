/**
 * D1095: On hand goes to a window whole once, then only what changed. Whole it is every card
 * (300 KB on a busy home, 100 KB gzipped: half a second of a slow link) sent again for one card's new state.
 *
 * The frame says the top-level parts that changed (`set`), those that are gone (`drop`), the cards that
 * changed (`cards`) and, when the list itself changed, its ids in order (`order`). Both ends start from the
 * whole frame each hello brings, over a socket that keeps order, so the parts always add up.
 */
import type { OnHand, TaskCard } from "./index.ts";

export interface OnHandChange {
  t: "on_hand_change";
  set?: Partial<Omit<OnHand, "tasks">>;
  drop?: string[];
  cards?: TaskCard[];
  order?: string[];
}

/** On hand as text, part by part and card by card. */
export interface OnHandParts {
  keys: Map<string, string>;
  cards: Map<string, string>;
  order: string[];
}

export function onHandParts(o: OnHand): OnHandParts {
  const p: OnHandParts = { keys: new Map(), cards: new Map(), order: [] };
  for (const [k, v] of Object.entries(o)) if (k !== "tasks" && v !== undefined) p.keys.set(k, JSON.stringify(v));
  for (const c of o.tasks) p.cards.set(c.taskId, JSON.stringify(c)), p.order.push(c.taskId);
  return p;
}

export function onHandChange(o: OnHand, was: OnHandParts, now: OnHandParts): OnHandChange {
  const set: Record<string, unknown> = {};
  for (const [k, s] of now.keys) if (was.keys.get(k) !== s) set[k] = (o as unknown as Record<string, unknown>)[k];
  const drop = [...was.keys.keys()].filter((k) => !now.keys.has(k));
  const cards = o.tasks.filter((c) => was.cards.get(c.taskId) !== now.cards.get(c.taskId));
  const same = was.order.length === now.order.length && was.order.every((id, i) => id === now.order[i]);
  return {
    t: "on_hand_change",
    ...(Object.keys(set).length ? { set: set as OnHandChange["set"] } : {}),
    ...(drop.length ? { drop } : {}),
    ...(cards.length ? { cards } : {}),
    ...(same ? {} : { order: now.order }),
  };
}

/**
 * D1316: nothing a window shows is another: the change is empty, or says only when and up to which event the home looked.
 * Not sent, it stays owed: the next change is made against what the window holds.
 */
export function onHandSame(c: OnHandChange, was: OnHandParts): boolean {
  if (c.drop || c.cards || c.order) return false;
  const bare = (v: unknown) => JSON.stringify({ ...(v as object), at: 0, asOf: 0 });
  return Object.entries(c.set ?? {}).every(([k, v]) => (k === "truth" || k === "openAsks") && was.keys.has(k) && bare(v) === bare(JSON.parse(was.keys.get(k)!)));
}

/** The whole On hand again, from the parts held and a change; the parts are brought up to date. Every object is new. */
export function onHandWith(p: OnHandParts, c: OnHandChange): OnHand {
  for (const k of c.drop ?? []) p.keys.delete(k);
  for (const [k, v] of Object.entries(c.set ?? {})) p.keys.set(k, JSON.stringify(v));
  for (const card of c.cards ?? []) p.cards.set(card.taskId, JSON.stringify(card));
  if (c.order) {
    p.order = c.order;
    const keep = new Set(c.order);
    for (const id of [...p.cards.keys()]) if (!keep.has(id)) p.cards.delete(id);
  }
  const keys = [...p.keys].map(([k, s]) => `${JSON.stringify(k)}:${s}`);
  const tasks = p.order.map((id) => p.cards.get(id)).filter(Boolean);
  return JSON.parse(`{${[...keys, `"tasks":[${tasks.join(",")}]`].join(",")}}`) as OnHand;
}
