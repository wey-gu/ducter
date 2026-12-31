import { homedir } from "node:os";

/** What a results file may not keep, because it is committed: the home folder of whoever ran it, and scratch paths. */
export const scrub = (text: string, home = homedir()): string => text.split(`${home}/`).join("<home>/").split(home).join("<home>").replace(/\/(private\/)?(var\/folders|tmp)\/[^\s"'`)]+/g, "<scratch>");
