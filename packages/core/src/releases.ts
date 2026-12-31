// D1271: in which release a merged pull request went out. GitHub says neither on the pull request nor in an event, so the
// repository's newest releases are looked at now and then, once for all its pull requests that are merged and not out yet,
// and a release holds one when its merge commit is behind the release's tag.
import type { OwnedSeen } from "@ducter/protocol";

export const RELEASES_EVERY_MS = 30 * 60_000;
/** A repository that releases nothing is not asked for ever: this long after a merge it is let go. */
export const RELEASE_WITHIN_MS = 14 * 24 * 60 * 60_000;
/** Pull requests looked up in one round, so the first round after an update is no burst. */
const ROUND_MAX = 20;

export interface Merged {
  taskId: string;
  pr: string;
  seen: OwnedSeen;
}
type Call = (taskId: string, argv: string[]) => Promise<unknown>;

export function createReleases(o: { call: Call; now: () => number }) {
  /** Where each merged pull request's commit is, and the releases it was found not to be in. */
  const known = new Map<string, { sha: string; at: number; not: Set<string> }>();
  return {
    /** What was released since the last look, each with the release. A repository that can't be read is tried next time. */
    async look(merged: Merged[]): Promise<(Merged & { released: NonNullable<OwnedSeen["released"]> })[]> {
      const byRepo = new Map<string, Map<string, Merged[]>>();
      for (const m of merged) {
        const at = Date.parse(m.seen.standing?.at ?? m.seen.since);
        if (m.seen.state !== "merged" || m.seen.released || m.seen.letGo || !(o.now() - at < RELEASE_WITHIN_MS)) continue;
        const repo = m.pr.split("#")[0]!;
        const prs = byRepo.get(repo) ?? new Map<string, Merged[]>();
        prs.set(m.pr, [...(prs.get(m.pr) ?? []), m]);
        byRepo.set(repo, prs);
      }
      const out: (Merged & { released: NonNullable<OwnedSeen["released"]> })[] = [];
      let left = ROUND_MAX;
      for (const [repo, prs] of byRepo) {
        try {
          const via = [...prs.values()][0]![0]!.taskId;
          const got = ((await o.call(via, ["gh", "api", `repos/${repo}/releases?per_page=20`, "--jq", "[.[] | select(.draft | not) | {tag: .tag_name, at: .published_at, url: .html_url}]"])) ?? []) as { tag?: string; at?: string; url?: string }[];
          const releases = got.filter((r) => r.tag && r.at).sort((a, b) => a.at!.localeCompare(b.at!));
          for (const [pr, tasks] of prs) {
            const since = Date.parse(tasks[0]!.seen.since);
            // Nothing came out since anybody began on it.
            if (!releases.some((r) => Date.parse(r.at!) > since)) continue;
            let k = known.get(pr);
            if (!k) {
              if (left-- <= 0) break;
              const m = (await o.call(via, ["gh", "api", `repos/${repo}/pulls/${pr.split("#")[1]}`, "--jq", "{sha: .merge_commit_sha, at: .merged_at}"])) as { sha?: string; at?: string } | undefined;
              if (!m?.sha || !m.at) continue;
              known.set(pr, (k = { sha: m.sha, at: Date.parse(m.at), not: new Set() }));
            }
            for (const r of releases) {
              if (Date.parse(r.at!) < k.at || k.not.has(r.tag!)) continue;
              const c = (await o.call(via, ["gh", "api", `repos/${repo}/compare/${k.sha}...${encodeURIComponent(r.tag!)}?per_page=1`, "--jq", "{status}"])) as { status?: string } | undefined;
              if (c?.status !== "ahead" && c?.status !== "identical") {
                if (c?.status) k.not.add(r.tag!);
                continue;
              }
              for (const m of tasks) out.push({ ...m, released: { tag: r.tag!, at: r.at!, ...(r.url ? { url: r.url } : {}) } });
              known.delete(pr);
              break;
            }
          }
        } catch (err) {
          console.warn(`[releases] ${repo}: ${(err as Error).message}`);
        }
      }
      return out;
    },
  };
}
