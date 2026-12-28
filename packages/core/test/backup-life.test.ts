// D1212: whole made-up lives over the real backup engine (backup-life.ts says what must hold). In every run: the short
// lives that once broke something, and a few at random from fixed seeds. About eight seconds in all, and worth it: what
// they catch (a good backup deleted, forgotten words back in one, a folder two Ducters write in) needs several nights in
// a row, each with its own trouble, which no single test sets up.
// The long run: `scripts/backup-lives.sh`, or DUCTER_LIVES="<first seed>+<how many>" for one part of it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { lifeOf, live, shortest, type Step, written } from "./backup-life.ts";

const env = { ...process.env };
const warn = console.warn;
beforeAll(() => {
  process.env.DUCTER_SAVED_KEY = "file";
  process.env.DUCTER_BACKUP_DISKS = "off";
  console.warn = () => {}; // what the place does wrong here is said each time
});
afterAll(() => {
  console.warn = warn;
  for (const k of ["DUCTER_SAVED_KEY", "DUCTER_BACKUP_DISKS"]) if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
});

/** Each found by the long run, and cut down by it. */
const ONCE: Record<string, Step[]> = {
  "back to an earlier place, cut off half way: the passphrase of then still opens what is there": [
    { do: "place", r: 0.38808954623527825 },
    { do: "place", r: 0.974568139994517 },
    { do: "relock", fault: { kind: "late" } },
    { do: "place", r: 0.3369563175365329, fault: { kind: "fail", at: 9 } },
  ],
  "words forgotten here don't come back from what another place still has of them": [
    { do: "say", n: 6 },
    { do: "say", n: 4 },
    { do: "night", hours: 26 },
    { do: "place", r: 0.9 },
    { do: "keep" },
    { do: "forget", r: 0.1 },
    { do: "night", hours: 20 },
    { do: "rollback" },
    { do: "night", hours: 24 },
    { do: "restore", r: 0.44 },
    { do: "place", r: 0.07 },
    { do: "night", hours: 21 },
  ],
  "one that comes back from an older backup goes on forgetting what was forgotten after it": [
    { do: "night", hours: 25 },
    { do: "place", r: 0.76 },
    { do: "night", hours: 22 },
    { do: "forget", r: 0.48 },
    { do: "night", hours: 22 },
    { do: "restore", r: 0.95 },
    { do: "place", r: 0.13 },
    { do: "night", hours: 20 },
    { do: "night", hours: 21, look: 0.64 },
  ],
  "a list that can be mended doesn't hold up what was to be forgotten": [
    { do: "night", hours: 24 },
    { do: "night", hours: 24 },
    { do: "forget", r: 0.61 },
    { do: "hurt", what: "swap", of: "m", r: 0.74 },
    { do: "night", hours: 21 },
  ],
  "what a late listing hides from the forgetting goes the night after": [
    { do: "night", hours: 25 },
    { do: "forget", r: 0.66 },
    { do: "night", hours: 27, fault: { kind: "late" } },
    { do: "night", hours: 20 },
  ],
  "a folder that another Ducter goes on in isn't taken again by the one it came from": [
    { do: "night", hours: 21 },
    { do: "restore", r: 0.57 },
    { do: "night", hours: 21 },
    { do: "ghost", picks: true },
  ],
  "one that came back from an older backup isn't kept out by the newer one it couldn't see yet": [
    { do: "night", hours: 25 },
    { do: "say", n: 1 },
    { do: "night", hours: 27 },
    { do: "restore", r: 0.96, fault: { kind: "late" } },
    { do: "night", hours: 21 },
  ],
  "a backup the place doesn't list yet keeps what it is made of, also while something is forgotten": [
    { do: "night", hours: 20, fault: { kind: "short", at: 4 } },
    { do: "night", hours: 24 },
    { do: "forget", r: 0.08 },
    { do: "cache", how: "gone" },
    { do: "place", r: 0.31, fault: { kind: "late" } },
    { do: "night", hours: 27, fault: { kind: "late" } },
  ],
  "its own folder is its own after a power cut, and with an older copy of its home": [
    { do: "night", hours: 25 },
    { do: "keep" },
    { do: "say", n: 9 },
    { do: "night", hours: 25 },
    { do: "powercut", n: 5 },
    { do: "place", r: 0 },
    { do: "night", hours: 27 },
    { do: "rollback" },
    { do: "place", r: 0 },
    { do: "night", hours: 22 },
  ],
};
for (const [what, steps] of Object.entries(ONCE)) test(what, async () => expect(await live(steps)).toBeUndefined(), 20_000);

const [from, many] = (process.env.DUCTER_LIVES ?? "").split("+").map(Number);
const long = Boolean(from && many);
for (let i = 0; i < (long ? many! : 6); i++) {
  const seed = (long ? from! : 1) + i;
  const nights = long ? 60 : 15;
  test(`a made-up life, seed ${seed}, ${nights} nights`, async () => {
    const steps = lifeOf(seed, nights);
    const broke = await live(steps);
    if (!broke) return;
    const cut = await shortest(steps, broke);
    throw new Error(`seed ${seed}, ${nights} nights: ${broke.error.message}\nThe fewest steps found that do the same (${cut.error.message}):\n${written(cut.steps)}`);
  }, 120_000);
}
