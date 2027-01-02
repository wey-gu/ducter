// D1326: the home says when it stood still, and over what. A start says so already (sampler.ts); in between nobody did: a small server answered
// nobody for 92 s and wrote nothing down. Every read of the Log adds its time here by its shape, never its words, and a timer that
// comes late prints one line. An idle home pays for one timer a second.

/** What took the loop's time since the last look, by shape. */
const spent = new Map<string, { ms: number; n: number; rows: number }>();
let worst: { ms: number; by: string } | undefined;
/** A read this long is asked who it was for, once it is over. */
const SLOW_MS = 1_000;

export function took(shape: () => string, ms: number, rows: number): void {
  if (ms < 1 && spent.size > 200) return;
  const k = shape();
  const s = spent.get(k);
  if (s) (s.ms += ms), s.n++, (s.rows += rows);
  else spent.set(k, { ms, n: 1, rows });
  if (ms >= SLOW_MS && ms > (worst?.ms ?? 0)) worst = { ms, by: (new Error().stack ?? "").split("\n").slice(2).filter((l) => !/src\/(log|hold-watch|log-lines|partner-view|log-start)\.ts/.test(l)).slice(0, 3).map((l) => l.trim().replace(/^at /, "").replace(/\(?\/?[^ ()]*\/packages\//, "(").replace(/\(\/\$bunfs\/root\/[^:]*/, "(")).join(" < ") };
}

const s1 = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
/** The line for one hold; `cpuMs`: what this program computed meanwhile. */
export function holdLine(heldMs: number, cpuMs: number): string {
  const top = [...spent].sort((a, b) => b[1].ms - a[1].ms);
  const reads = top.reduce((n, [, s]) => n + s.ms, 0);
  const say = top.filter(([, s]) => s.ms >= 100).slice(0, 3).map(([k, s]) => `${s1(s.ms)} ${k}${s.n > 1 ? `, ${s.n} times` : ""}, ${s.rows} rows`);
  return `[ducter] nothing was answered for ${s1(heldMs)} (${s1(cpuMs)} of it computing). ${say.length ? `Reading the Log: ${s1(reads)}: ${say.join("; ")}` : "Not the Log"}${worst ? `. The longest was for ${worst.by}` : ""}`;
}

/** Says it in one line when the loop was held for over `ms`. */
export function watchHolds(o: { ms?: number; every?: number; log?: (line: string) => void } = {}): () => void {
  const every = o.every ?? 1_000;
  let at = performance.now();
  let cpu = process.cpuUsage();
  const fresh = () => (spent.clear(), (worst = undefined), (at = performance.now()), (cpu = process.cpuUsage()));
  fresh();
  const timer = setInterval(() => {
    const held = performance.now() - at - every;
    if (held >= (o.ms ?? 2_000)) {
      const c = process.cpuUsage(cpu);
      (o.log ?? ((l: string) => console.warn(l)))(holdLine(held, (c.user + c.system) / 1000));
    }
    fresh();
  }, every);
  timer.unref?.();
  return () => clearInterval(timer);
}
