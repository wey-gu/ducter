// D1319: the page names its code and styles by their content (app/app.js?v=…, D209). Both the page
// and the service worker read those names, and bring what they name before it is wanted.

/** What a page's HTML names: app/app.js?v=…, app/app.css?v=… */
export const namedCode = (html: string, base: URL | string): string[] => [...html.matchAll(/(?:src|href)="(app\/app\.(?:js|css)\?v=\w+)"/g)].map((m) => new URL(m[1]!, base).href);

/** The code of the page the home serves now, into this device's cache. Throws when it didn't all come. */
export async function bringCode(base: URL, fetcher: typeof fetch = fetch): Promise<void> {
  const got = async (u: string, init?: RequestInit) => {
    const r = await fetcher(u, init);
    if (!r.ok) throw new Error(`${u}: ${r.status}`);
    return r;
  };
  const html = await (await got(new URL("app", base).href, { cache: "no-cache" })).text();
  await Promise.all(namedCode(html, base).map(async (u) => (await got(u)).arrayBuffer()));
}
