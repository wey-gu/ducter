// D1318: the newest events of one kind of this conversation, kept with whoever asks for them again and again.
import type { EventKind, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";

/**
 * The newest `most` of a kind: read once, then only what was written since. The same list while nothing was, so what is made of it
 * can be kept with it; read anew when something already in the Log was changed (a forget, another program's write).
 */
export function newestKept<K extends EventKind>(log: Pick<LogStore, "read" | "age">, kind: K, most: number): () => readonly LogEvent<K>[] {
  let has: LogEvent<K>[] | undefined;
  let was: string | undefined;
  const read = (q: { limit: number; fromSeq?: number }) => log.read({ stream: "channel", kinds: [kind], ...q }) as LogEvent<K>[];
  return () => {
    const age = log.age?.();
    if (!has || age === undefined || age !== was) return (was = age), (has = read({ limit: most }));
    const more = read({ fromSeq: (has.at(-1)?.seq ?? 0) + 1, limit: Number.MAX_SAFE_INTEGER });
    return more.length ? (has = [...has, ...more].slice(-most)) : has;
  };
}
