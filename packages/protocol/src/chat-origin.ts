// D-PENDING-BRIDGEDOOR (design/channels.md §18.2): a team group reaches an Auto through Nowledge Mem's
// chat-app connector, which forwards a bound group's posts as ordinary Bridge mail to the Auto's
// contact and posts the Auto's Bridge reply back into that thread.
//
// The envelope is Mem's own proposal (2026-12-07; not VERIFIED against any Mem build yet). Mem derives it
// on the server, never from what a client wrote: the inbox / open row gains a structured
//   source = { kind: "im", provider, tenant_id, conversation_id, conversation_name, thread_id,
//              provider_message_id, provider_event_id, permalink, subject_id, principal_kind,
//              display_name_snapshot, on_behalf_of_member_id, member_name, identity_binding_id,
//              room_binding_id, room_binding_generation, verification_method, observed_at }
// and `references [{kind: "source", uri, title, media_type, size_bytes, origin: "chat_attachment"}]`;
// `body` is the person's words only. Only that structured field counts: nothing here reads the body.
// Everything that knows those names is in this file, so a rename on Mem's side is one edit here.

/** Where a forwarded post was said, as Mem's connector names it. */
export interface ChatOrigin {
  /** The chat app ("feishu", "slack", "dingtalk", …), lowercased (Mem's `provider`). */
  app: string;
  /** The app's id for the group (`conversation_id`). */
  chat: string;
  /** The group's name as people see it (`conversation_name`), when Mem gives one. */
  chatName?: string;
  /** The thread the post is in (`thread_id`; the group itself when the app has no threads). */
  thread: string;
  /** The one key per post: the app and its own message id (absent: the Bridge message id is the key). */
  key?: string;
  /** A link to the post in the app, when Mem gives one. */
  permalink?: string;
  /** Who wrote it: the app's id for them, the name shown then, and the Mem member when they are one. */
  sender: { id: string; name: string; member?: string };
  /** Its files, as Mem's references (chat attachments only). */
  attachments: { uri: string; name?: string; mediaType?: string; bytes?: number }[];
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : undefined);
const obj = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);

/** The one parser: a Bridge row as the inbox entry or `open` returned it (top level or under `message`), or nothing. */
export function chatOriginOf(raw: unknown): ChatOrigin | undefined {
  const r = obj(raw);
  if (!r) return undefined;
  const msg = obj(r.message);
  const s = obj(r.source) ?? obj(msg?.source);
  if (!s || s.kind !== "im") return undefined;
  const app = str(s.provider)?.toLowerCase();
  const chat = str(s.conversation_id);
  const id = str(s.subject_id);
  if (!app || !chat || !id) return undefined;
  const chatName = str(s.conversation_name);
  const pmid = str(s.provider_message_id);
  const permalink = str(s.permalink);
  // A member: Mem says the principal is one and names (or ids) them. Anyone else is unknown (D883's rule).
  const member = s.principal_kind === "member" ? (str(s.member_name) ?? str(s.on_behalf_of_member_id)) : undefined;
  const files: ChatOrigin["attachments"] = [];
  for (const list of [r.references, msg?.references])
    if (Array.isArray(list))
      for (const x0 of list) {
        const x = obj(x0);
        const uri = str(x?.uri);
        if (!x || !uri || x.origin !== "chat_attachment" || files.some((f) => f.uri === uri)) continue;
        const name = str(x.title);
        const mediaType = str(x.media_type);
        const bytes = typeof x.size_bytes === "number" ? x.size_bytes : undefined;
        files.push({ uri, ...(name ? { name } : {}), ...(mediaType ? { mediaType } : {}), ...(bytes !== undefined ? { bytes } : {}) });
      }
  return {
    app,
    chat,
    ...(chatName ? { chatName } : {}),
    thread: str(s.thread_id) ?? chat,
    ...(pmid ? { key: `${app}:${pmid}` } : {}),
    ...(permalink ? { permalink } : {}),
    sender: { id, name: str(s.display_name_snapshot) ?? id, ...(member ? { member } : {}) },
    attachments: files,
  };
}

/** The app's name as people write it ("feishu" → "Feishu"), for a line and a group's place. */
export function chatAppName(app: string): string {
  const k = app.toLowerCase();
  const known: Record<string, string> = { feishu: "Feishu", lark: "Lark", slack: "Slack", dingtalk: "DingTalk", wecom: "WeCom", wechat: "WeChat", telegram: "Telegram", teams: "Teams", discord: "Discord" };
  return known[k] ?? (k ? k[0]!.toUpperCase() + k.slice(1) : "chat");
}

/** One conversation per thread in one group of one app: the hand-off record's key and the follow-up's place. */
export const originConversation = (o: ChatOrigin) => `mem:${o.app}:${o.chat}/${o.thread}`;

/** The group's name for a line (as Mem says it; an unnamed group by its app). */
export const originGroup = (o: ChatOrigin) => o.chatName ?? `${chatAppName(o.app)} ${o.chat}`;
