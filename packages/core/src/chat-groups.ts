// D893 (design/channels.md §18.2): an Auto's owner connects a Slack channel to their Auto
// from inside Ducter: from the row 「让群里的人直接交给它…」 / "Take requests from a group…" on its page,
// or by telling the partner (把 #报销 交给报销核对). No flow repository and no `ducter auto apply`: the
// row is the app's (`from: "app"`) in channel-binding.json, and the posts go straight to the Auto
// (D883). The owner's own tap or words are the Go; nobody else reaches this (the page and the
// partner's turn are the home's own person's).
//
// Code guards: the channel is one Ducter's Slack app can see and is in (a fresh conversations.list),
// the app has every scope a binding needs, a file's row for the channel wins, one channel feeds one
// Auto. Nothing here reads a post.
import type { Bodies, ChatGroupPick, KeepGroups } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import type { ChannelBind } from "./channel-bind.ts";
import type { Channels } from "./channels/index.ts";

export type ChatGroupConnect =
  | { ok: true; channel: string; auto: string; fresh: boolean }
  /** off: Slack isn't connected to Ducter; update: its app lacks a scope (D531's reinstall); not_found:
   *  no such channel it can see; invite: the app isn't in it (`/invite @{app}` there first); file / taken:
   *  it already goes to `auto`; not_auto: that isn't an Auto that takes work. */
  | { ok: false; error: "off" | "update" | "not_found" | "invite" | "file" | "taken" | "not_auto" | "failed"; auto?: string; app?: string; channel?: string; url?: string };

export interface ChatGroups {
  /** The groups row of an Auto's page (undefined: not an Auto that takes work). */
  of(keepId: string): KeepGroups | undefined;
  /** The picker's channels, each marked with the Auto it already goes to. */
  list(): Promise<{ ok: true; list: ChatGroupPick[]; app: string; update?: true } | { ok: false; reason: "not_connected" | "failed" }>;
  /** 连上 / Connect, by the channel's id (the picker) or its name (the partner). */
  connect(keepId: string, which: { chat?: string; name?: string }): Promise<ChatGroupConnect>;
  /** 移除 / Remove an app row on this Auto's page. */
  remove(keepId: string, id: string): boolean;
  /** D1221: the same, by the channel's name (the person says it, never an id). */
  removeNamed(keepId: string, name: string): boolean;
}

export function createChatGroups(d: {
  log: LogStore;
  channels: Pick<Channels, "chats" | "bindable">;
  bind: Pick<ChannelBind, "connect" | "groups" | "lines" | "unbind">;
  /** The Auto a Keep is: its helper, the inbox a binding names (the helper's name), its title. */
  autoOf: (keepId: string) => { helperId: string; inbox: string; title: string } | undefined;
}): ChatGroups {
  /** What each channel handed in to this helper: its new items (a thread's first post taken as work). */
  const handed = (helperId: string) => {
    const n = new Map<string, number>();
    for (const e of d.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 5000 })) {
      const b = e.body as Bodies["bridge_msg"];
      if (b.direction !== "in" || b.helper !== helperId || b.binding?.kind !== "act" || (b.state && b.state !== "auto")) continue;
      n.set(b.binding.via.channel, (n.get(b.binding.via.channel) ?? 0) + 1);
    }
    return n;
  };
  const self: ChatGroups = {
    of(keepId) {
      const a = d.autoOf(keepId);
      if (!a) return undefined;
      const n = handed(a.helperId);
      const list = d.bind.groups(a.inbox).map((g) => ({
        id: g.id,
        name: g.channel,
        app: g.service ?? ("slack" as const),
        from: g.from,
        ...(g.replaced ? { replaced: true as const } : {}),
        // A replaced row hands nothing in (its file's row does); the count is the channel's.
        ...(!g.replaced && n.get(g.channel) ? { handed: n.get(g.channel)! } : {}),
      }));
      return { list, slack: d.channels.bindable("slack") };
    },
    async list() {
      const r = await d.channels.chats("slack");
      if (!r.ok) return r;
      const bound = new Map(d.bind.lines().filter((l) => !l.service && l.chat).map((l) => [l.chat!, l.auto]));
      return { ok: true, list: r.list.map((c) => ({ id: c.id, name: c.name, ...(c.private ? { private: true } : {}), member: c.member, url: c.url, ...(bound.get(c.id) ? { bound: bound.get(c.id)! } : {}) })), app: r.app, ...(r.update ? { update: true as const } : {}) };
    },
    async connect(keepId, which) {
      const a = d.autoOf(keepId);
      if (!a) return { ok: false, error: "not_auto" };
      const r = await d.channels.chats("slack");
      if (!r.ok) return { ok: false, error: r.reason === "not_connected" ? "off" : "failed" };
      if (r.update) return { ok: false, error: "update", app: r.app };
      const want = which.name?.trim().replace(/^#/, "").toLowerCase();
      const pick = which.chat ? r.list.find((c) => c.id === which.chat) : want ? r.list.find((c) => c.name.toLowerCase() === want) : undefined;
      if (!pick) return { ok: false, error: "not_found", ...(want ? { channel: want } : {}) };
      // Only a channel the app is in sends its posts to Ducter.
      if (!pick.member) return { ok: false, error: "invite", app: r.app, channel: pick.name, url: pick.url };
      const c = d.bind.connect({ chat: pick.id, channel: `#${pick.name}`, inbox: a.inbox, ...(r.me ? { owner: r.me } : {}) });
      if (!c.ok) return { ok: false, error: c.error, auto: c.auto, channel: pick.name };
      return { ok: true, channel: `#${pick.name}`, auto: a.title, fresh: c.fresh };
    },
    remove(keepId, id) {
      const a = d.autoOf(keepId);
      if (!a) return false;
      // Only an app row of this Auto: a file's row is unbound in Settings or removed in its file.
      if (!d.bind.groups(a.inbox).some((g) => g.id === id && g.from === "app")) return false;
      return d.bind.unbind(id);
    },
    removeNamed(keepId, name) {
      const bare = (x: string) => x.trim().replace(/^#/, "").toLowerCase();
      const g = self.of(keepId)?.list.find((x) => x.from === "app" && bare(x.name) === bare(name));
      return !!g && self.remove(keepId, g.id);
    },
  };
  return self;
}
