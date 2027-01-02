// D1100 (design/link.md, part 3): the address on this computer where its agents reach Ducter's tools.
// It passes each call to the home. While the home is away it waits, then answers the call itself, so
// an agent's connection never breaks and it never gives the tools up (D1040). The device key is added
// here: it is no longer in an agent's configuration.
//
// D1321: what an agent asks before its session is open (who are you, what tools are there) is answered
// here from what came with the start, never by the home: Codex opens no session until it has both, and a
// home that stood still for a minute held up every start on every computer for that minute.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { listedFor, type OwnTools } from "@ducter/protocol/src/internal.ts";

export interface ToolsDoor {
  /** http://127.0.0.1:<port> */
  base: string;
  /** From now on a session with this Authorization is told of Ducter's tools here. */
  holds(authorization: string, own: OwnTools): HeldTools;
  stop(): void;
}
export interface HeldTools {
  /** Its session is open: a list asked for later is the home's newest when the home says it soon. */
  opened(): void;
  /** When the agent was last handed the list, by performance.now(); undefined: it never asked. */
  listedAt(): number | undefined;
  /** The session is over. */
  end(): void;
}

/** How long a call waits for a home that is away (agents give a tool call 60 s or more). */
export const TOOLS_HOLD_MS = 45_000;
/** How long a list asked for after the open waits for the home's newest. */
const LIST_WAIT_MS = 2000;
const RETRY_MS = 1000;

const AWAY = "Error: Ducter can't be reached right now, and nothing was recorded. Carry on with the work, and make this call again later.";

interface Held {
  own: OwnTools;
  open: boolean;
  listedAt?: number;
}

export function openToolsDoor(o: { home(): string; deviceToken(): string; holdMs?: number; retryMs?: number; listWaitMs?: number; fetch?: typeof fetch }): ToolsDoor {
  const go = o.fetch ?? fetch;
  const hold = o.holdMs ?? TOOLS_HOLD_MS;
  const held = new Map<string, Held>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname !== "/mcp") return new Response("not found", { status: 404 });
      const body = req.method === "POST" ? await req.text() : undefined;
      const headers = new Headers(req.headers);
      for (const h of ["host", "connection", "content-length", "accept-encoding"]) headers.delete(h);
      if (o.deviceToken()) headers.set("X-Ducter-Device", o.deviceToken()); // none on the home itself
      // One id for this call however often it is sent: the home answers a repeat, never runs it again.
      headers.set("X-Ducter-Call", crypto.randomUUID());
      const ask = async (signal?: AbortSignal) => {
        const r = await go(o.home().replace(/\/+$/, "") + url.pathname + url.search, { method: req.method, headers, ...(body === undefined ? {} : { body }), ...(signal ? { signal } : {}) });
        // A gateway in front of a home that is restarting.
        if (r.status === 502 || r.status === 503 || r.status === 504) return undefined;
        const out = new Headers(r.headers);
        for (const h of ["content-encoding", "content-length", "transfer-encoding", "connection"]) out.delete(h);
        return new Response(await r.arrayBuffer(), { status: r.status, headers: out });
      };
      const its = held.get(req.headers.get("authorization") ?? "");
      if (its) {
        if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } }); // as the home says it
        const method = methodOf(body);
        const list = method === "tools/list";
        const newest = list && its.open ? await ask(AbortSignal.timeout(o.listWaitMs ?? LIST_WAIT_MS)).catch(() => undefined) : undefined;
        // Its list, or its no to this session; an error page in front of a home that is down is neither.
        if (newest?.ok || newest?.status === 401) return newest;
        if (method && method !== "tools/call") {
          if (list) its.listedAt = performance.now();
          return answer(its.own, new Request(req.url, { method: "POST", headers: req.headers, body: body! }), url.searchParams.get("sandbox") === "read-only");
        }
      }
      for (const end = Date.now() + hold; ; ) {
        const r = await ask().catch(() => undefined); // away: once more until the hold is over
        if (r) return r;
        if (Date.now() >= end || req.signal.aborted) return away(body);
        await Bun.sleep(o.retryMs ?? RETRY_MS);
      }
    },
  });
  return {
    base: `http://127.0.0.1:${server.port}`,
    holds(authorization, own) {
      const mine: Held = { own, open: false };
      held.set(authorization, mine);
      return {
        opened: () => void (mine.open = true),
        listedAt: () => mine.listedAt,
        end: () => void (held.get(authorization) === mine && held.delete(authorization)), // a resumed session of the same task has its own
      };
    },
    stop: () => void server.stop(true),
  };
}

/** Everything but a call, answered as the home's own server does (core/src/mcp.ts). */
async function answer(own: OwnTools, req: Request, sandboxed: boolean): Promise<Response> {
  const server = new Server(own.server, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listedFor(own.tools, sandboxed) as never }));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const r = await transport.handleRequest(req);
    return new Response(r.body ? await r.arrayBuffer() : null, { status: r.status, headers: r.headers });
  } finally {
    await server.close().catch(() => {});
  }
}

/** The one JSON-RPC message's method, or undefined (several at once are the home's to answer). */
function methodOf(body: string | undefined): string | undefined {
  try {
    const m = JSON.parse(body ?? "") as { method?: unknown };
    return typeof m?.method === "string" ? m.method : undefined;
  } catch {
    return undefined;
  }
}

/** A tool call gets an ordinary failed result; anything else, a plain 503. */
function away(body: string | undefined): Response {
  try {
    const m = JSON.parse(body ?? "") as { id?: unknown; method?: string };
    if (m.method === "tools/call" && m.id !== undefined) return Response.json({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: AWAY }], isError: true } });
  } catch {
    /* not one JSON-RPC message */
  }
  return new Response("Ducter can't be reached right now", { status: 503 });
}
