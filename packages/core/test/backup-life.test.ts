// D1212: whole made-up lives over the real backup engine (backup-life.ts says what must hold). In every run: the short
// lives that once broke something, and a few at random from fixed seeds. About fifteen seconds in all, and worth it: what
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
  "a folder that was deleted and made again counts from the start: a twin in it is seen": [
    { do: "night", hours: 22 },
    { do: "restore", r: 0.6 },
    { do: "hand", what: "delete", r: 0.87 },
    { do: "night", hours: 23 },
    { do: "twin" },
    { do: "night", hours: 26 },
  ],
  "a clock that jumps ahead isn't a month that went by: what the place hides stays": [
    { do: "night", hours: 20 },
    { do: "night", hours: 25 },
    { do: "restore", r: 0.05, hides: 21 },
    { do: "night", hours: 21 },
    { do: "night", hours: 24 },
    { do: "night", hours: 21 },
    { do: "night", hours: 27 },
    { do: "night", hours: 24 },
    { do: "night", hours: 22 },
    { do: "clock", hours: 960 },
    { do: "night", hours: 27, look: 0.6 },
    { do: "say", n: 8 },
    { do: "night", hours: 26 },
  ],
  "an old passphrase that one key file brought back still opens: whoever comes back with it can go on using it": [
    { do: "night", hours: 24 },
    { do: "relock" },
    { do: "night", hours: 24 },
    { do: "hurt", what: "swap", of: "key", r: 0.9 },
    { do: "restore", r: 0.1 },
    { do: "night", hours: 24 },
    { do: "look", r: 0.5 },
  ],
  "a stretch of the Log that went bad: the rest still comes back": [
    { do: "say", n: 60 },
    { do: "night", hours: 24 },
    { do: "hurt", what: "cut", of: "log", r: 0.4 },
    { do: "look", r: 0.5 },
    { do: "restore", r: 0.2 },
    { do: "night", hours: 24, look: 0.5 },
  ],
  "an older copy of a home sees that its twin goes on": [
    { do: "night", hours: 27 },
    { do: "keep" },
    { do: "powercut", n: 10 },
    { do: "night", hours: 22 },
    { do: "night", hours: 24 },
    { do: "twin" },
    { do: "rollback" },
    { do: "night", hours: 27 },
  ],
  // What docs/backup.md tells people to do, or says they may, sentence by sentence, in a bucket and in a folder.
  ...Object.fromEntries(
    [0.9, 0.1].map((r) => [
      `the page's advice, in a ${r > 0.5 ? "bucket" : "folder"}`,
      [
        { do: "place", r },
        { do: "night", hours: 24, look: 0.3 },
        { do: "relock", keeps: true }, // "until you say that you've written it down, the old one still opens them too"
        { do: "night", hours: 24, look: 0.6 },
        { do: "relock" },
        { do: "place", r, fresh: true }, // "start in a new place with a passphrase of its own"
        { do: "night", hours: 24 },
        { do: "oldgone" }, // "the old folder still opens with the old passphrase, so delete it"
        { do: "night", hours: 24, look: 0.1 },
        { do: "restore", r: 0.99 }, // "bring it back"
        { do: "say", n: 5 },
        { do: "night", hours: 24, look: 0.7 },
        { do: "hand", what: "copy", r: 0.1 }, // "you can also choose the folder itself, whatever its name is by now"
        { do: "hand", what: "rename", r: 0.9 },
        { do: "night", hours: 24 },
        { do: "night", hours: 24, look: 0.202 },
        { do: "stop" },
        { do: "night", hours: 24 }, // turned off and on again
        { do: "move", stale: false }, // a move takes it along
        { do: "night", hours: 24 },
        { do: "lock" }, // "lock objects in the bucket for 90 days"
        { do: "forget", r: 0.2 },
        { do: "relock" }, // "so a new passphrase still works"
        ...Array.from({ length: 8 }, (): Step => ({ do: "night", hours: 24 })),
        { do: "restore", r: 0.5 }, // "an earlier one"
        { do: "ghost", picks: true }, // "only one of the two may run"
        { do: "night", hours: 24, look: 0.4 },
      ] satisfies Step[],
    ]),
  ),
};
for (const [what, steps] of Object.entries(ONCE)) test(what, async () => expect(await live(steps)).toBeUndefined(), 20_000);

// Not to be had with fewer steps: a stretch forgotten in, put back by an older copy of the home, and forgotten in again.
test("a stretch that becomes what it was before", async () => expect(await live(lifeOf(200128, 50))).toBeUndefined(), 60_000);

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
