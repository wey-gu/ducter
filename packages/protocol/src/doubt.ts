import type { Bodies } from "./index.ts";

/** D1282: what a card asks, without the line that quotes the person's older words: their words are no part of the step. */
export const askedText = (d: Pick<Bodies["decision"], "question" | "doubt">): string => (d.doubt && d.question.endsWith(d.doubt) ? d.question.slice(0, -d.doubt.length).trimEnd() : d.question);
