// D1318: a request that waited while nothing here could answer (a start, a long hold) is read when its sender may be long gone,
// and may have asked again since: a tool called twice. That the connection ended is known only some turns of
// the loop after the request itself: one on a Mac, two on Linux, three there with 300 KB in it. So what may act waits for a few.
const TURNS = 6;
/** A ring counts though nobody waits for its answer: GitHub hangs up after 10 s and doesn't ring again, and two rings are one round (D620). */
const RING = /^https?:\/\/[^/]+\/doorbell\//;

/** Its sender is gone. Only of what may act: a look costs nothing, and a socket says nothing before it is open. */
export async function gaveUp(req: Request): Promise<boolean> {
  if (req.method === "GET" || req.method === "HEAD" || RING.test(req.url)) return false;
  for (let i = 0; i < TURNS && !req.signal.aborted; i++) await Bun.sleep(0);
  return req.signal.aborted;
}
