// D1282: which line of the person's a permission is read by, and what the reading is told of a round.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { channelOf } from "@ducter/protocol/src/partners.ts";
import { autoReach, earnedPrompt, findWords, settledBy } from "../src/earned.ts";
import { openLog } from "../src/log.ts";
import { ownWordsOf } from "../src/person-lines.ts";
import { tempDir } from "./helpers.ts";

test("a permission said to a second partner is read by its own line, never by another partner's newer one", () => {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "d.db"), persona: "default" });
  const say = (who: string, text: string) => log.append({ stream: channelOf(who), origin: "user", kind: "user_msg", ...(who === "default" ? {} : { persona: who }), body: { text } } as never);
  const mine = say("kim", "这篇稿子的错字改了直接推，不用问我");
  const turn = say("kim", "早");
  say("default", "所有仓库都是，不用问我");
  const own = ownWordsOf(() => false as never);
  const at = (persona: string, seq?: number) => findWords({ log, own }, "不用问我", persona, seq, true)?.text;
  // Whoever asks for it.
  expect([at("default", mine.seq), at("kim", mine.seq)]).toEqual([mine.body.text, mine.body.text]);
  // Kept from the turn instead of the line: that same partner's.
  expect(at("default", turn.seq)).toBe(mine.body.text);
  expect(at("default")).toBe("所有仓库都是，不用问我");
  log.close();
  t.cleanup();
});

test("in a round, words with an end of their own are told to fit nowhere; outside one the brief is as it was", () => {
  const line = { text: "今天推送都不用问我", at: "", seq: 1 };
  const r = autoReach("每天修小问题", "修台灯的开关");
  const round = earnedPrompt({ said: line.text, line, step: "push", where: r.where, places: [r.round], inRound: true });
  const task = earnedPrompt({ said: line.text, line, step: "push", where: "this one task only" });
  expect([round.includes("a time of their own"), task.includes("a time of their own")]).toEqual([true, false]);
});

test("an answer that can't be read is no “it answers none”", () => {
  expect([settledBy('{"answers":[]}', 2), settledBy('{"answers":[2]}', 2), settledBy("sorry", 2), settledBy("{}", 2)]).toEqual([[], [1], undefined, undefined]);
});
