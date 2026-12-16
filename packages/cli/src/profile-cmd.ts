// D1053: `ducter profile [seconds] [--json]`: the home samples its own CPU for 5–120 s (30 by
// default) and says where the time went: how busy it was, the longest the event loop was held,
// the functions that took the most, and the heaviest stacks. Function names and files only.
import type { ProfileReport, ServerFrame } from "@ducter/protocol";
import { connect, type Conn } from "./client.ts";
import type { T } from "./i18n.ts";
import type { Target } from "./home.ts";
import { notReached } from "./talk.ts";

interface Opts {
  t: T;
  target: Target;
  json: boolean;
  rest: string[];
  conn?: Conn;
  print?: (line: string) => void;
}

export async function cmdProfile(o: Opts): Promise<number> {
  const print = o.print ?? ((l: string) => console.log(l));
  const arg = o.rest[0];
  const seconds = arg === undefined ? 30 : Number(arg);
  if (!Number.isFinite(seconds) || seconds < 5 || seconds > 120) {
    print(o.t("profile.usage"));
    return 2;
  }
  const c = o.conn ?? (await connect(o.target));
  if (!c) {
    print(await notReached(o.t, o.target));
    return 1;
  }
  try {
    if (!o.json) print(o.t("profile.wait", { seconds: Math.round(seconds) }));
    c.send({ t: "profile", seconds });
    const f = await c.next((x: ServerFrame): x is Extract<ServerFrame, { t: "profile_result" }> => x.t === "profile_result", (seconds + 30) * 1000);
    if (!f?.report) {
      print(o.json ? JSON.stringify({ ok: false, error: f?.error ?? "timeout" }) : o.t("profile.failed", { reason: f?.error ?? "no answer" }));
      return 1;
    }
    if (o.json) print(JSON.stringify({ ok: true, report: f.report }));
    else for (const l of profileLines(o.t, f.report)) print(l);
    return 0;
  } finally {
    if (!o.conn) c.close();
  }
}

export function profileLines(t: T, r: ProfileReport): string[] {
  const out = [t("profile.head", { seconds: r.seconds, busy: r.busy, lag: Math.round(r.maxLagMs), over: r.lagsOver1s })];
  if (!r.samples) return [...out, t("profile.idle")];
  out.push("", t("profile.top"));
  for (const f of r.top) out.push(`  ${String(f.self).padStart(5)}%  ${String(f.incl).padStart(5)}%  ${f.fn}`);
  out.push("", t("profile.stacks"));
  for (const s of r.stacks) out.push(`  ${String(s.share).padStart(5)}%  ${s.stack}`);
  if (r.file) out.push("", t("profile.file", { file: r.file }));
  return out;
}
