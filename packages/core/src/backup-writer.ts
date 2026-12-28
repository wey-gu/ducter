// D1212 (design/backup.md "Who writes"): the name a running Ducter writes its backups under. Each one that arrives
// somewhere takes a new one, from a backup or a move alike: a bundle can be carried to two computers, or its old
// computer started again, and only by their names can the backups say that two are at it (backup-pieces.ts anotherAt).
import { randomBytes } from "node:crypto";
import type { Where } from "./backup-home.ts";
import type { Began } from "./backup-pieces.ts";

export const newWriter = () => randomBytes(6).toString("hex");
/** A place, by what it is and not what it is called. */
export const placeId = (w: Where) => Bun.hash(JSON.stringify(w)).toString(36);
/** What lies in its places until `now` is of the one it was: nobody at work. */
export function anewWriter<C extends { writer: string; began?: Record<string, Began>; on?: { where: Where }; left?: { where: Where } }>(c: C, now: number): C {
  const places = [...Object.keys(c.began ?? {}), ...[c.on, c.left].flatMap((x) => (x ? [placeId(x.where)] : []))];
  return { ...c, writer: newWriter(), began: Object.fromEntries(places.map((p) => [p, { n: c.began?.[p]?.n ?? 0, at: now }])) };
}
