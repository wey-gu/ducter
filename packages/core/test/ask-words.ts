import { PLACE_START } from "../src/ask-door.ts";
import { SINCE_START, WORDS_START } from "../src/ask-gate.ts";
import { SILENCE_START } from "../src/silent-go.ts";

/**
 * D1222: a stand-in for the two short questions beside the reading ("do these words alone ask for it?", "does a
 * later line hold it?") and the one of what silence would let go (D1254: nothing goes out): undefined for any other prompt. `hold` is part of the later line that holds, `go` of one read as letting it go.
 */
export function wordsAlone(prompt: string, yes: boolean = true, hold?: string, go?: string): { text: string } | undefined {
  // D1282: a name with a slash nobody knows; made-up owners called "stranger" are where the step goes, other names aren't.
  if (prompt.startsWith(PLACE_START)) return { text: JSON.stringify({ goes_to: (JSON.parse(`[${prompt.match(/^The names: (.*)$/m)![1]}]`) as string[]).filter((x) => x.startsWith("stranger/")) }) };
  if (prompt.startsWith(SILENCE_START)) return { text: '{"acts":["own_work"]}' };
  if (prompt.startsWith(SINCE_START)) {
    const lines = prompt.split("<later_lines oldest_first>\n")[1]!.split("\n</later_lines>")[0]!.split(/\n(?=L\d+)/);
    return { text: JSON.stringify(Object.fromEntries(lines.map((l, i) => [`L${i + 1}`, ["what it means", hold && l.includes(hold) ? "wait" : go && l.includes(go) ? "go" : "how"]]))) };
  }
  if (!prompt.startsWith(WORDS_START)) return undefined;
  const steps = prompt.split("<steps>\n")[1]!.split("\n</steps>")[0]!.split("\n");
  return { text: JSON.stringify(Object.fromEntries(steps.map((_, i) => [String(i + 1), yes]))) };
}
