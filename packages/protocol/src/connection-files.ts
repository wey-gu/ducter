// D1134: a file in a connection's action (a mail's attachment). The model never holds a file's bytes:
// where the action wants them it writes `ducter-file:<which>`, and the home puts the bytes there at the
// moment the write runs, after the person's Go. The Log and the card keep the reference, never the bytes.
export const FILE_REF = "ducter-file:";

/** All files of one write together: a mail over about 25 MB encoded is refused by every mail service. */
export const FILES_MAX = 18 * 1024 * 1024;

export interface FileSpot {
  /** What follows `ducter-file:`: an id in the home's store, or (a task's) a path on its computer. */
  ref: string;
  /** The field it stands in. */
  key: string;
}

/** The input with each file reference replaced; everything else as it is. */
export function mapFiles(input: unknown, f: (s: FileSpot) => unknown, key = ""): unknown {
  if (typeof input === "string") return input.startsWith(FILE_REF) ? f({ ref: input.slice(FILE_REF.length).trim(), key }) : input;
  if (Array.isArray(input)) return input.map((x) => mapFiles(x, f, key));
  if (input && typeof input === "object") return Object.fromEntries(Object.entries(input).map(([k, v]) => [k, mapFiles(v, f, k)]));
  return input;
}

export function fileSpots(input: unknown): FileSpot[] {
  const out: FileSpot[] = [];
  mapFiles(input, (s) => (out.push(s), s));
  return out;
}

/** A field for a file's content, filled by hand (a path, or bytes the model typed): its card could show no file. */
export function handFilled(input: unknown, key = ""): string | undefined {
  if (typeof input === "string") return input && /base64/i.test(key) && !input.startsWith(FILE_REF) ? key : undefined;
  if (!input || typeof input !== "object") return undefined;
  for (const [k, v] of Object.entries(input)) {
    const hit = handFilled(v, Array.isArray(input) ? key : k);
    if (hit) return hit;
  }
  return undefined;
}

/** A field that takes an address on the web can't take a file: Ducter puts no file of the person's online. */
export const wantsUrl = (key: string): boolean => /(ur[li]|link|href)s?$/i.test(key);

/** What a write sends, as its card shows it: who and what about, each with its label, then the words whole. */
export interface GoesOut {
  facts: { label: string; value: string }[];
  text: string;
}

/** A write card's own question, apart from what goes out: the Log's `question` holds both, for a client that doesn't draw `goes` or `list`. */
export function askedOf<D extends { question: string; write?: { ask?: string; goes?: GoesOut; list?: unknown } }>(d: D): D {
  return (d.write?.goes || d.write?.list) && d.write.ask ? { ...d, question: d.write.ask } : d;
}
