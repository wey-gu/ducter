// D1318: a request that waited while nothing here could answer (a start, a long hold) is read when its sender may be long gone,
// and may have asked again since: a doorbell rung twice, a tool called twice. That the connection ended is known one turn of the
// loop after the request itself, so what may act waits for that turn.

/** Its sender is gone. Only of what may act: a look costs nothing, and a socket says nothing before it is open. */
export async function gaveUp(req: Request): Promise<boolean> {
  if (req.method === "GET" || req.method === "HEAD") return false;
  await Bun.sleep(0);
  return req.signal.aborted;
}
