// D1282: a permission the person can't read is one they can't judge or take back. Every kind that can be kept has its
// row's words in both languages on both clients: writing an Auto's files had none, and its row showed a bare key.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STANDING_ACTIONS, type StandingAction } from "@ducter/protocol";
import * as web from "../src/i18n.ts";
import { standingWhere } from "../src/partner-story.tsx";

const KINDS: StandingAction[] = [...STANDING_ACTIONS, "pr_ready"];
/** A connection's write is named by its connection (writeName), never by its kind. */
const key = (a: StandingAction) => (a === "connection_write" ? "standing.write" : `standing.${a}`);
const tables = Object.values(web).flatMap((v) => (v && typeof v === "object" && "zh" in v && "en" in v ? [v as { zh: Record<string, string>; en: Record<string, string> }] : []));
const mac = readFileSync(join(import.meta.dir, "../../desktop/internal/i18n/settings.go"), "utf8");

test("a step kept for every round of an Auto names the Auto, with no empty place in the line", () => {
  const row = { id: "s", action: "branch_push" as const, text: "", createdAt: "", keepId: "k1", keepTitle: "Morning fixes" };
  const said = (k: string, ...args: string[]) => tables.flatMap((t) => [t.zh[k], t.en[k]]).filter(Boolean).map((w) => args.reduce((x, a) => x.replace("%s", a), w!));
  expect(said("standing.where.task", "Morning fixes")).toContain(standingWhere(row));
  expect(said("standing.where.auto", "Morning fixes", "acme")).toContain(standingWhere({ ...row, orgs: ["acme"] }));
});

test("every kind that can be kept has its words, zh and en, on the web and on the Mac", () => {
  for (const a of KINDS) {
    const k = key(a);
    const [zh, en] = (["zh", "en"] as const).map((l) => tables.map((t) => t[l][k]).find(Boolean));
    expect([a, !!zh, !!en, zh !== en]).toEqual([a, true, true, true]);
    const there = [...mac.matchAll(new RegExp(`"${k.replaceAll(".", "\\.")}":\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"`, "g"))].map((m) => m[1]);
    expect([a, there]).toEqual([a, [zh!, en!]]);
  }
});
