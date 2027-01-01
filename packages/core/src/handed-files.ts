// D1305: the files a report hands in, for the one read before its question (ask-gate.ts). Only when every one of them
// is words Ducter can read whole: a picture, a PDF, a page or a long text may hold what the person is asked to judge,
// and then the question is theirs, unread, as before.
import { readFile } from "node:fs/promises";
import type { MediaRef } from "@ducter/protocol";

/** All of a report's files together, in characters. */
export const FILES_CHARS = 16_000;
const WORDS = new Set(["text/plain", "text/markdown"]);
/** A text that shows a picture is more than its words. */
const SHOWS = /!\[|<(?:img|picture|svg|video|iframe)\b/i;

export interface HandedFile {
  name: string;
  text: string;
}

/** Every file, whole; undefined: one of them can't be read that way. */
export async function handedFiles(media: readonly MediaRef[], path: (id: string) => string | undefined): Promise<HandedFile[] | undefined> {
  const out: HandedFile[] = [];
  let left = FILES_CHARS;
  for (const m of media) {
    const at = WORDS.has(m.type) && m.bytes <= left * 4 ? path(m.id) : undefined; // a character is at most 4 bytes
    if (!at) return undefined;
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(at));
      left -= text.length;
      if (left < 0 || text.includes("\0") || SHOWS.test(text)) return undefined;
      out.push({ name: m.name ?? "file", text });
    } catch {
      return undefined;
    }
  }
  return out;
}
