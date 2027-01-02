// D838 (#437): the find's state, kept out of app.ts's module graph so it can be tested alone.
import type { ConvFindHit, ServerFrame } from "@ducter/protocol";

type Result = Extract<ServerFrame, { t: "conv_find_result" }>;

/** The field, the scope and its pages; kept while the sheet is open. */
export const CF = {
  q: "",
  all: false,
  hits: [] as ConvFindHit[],
  more: false,
  /** D1326: words too short for an index: the home looked back to this time only. */
  backTo: undefined as string | undefined,
  asked: "",
  n: 0,
  timer: 0 as unknown as ReturnType<typeof setTimeout> | 0,
  loading: false,
  at: 0,
  opened: false,
  landing: false,
};

export function resetConvFind() {
  if (CF.timer) clearTimeout(CF.timer);
  CF.q = "";
  CF.all = false;
  CF.hits = [];
  CF.more = false;
  CF.backTo = undefined;
  CF.asked = "";
  CF.timer = 0;
  CF.loading = false;
  CF.at = 0;
  CF.opened = false;
  CF.landing = false;
}

/** The home's answer; a stale one is dropped. Returns whether it changed what is drawn. */
export function applyConvFind(f: Result): boolean {
  if (f.id !== CF.asked) return false;
  CF.loading = false;
  CF.hits = f.beforeSeq ? [...CF.hits, ...f.hits] : f.hits;
  CF.more = !!f.more;
  CF.backTo = f.backTo;
  return true;
}
