// D1319: a working task's steps go only to the pages that show them, and what wasn't sent is said when it is wanted.
import { afterEach, expect, test } from "bun:test";
import type { LogEvent, ServerFrame } from "@ducter/protocol";
import { startCore } from "../src/core.ts";
import { openTask, report, tempDir } from "./helpers.ts";

const stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s();
});

test("a page on the conversation hears no steps; a list of tasks gets each one's newest, then all of them", async () => {
  const t = tempDir();
  const core = startCore({ dataDir: t.dir, port: 0, batchMs: 5, platform: "darwin", push: false });
  stops.push(t.cleanup, () => core.stop());
  for (const id of ["t1xx", "t2xx"]) openTask(core.log, id);
  const step = (taskId: string, text: string, role = "assistant") => core.log.append({ stream: `task:${taskId}`, origin: "task", kind: "task_event", body: { taskId, role, text } } as never);
  let marks = 0;
  const page = async (hello: object) => {
    const ws = new WebSocket(core.url);
    stops.push(() => ws.close());
    const got: ServerFrame[] = [];
    let heard = () => {};
    ws.onmessage = (m) => (got.push(JSON.parse(String(m.data))), heard());
    const until = (f: (x: ServerFrame) => boolean) =>
      new Promise<void>((ok) => {
        heard = () => void (got.some(f) && ok());
        heard();
      });
    await new Promise<void>((res, rej) => ((ws.onopen = () => res()), (ws.onerror = rej)));
    ws.send(JSON.stringify({ t: "hello", client: "web", ...hello }));
    await until((x) => x.t === "on_hand");
    got.length = 0;
    /** Everything sent to this page until now: the home answers in order. */
    const all = async () => {
      ws.send(JSON.stringify({ t: "ping" })); // what was asked is answered
      await until((x) => x.t === "pong");
      const mark = `mark ${++marks}`; // and what was written is sent: this comes after it
      report(core.log, "t2xx", { summary: mark });
      await until((x) => x.t === "events" && x.events.some((e) => (e.body as { summary?: string }).summary === mark));
      const frames = got.splice(0).filter((x) => x.t === "events") as Extract<ServerFrame, { t: "events" }>[];
      return { words: frames.flatMap((x) => x.events.map((e: LogEvent) => (e.body as { text?: string; summary?: string }).text ?? (e.body as { summary?: string }).summary)).filter((w) => !w?.startsWith("mark ")), missed: frames.some((x) => x.missed) };
    };
    return { all, say: (f: object) => ws.send(JSON.stringify(f)) };
  };
  const before = await page({}); // an app from before says nothing of steps
  const phone = await page({ steps: [] });

  step("t1xx", "one");
  step("t1xx", "two", "tool");
  step("t2xx", "three");
  step("t2xx", "said to it", "user");
  report(core.log, "t1xx", { summary: "a report" });
  expect(await before.all()).toEqual({ words: ["one", "two", "three", "said to it", "a report"], missed: false });
  expect(await phone.all()).toEqual({ words: ["said to it", "a report"], missed: false });

  phone.say({ t: "steps_for", tasks: ["t2xx"] }); // one opened
  expect(await phone.all()).toEqual({ words: ["three"], missed: true });
  step("t1xx", "four");
  step("t2xx", "five");
  expect(await phone.all()).toEqual({ words: ["five"], missed: false });

  phone.say({ t: "steps_for" }); // the list
  expect(await phone.all()).toEqual({ words: ["four"], missed: true });
  step("t1xx", "six");
  expect(await phone.all()).toEqual({ words: ["six"], missed: false });
});
