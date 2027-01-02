// Run by open-list-d1321.test.ts in a process of its own (main() takes the signals and ends the process): the
// home's real start, with a partner that registers a task's tool as the real one does, after the runner.
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { main, stubRunner } from "../src/main.ts";

const names = (core: CoreApi) => core.mcp.listingFor!({ taskId: "t1" })?.tools.map((t) => t.name);
const said: Record<string, unknown> = {};
const home = await main({
  runner: { createRunner: (core: CoreApi) => ((said.runner = names(core) ?? null), stubRunner(core)) },
  partner: {
    createPartner: (core: CoreApi) => {
      said.before = names(core) ?? null;
      core.mcp.register("task", "memory_search", "Read", { type: "object" }, async () => ({}));
      said.partway = names(core) ?? null;
      return { onTrigger: () => {} };
    },
  },
});
console.log(`@@${JSON.stringify({ ...said, up: names(home.core) })}`);
process.exit(0);
