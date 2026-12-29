import { SINCE_START, WORDS_START } from "../src/ask-gate.ts";

/**
 * D1222: a stand-in for the two short questions beside the reading ("do these words alone ask for it?", "does a
 * later line hold it?"): undefined for any other prompt. `hold` is part of the later line that holds, `go` of one read as letting it go.
 */
export function wordsAlone(prompt: string, yes: boolean = true, hold?: string, go?: string): { text: string } | undefined {
  if (prompt.startsWith(SINCE_START)) {
    const lines = prompt.split("<later_lines oldest_first>\n")[1]!.split("\n</later_lines>")[0]!.split(/\n(?=L\d+)/);
    return { text: JSON.stringify(Object.fromEntries(lines.map((l, i) => [`L${i + 1}`, ["what it means", hold && l.includes(hold) ? "wait" : go && l.includes(go) ? "go" : "how"]]))) };
  }
  if (!prompt.startsWith(WORDS_START)) return undefined;
  const steps = prompt.split("<steps>\n")[1]!.split("\n</steps>")[0]!.split("\n");
  return { text: JSON.stringify(Object.fromEntries(steps.map((_, i) => [String(i + 1), yes]))) };
}
