// D1319: after an update the browser opens the page it kept, whole, while the new one's code is on its
// way; with the code here, the new page. Run on sw.ts itself, with a made-up home and cache.
import { afterAll, expect, test } from "bun:test";

const g = globalThis as any;
const had = { self: Object.getOwnPropertyDescriptor(g, "self"), caches: g.caches, fetch: g.fetch, setTimeout: g.setTimeout };
const AT = "https://home.test/";
const on = new Map<string, (e: any) => void>();
const kept = new Map<string, Response>();
const key = (r: string | { url: string }) => (typeof r === "string" ? r : r.url);
const cache = {
  match: async (r: string) => kept.get(key(r))?.clone(),
  put: async (r: string, res: Response) => void kept.set(key(r), res),
  keys: async () => [...kept.keys()].map((url) => ({ url })),
  delete: async (r: { url: string }) => kept.delete(r.url),
};
// The home: which version it serves, and its code held back until the test lets it go.
let version = 1;
let code = Promise.withResolvers<void>();
const asked: string[] = [];
const page = (v: number) => `<link href="app/app.css?v=c${v}"><script src="app/app.js?v=j${v}"></script>`;

afterAll(() => {
  if (had.self) Object.defineProperty(g, "self", had.self);
  g.caches = had.caches;
  g.fetch = had.fetch;
  g.setTimeout = had.setTimeout;
});

/** An open of Ducter: what the worker answers, and everything it does after. */
async function open() {
  const after: Promise<unknown>[] = [];
  let answer: Promise<Response> | undefined;
  on.get("fetch")!({ request: { url: `${AT}app`, method: "GET", mode: "navigate" }, waitUntil: (p: Promise<unknown>) => after.push(p), respondWith: (p: Promise<Response>) => (answer = p) });
  return { html: await (await answer!).text(), after: () => Promise.all(after) };
}
const code1 = async (name: string) => {
  let answer: Promise<Response> | undefined;
  on.get("fetch")!({ request: { url: `${AT}app/${name}`, method: "GET", mode: "cors" }, waitUntil() {}, respondWith: (p: Promise<Response>) => (answer = p) });
  return (await answer!).text();
};

test("an update's page opens once its code is here; until then the kept page, and each file is asked for once", async () => {
  Object.defineProperty(g, "self", { configurable: true, value: { registration: { scope: AT }, addEventListener: (k: string, f: (e: any) => void) => on.set(k, f), skipWaiting() {}, clients: { claim() {} } } });
  g.caches = { open: async () => cache, keys: async () => [], delete: async () => true };
  g.fetch = async (r: string | Request) => {
    const u = new URL(key(r as never));
    if (u.pathname === "/app") return new Response(page(version));
    asked.push(u.pathname.split("/").pop() + u.search);
    await code.promise;
    // A name from before an update gets today's file, not to be kept (core's web.ts).
    const now = u.searchParams.get("v")!.endsWith(`${version}`);
    return new Response(`code ${version}`, { headers: { "cache-control": now ? "public, max-age=31536000, immutable" : "no-cache" } });
  };
  // No real waiting: the worker's own waits are held, and let go by the test.
  const waits: [() => void, number][] = [];
  g.setTimeout = (f: () => void, ms: number) => waits.push([f, ms]);
  const pass = () => waits.splice(0).filter(([, ms]) => ms === 4000).map(([f]) => f()).length;
  await import("../src/sw.ts");

  // The first open ever has nothing kept: the home's page.
  code.resolve();
  const first = await open();
  expect(first.html).toBe(page(1));
  await first.after();
  expect(asked.splice(0).sort()).toEqual(["app.css?v=c1", "app.js?v=j1"]);
  const again = await open();
  await again.after();
  expect([again.html, asked.length]).toEqual([page(1), 0]);

  // The home updated, and its code takes its time.
  version = 2;
  code = Promise.withResolvers();
  const during = await open();
  expect(during.html).toBe(page(1));
  expect(await code1("app.js?v=j1")).toBe("code 1"); // and it is whole
  const wanted = code1("app.js?v=j2"); // the open page brings it too (app.ts bringCode)
  code.resolve();
  expect(await wanted).toBe("code 2");
  expect(asked).toEqual(["app.js?v=j2"]); // the worker itself lets the conversation catch up first
  expect(pass()).toBe(1);
  await during.after();
  expect(asked.splice(0).sort()).toEqual(["app.css?v=c2", "app.js?v=j2"]);

  const next = await open();
  await next.after();
  expect([next.html, asked.length]).toEqual([page(2), 0]);
  expect([...kept.keys()].filter((k) => k.includes("?v=")).sort()).toEqual([`${AT}app/app.css?v=c2`, `${AT}app/app.js?v=j2`]);

  // Its code didn't all come: what was kept stays, whole.
  version = 3;
  const ok = g.fetch;
  g.fetch = async (r: string | Request) => (key(r as never).includes("app.js") ? new Response("", { status: 502 }) : ok(r));
  const cut = await open();
  expect(pass()).toBe(1);
  await cut.after();
  expect(cut.html).toBe(page(2));
  expect(await code1("app.js?v=j2")).toBe("code 2");

  // An older name asked for now is today's file and isn't kept under that name.
  g.fetch = ok;
  expect(await code1("app.js?v=j0")).toBe("code 3");
  expect(kept.has(`${AT}app/app.js?v=j0`)).toBe(false);
});
