// D856 (design/channels.md §18): 频道绑定 / channel binding. A team's flow repository says,
// in channels.md, which Slack channel feeds which Auto's inbox; `ducter auto apply` reads it, and this
// home's own Slack app (the one the partner talks through) carries the channel to the Auto. Slack
// splits Socket Mode events across every connection on one app token, so a second program on the
// same app would take Ducter's events away: the binding lives here, inside the one reader.
//
//  - D930: an Auto wakes only on what is addressed to it. A post at the top is
//    its `act` only when it @-mentions Ducter's bot (or names the Auto as @{title}); an @ of the bot
//    inside any thread calls it into that thread. A thread it was called into is one conversation:
//    every reply and reaction in it is a follow-up, and a reply that @-mentions only someone else is
//    passed on as context, marked so, never a new round. Everything else there is ignored in silence.
//    An Auto whose wake (or its channels.md row) says to read every new post keeps D883's door: each
//    post at the top is read, and an @ of the bot at the top is still the partner's.
//  - Who said it is what the chat app says: its user id and display name (D909: no people
//    table; the Auto's own words say whom it serves), never guessed from words.
//  - Attachments are kept in Nowledge Mem and passed as its references.
//  - To an Auto this home runs, it arrives exactly as Bridge mail to its inbox does (a bridge_msg in,
//    at the Auto's helper, recorded by the one hand-off store), so the Auto can't tell the difference.
//    To an Auto on another runtime, it goes as real Bridge mail (the partner's client sends it).
//  - The Auto's reply on that conversation is posted into the thread under 「{Auto}（{owner} 的 Auto）」.
//  - Never twice: each event has one key, kept here (a resend after a restart is dropped), and a mail
//    whose outcome is unknown is never sent again (D106). Slack's 429 is the hub's outbox's.
//
// D884: the same binding for a Feishu / Lark group, through the person's own Custom App
// (D622) over the long connection: a row whose id is a group's chat_id (oc_…), or one that names the
// app in its own column; the sender by their Feishu ids; the Auto's reply into the message's thread
// (reply_in_thread), its name first (Feishu shows only the app's own name). One binding, two apps:
// nothing here knows more of an app than its ids and the words for where a message was.
//
// D893: a row may come from the app too (`from: "app"`): the owner picked a channel on
// their Auto's page, or told the partner. It is kept here beside the file's rows; a file's row for the
// same channel replaces it (shown as replaced, never two), and a channel feeds one Auto. Connecting
// posts one notice in the channel, once. A file Slack won't let it read (a Slack Connect file the host
// keeps, research/297 A.1) is named to the Auto as unread, never dropped in silence. A file it read is
// kept in the home's media store and handed to the Auto's task as a person's own picture or file is
// (the runner's image input; the files line with its path where the task runs); Mem keeps a copy as
// an extra. One it couldn't keep anywhere is unread ("not_saved"), never a bare name.
//
// Code guards only what it must: which channel is bound (the file and the person's unbind), the
// conversation's identity, and who sent it. What the Auto does with it is its own file's business.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isImageType, type Bodies, type ChannelKind, type LangTag, type MediaRef } from "@ducter/protocol";
import type { HandoffBody } from "@ducter/protocol/src/handoff.ts";
import { HANDOFF_TERMINAL } from "@ducter/protocol/src/handoff.ts";
import { BOUND_MSG } from "@ducter/protocol/src/helpers.ts";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import type { ChannelDoor, DoorJudge } from "./channel-door.ts";
import { FileUnread, type BoundEvent, type MissedSource } from "./channels/port.ts";

export const CHANNEL_BIND_FILE = "channel-binding.json";
export { BOUND_MSG };
const SEEN_MAX = 5000;
const CONVS_MAX = 500;
const FILE_MAX = 20 * 1024 * 1024;
/** A thread is read back (replies, reactions) while it is this young. */
const OPEN_DAYS = 14;

/** The chat apps a channel may be bound in (absent on a row or a conversation: Slack). */
export type BindService = "slack" | "feishu";
const svcOf = (x: { service?: BindService }): BindService => x.service ?? "slack";

/** One row of channels.md: a channel (its #name, its id when written) feeding one inbox. */
export interface BindRow {
  id: string;
  /** Feishu / Lark: a group (`channel` is its name, without a #). Absent: Slack. */
  service?: "feishu";
  channel: string;
  channelId?: string;
  inbox: string;
  /** The Auto's title and owner, from its file in the same repository (absent: the file wasn't read).
   *  An app row: the owner as the chat app knows them (the person linked there). */
  title?: string;
  owner?: string;
  /** D893: the owner connected it in Ducter (absent: a repository's file). */
  from?: "app";
  /** When an app row was connected. */
  at?: string;
  /** D930: its row says to read every new post there (absent: only what is addressed to the Auto). */
  every?: true;
}

/** D893: why an attachment couldn't be read (the Auto is told it exists). "not_saved": it couldn't be
 *  read or kept anywhere the Auto's task can open it (a fetch that failed, no store, a save that failed). */
export type Unread = "no_access" | "external" | "too_large" | "not_saved";

interface Conv {
  inbox: string;
  service?: "feishu";
  chat: string;
  thread: string;
  root: string;
  at: string;
  /** Every message id delivered on it (the root first). */
  ids: string[];
  /** The Slack messages in it: the people's and the Auto's posts (a reaction names one of these). */
  ts: string[];
  /** The Auto's own posts in it, by ts: the first line of each (a reaction on one is on its own words). */
  mine?: Record<string, string>;
  /** Follow-ups that came before any task of the Auto took the conversation. */
  pending?: { messageId: string; text: string; who: string; whoId: string; member?: string; unknown?: true; owner?: true; media?: MediaRef[] }[];
  /** D930: replies said to someone else after its task ended, carried into its next round. */
  context?: string[];
  /** D934: follow-ups that reopen the item's ended task, held while its Auto isn't
   *  ready (D890); each runs once, in order, on the first flush after it is. */
  held?: { taskId: string; body: Bodies["bridge_msg"] }[];
  /** D981: each run's one status post in this thread, by its task: the post's id. */
  status?: Record<string, string>;
  /** D979: people the Auto mentioned since the last message from a person here. */
  mentioned?: string[];
}

interface State {
  repo?: string;
  commit?: string;
  at?: string;
  rows: BindRow[];
  /** Rows the person unbound in Settings (by id). */
  off: string[];
  /** D893: rows the owner connected in Ducter (kept across a repository's apply). */
  app: BindRow[];
  convs: Record<string, Conv>;
  seen: string[];
  /** Bridge mail to another runtime: its message id → the conversation; unknown outcomes are never resent. */
  sent: Record<string, string>;
  /** Mail to another runtime that wasn't admitted yet (sent again later; never one with an unknown outcome). */
  queue: { key: string; inbox: string; text: string; conv: string; messageId: string }[];
  /** Each bound channel's newest message ts read (what a catch-up reads after), by channel id. */
  last: Record<string, string>;
  /** A row bound by name: the channel id it was found at. */
  chats: Record<string, string>;
  /** D979: Slack user ids with a role in the repository's people table. */
  mentionable?: string[];
}

/** One message on its way to the Auto: the rendered mail, who sent it, and the poster's own words (for the reader). */
type Msg = {
  messageId: string;
  text: string;
  kind: "act" | "follow-up";
  who: string;
  whoId: string;
  member?: string;
  unknown?: true;
  /** D946: the Auto's owner themself, by the account they linked (D939 G): their words can be a rule for from now on. */
  owner?: true;
  raw?: { text: string; files: string[]; reaction?: string; removed?: true };
  /** Addressed to the Auto (an @ of the bot, or its name): it is never read first. */
  addressed?: true;
  /** A reply in its thread that @-mentions only someone else: to its task while the item is open (D953), else context for the next round. */
  context?: true;
  /** D893: its files, kept in the home's media store (for an Auto this home runs). */
  media?: MediaRef[];
};
/** Context kept for a conversation's next round, at most. */
const CONTEXT_MAX = 20;

export type BindingMail = (inbox: string, text: string, messageId: string) => Promise<{ ok: true; messageId: string } | { ok: false; unknown?: boolean }>;

export interface ChannelBindDeps {
  /** D939 (G): the person's own account in a chat app (the one they linked): what they say in a
   *  bound thread is the owner's own words when the Auto is theirs, never a colleague's to ask about. */
  self?: (service: "slack" | "feishu") => string | undefined;
  dataDir: string;
  log: LogStore;
  now: () => number;
  lang: () => LangTag;
  handoffs?: { givenAgent(a: { body: Bodies["bridge_msg"]; at: string; title?: string }): HandoffBody | undefined; byMessage(id: string): HandoffBody | undefined };
  /** The Auto this home runs at that inbox: its helper (its Bridge address here), title and owner. */
  local: (
    inbox: string,
  ) => { helper: string; title: string; owner?: string; /** What it takes (its helper's words), for the reader. */ about?: string; /** D930: its wake says to read every new post. */ every?: boolean } | undefined;
  /** D883: the cheapest model reads a new post: work for the Auto, or not (no item). Absent: every post is work. */
  judge?: DoorJudge;
  /** D883: the home takes an item for an Auto it runs (its task opens now), instead of waking the owner's partner. */
  door?: Pick<ChannelDoor, "canTake" | "take"> & Partial<Pick<ChannelDoor, "reopened">>;
  /** Words into a task (the runner's send): one at work, or the item's ended task it reopens. */
  tellTask: (taskId: string, text: string, media?: MediaRef[]) => Promise<boolean>;
  /** Whether a task is still at work (a follow-up for an ended one reopens it). */
  atWork: (taskId: string) => boolean;
  /** D934: whether the task may be reopened (absent: yes). A task the person dropped
   *  is not: its conversation's next word is a new round. */
  canReopen?: (taskId: string) => boolean;
  /** D890: whether the Auto is ready to run now (absent: yes). Not ready: the follow-up is held, and its
   *  one line is the Ready check's own (said once per check); it runs on the next flush once ready. */
  ready?: (helperId: string) => Promise<boolean>;
  /** The hub: a post into the thread under the Auto's name; its ts. `kind`: the chat app (absent: Slack). */
  /** `mentions`: user ids the text may mention for real (D979). */
  post: (chat: string, text: string, thread: string, as: { name: string; icon?: string }, kind?: ChannelKind, mentions?: string[]) => Promise<string | undefined>;
  /** D981: the hub: whether the chat app edits a post, and an Auto's post edited in place. */
  canEdit?: (kind?: ChannelKind) => boolean;
  edit?: (chat: string, id: string, text: string, as: { name: string }, kind?: ChannelKind) => Promise<boolean>;
  /** The hub: a channel's name without the # (for a row that names it). */
  chatName?: (chat: string, kind?: ChannelKind) => Promise<string | undefined>;
  /** D893: a file kept in the home's media store (what a person's own pictures go through): the ref
   *  the Auto's task gets it by. Throws or undefined when it can't be kept. */
  keep?: (bytes: Uint8Array, name: string) => MediaRef | undefined;
  /** A file kept in Nowledge Mem too (an extra; the only way for an Auto on another runtime): its
   *  reference, or undefined when it wasn't kept. */
  saveFile?: (bytes: Uint8Array, name: string) => Promise<string | undefined>;
  /** D893: one line of Ducter's own into a channel (the notice on connecting), never a thread. */
  notice?: (chat: string, text: string, kind?: ChannelKind) => void;
  onChange?: () => void;
}

export interface ChannelBind {
  /** `ducter auto apply` read the repository: its channels.md (null: none) and the Autos' titles by inbox. */
  load(a: { repo: string; commit: string; channels: string | null; autos: { inbox: string; title: string; owner?: string }[]; /** The people table's text (null or absent: none). */ people?: string | null }): { rows: number; channels: string[] };
  /** The repository the binding came from (the 10-minute look reads it again). */
  repo(): string | undefined;
  /** A bound channel's message or reaction (true: it was the binding's). */
  incoming(e: BoundEvent): Promise<boolean>;
  /** Settings' lines: one per bound channel the person hasn't unbound (`service` absent: Slack); `from`:
   *  a repository's file or the app. */
  lines(): { id: string; channel: string; auto: string; /** D930: reads every new post, not only what is addressed to it. */ every?: true; service?: "feishu"; from: "file" | "app"; /** The channel's id, once known. */ chat?: string }[];
  /** A file's row: the person's unbind; an app row: removed. */
  unbind(id: string): boolean;
  /**
   * D893: the owner connects a channel to an Auto's inbox in Ducter. Refused when a file's
   * row binds it (`file`) or another Auto has it (`taken`); `auto` names where it goes. `fresh`: a new
   * row (its notice was posted); connecting the same channel to the same Auto again is that row.
   */
  connect(a: { service?: BindService; chat: string; channel: string; inbox: string; owner?: string }): { ok: true; id: string; fresh: boolean } | { ok: false; error: "file" | "taken"; auto: string };
  /** D893: an Auto's channels for its page: the file's rows, then the app's (a replaced one marked). */
  groups(inbox: string): { id: string; channel: string; channelId?: string; service?: "feishu"; from: "file" | "app"; replaced?: true }[];
  /** A message id this binding delivered (its reply goes into the thread). */
  owns(messageId: string): boolean;
  /** The Auto's reply on a conversation, posted into its thread; true when it went. */
  reply(messageId: string, text: string): Promise<boolean>;
  /**
   * D981: a run's one status post in the thread, `run` its task: the first call posts
   * it, every later one edits that same post (kept with the conversation, so a restart edits it too).
   * "posted" or "edited" when it went; "cant" when the chat app can't edit (nothing posted: the
   * caller falls back); false when the post or the edit failed. Never a second status post for a run.
   */
  status(messageId: string, run: string, text: string): Promise<"posted" | "edited" | "cant" | false>;
  /** Bridge mail that answers what this binding sent to another runtime (its id in our sent mail). */
  answers(inReplyTo: string): boolean;
  /** That answer, posted into the thread. */
  relay(inReplyTo: string, text: string): Promise<boolean>;
  /** The partner's Bridge client, for an Auto on another runtime (absent while Bridge is off). */
  setMail(fn: BindingMail | undefined): void;
  /** On start and every reconnect: each bound channel's messages since the last one read, its open
   *  threads' replies, and the reactions standing on their messages; each delivered once. */
  catchUp(src: MissedSource, kind?: ChannelKind): Promise<void>;
  /** Follow-ups waiting for a task, and mail waiting for Bridge: tried again (a hand-off changed; a minute's look). */
  flush(): Promise<void>;
}

const WORDS = {
  zh: { notice: "在这个频道里 @ 我或 @{auto}，就会交给 {as}。", noticeEvery: "这个频道的帖子会交给 {as}。", context: "（这句 @ 的是别人，不是你；是不是要你做，你来判断）", contextHead: "这个帖子里之前说给别人的（供参考）：", unread: "（读不到附件{names}，可以在帖子里请对方换个方式发）", unreadName: "「{name}」", unreadSep: "", picture: "（附了一张图「{name}」，图片 {id}，随这条消息给你：先看图）", attached: "（附了一个文件「{name}」，文件 {id}，在哪里读随这条消息说明）", as: "{auto}（{owner} 的 Auto）", said: "{who} 在{where}：{text}", reacted: "{who} 在{where} 点了 :{reaction}:", selfAs: "{who}（{owner} 本人）", reactedMine: "{who} 在{where}你发的「{text}」上点了 :{reaction}:", unreacted: "{who} 在{where} 撤回了 :{reaction}:", file: "附件", group: "「{name}」", channel: " #{name}" },
  en: { notice: "@-mention me or @{auto} in this channel and it goes to {as}.", noticeEvery: "Posts in this channel go to {as}.", context: " (this @-mentions someone else, not you; judge whether it is yours to do)", contextHead: "Said to others earlier in this thread (context):", unread: " (couldn't read the attachment{names}; ask in the thread for it another way)", unreadName: " {name}", unreadSep: ",", picture: " (a picture is attached: {name}, picture {id}; it comes with this message: look at it)", attached: " (a file is attached: {name}, file {id}; where to read it comes with this message)", as: "{auto} ({owner}'s Auto)", said: "{who} in {where}: {text}", reacted: "{who} reacted :{reaction}: in {where}", selfAs: "{who} ({owner} themself)", reactedMine: "{who} reacted :{reaction}: in {where} on your message “{text}”", unreacted: "{who} took back :{reaction}: in {where}", file: "attachment", group: "{name}", channel: "#{name}" },
};
/** A Slack channel's id (C…/G…) or a Feishu group's chat_id (oc_…). */
const SLACK_ID = /^[CG][A-Z0-9]{6,}$/;
const FEISHU_ID = /^oc_[A-Za-z0-9]{6,}$/;
/** The chat app a row's own column names (飞书 / Feishu / Lark), else undefined. */
const appOf = (v: string): "feishu" | "slack" | undefined => (/^(feishu|lark|飞书)$/i.test(v.trim()) ? "feishu" : /^slack$/i.test(v.trim()) ? "slack" : undefined);
/** The label a message carries for where it came from (`Slack #claim`, `Feishu 报销群`). */
const labelOf = (row: { service?: BindService; channel: string }) => `${svcOf(row) === "feishu" ? "Feishu" : "Slack"} ${row.channel}`.trim();
const wordsOf = (lang: LangTag) => (String(lang).toLowerCase().startsWith("zh") ? WORDS.zh : WORDS.en);
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
// An underscore inside a word is part of it (Feishu's oc_… and ou_… ids); only emphasis around a cell is dropped.
const clean = (s: string) => s.replace(/[`*]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim().replace(/^_+|_+$/g, "").trim();

/** The cells of one Markdown table row (`| a | b |`). */
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

/**
 * channels.md: the first Markdown table whose header names a channel and an inbox ("Channel |
 * Channel id | Feeds inbox | Auto"). A row with no inbox, or no channel, binds nothing.
 */
export function parseChannelsMd(text: string): BindRow[] {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i]!.trim().startsWith("|") || !/^\s*\|?\s*:?-{2,}/.test(lines[i + 1]!)) continue;
    const head = cells(lines[i]!).map((h) => clean(h).toLowerCase());
    const inboxAt = head.findIndex((h) => /inbox|收件/.test(h));
    const idAt = head.findIndex((h) => /\bid\b/.test(h));
    // D884: a column naming the chat app (`App`, `Chat app`, `聊天软件`), for a row by name only.
    const appAt = head.findIndex((h, n) => n !== idAt && n !== inboxAt && /^(app|chat app|im|聊天软件|应用)$/.test(h));
    const nameAt = head.findIndex((h, n) => n !== idAt && n !== inboxAt && n !== appAt && /channel|频道|群|group/.test(h));
    // D930: a `Reads` column (`读`) whose cell says every post (`every post`,
    // `all`, `每条`, `全部`) keeps D883's read-every-post door; anything else is what is addressed to it.
    const readsAt = head.findIndex((h, n) => n !== idAt && n !== inboxAt && n !== appAt && n !== nameAt && /^(reads|读|读哪些)$/.test(h));
    if (inboxAt < 0 || nameAt < 0) continue;
    const out: BindRow[] = [];
    for (let j = i + 2; j < lines.length && lines[j]!.trim().startsWith("|"); j++) {
      const c = cells(lines[j]!).map(clean);
      const inbox = (c[inboxAt] ?? "").toLowerCase();
      const cid = idAt >= 0 ? (c[idAt] ?? "").trim() : "";
      // A Feishu group's chat_id says which app it is; else the row's own app column; else Slack.
      const service = FEISHU_ID.test(cid) ? "feishu" : SLACK_ID.test(cid) ? "slack" : (appOf(appAt >= 0 ? (c[appAt] ?? "") : "") ?? "slack");
      const name = (c[nameAt] ?? "").replace(service === "slack" ? /^#/ : /^$/, "").trim();
      const valid = service === "feishu" ? FEISHU_ID : SLACK_ID;
      if (!/^[a-z0-9-]{1,48}$/.test(inbox) || (!name && !valid.test(cid))) continue;
      const channel = service === "feishu" ? name || cid : `#${name || cid}`;
      const every = readsAt >= 0 && /^(every( new)? posts?|all( posts)?|每条|每一条|全部|所有)/i.test((c[readsAt] ?? "").trim());
      out.push({ id: hash(`${service === "feishu" ? "feishu:" : ""}${channel}|${inbox}`).slice(0, 12), ...(service === "feishu" ? { service } : {}), channel, ...(valid.test(cid) ? { channelId: cid } : {}), inbox, ...(every ? { every: true as const } : {}) });
    }
    return out;
  }
  return [];
}

/**
 * D979: the Slack user ids a run may mention, from the repository's people table
 * (flow's `auto/tables/people.md`): the first csv block (fenced) or Markdown table whose header names a
 * Slack user id and roles; a row counts only with a valid id and at least one role.
 */
export function mentionableIn(text: string): string[] {
  const split = (line: string, sep: string) => {
    const out: string[] = [];
    let cur = "", q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === sep && !q) out.push(cur.trim()), (cur = "");
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const rowsOf = (lines: string[], sep: string): string[][] => lines.map((l) => (sep === "|" ? split(l.trim().replace(/^\|/, "").replace(/\|$/, ""), "|") : split(l, ",")));
  const tables: string[][][] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (/^```csv\b/.test(lines[i]!.trim())) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i]!.trim().startsWith("```"); i++) if (lines[i]!.trim()) body.push(lines[i]!);
      tables.push(rowsOf(body, ","));
    } else if (lines[i]!.trim().startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      const body = [lines[i]!];
      for (i += 2; i < lines.length && lines[i]!.trim().startsWith("|"); i++) body.push(lines[i]!);
      tables.push(rowsOf(body, "|"));
    }
  }
  for (const t of tables) {
    const head = (t[0] ?? []).map((h) => h.toLowerCase());
    const idAt = head.findIndex((h) => /slack/.test(h) && /id/.test(h));
    const rolesAt = head.findIndex((h) => /^roles?$/.test(h));
    if (idAt < 0 || rolesAt < 0) continue;
    const ids = t.slice(1).filter((r) => /^[UW][A-Z0-9]{2,}$/.test(r[idAt] ?? "") && (r[rolesAt] ?? "").trim()).map((r) => r[idAt]!);
    return [...new Set(ids)];
  }
  return [];
}

export function createChannelBind(d: ChannelBindDeps): ChannelBind {
  const path = join(d.dataDir, CHANNEL_BIND_FILE);
  const empty = (): State => ({ rows: [], off: [], app: [], convs: {}, seen: [], sent: {}, queue: [], last: {}, chats: {} });
  const read = (): State => {
    try {
      if (!existsSync(path)) return empty();
      const j = JSON.parse(readFileSync(path, "utf8"));
      return { ...empty(), ...j };
    } catch {
      return empty();
    }
  };
  let st = read();
  const seen = new Set(st.seen);
  // A message logged just before a crash (and not yet in the file) is seen too: the Log is the truth.
  for (const e of d.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 5000 })) {
    const b = e.body as Bodies["bridge_msg"];
    if (b.direction === "in" && b.messageId.startsWith(BOUND_MSG)) seen.add(b.messageId);
  }
  const working = new Set<string>(); // keys being delivered now (Slack resends one not acknowledged in 3 s)
  const names = new Map<string, string | null>(); // "app:channel id" → its name (null: the app couldn't say)
  let mail: BindingMail | undefined;
  const save = () => {
    st.seen = [...seen].slice(-SEEN_MAX);
    const keys = Object.keys(st.convs);
    if (keys.length > CONVS_MAX) for (const k of keys.sort((a, b) => st.convs[a]!.at.localeCompare(st.convs[b]!.at)).slice(0, keys.length - CONVS_MAX)) delete st.convs[k];
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(st, null, 2) + "\n", { mode: 0o600 });
    renameSync(tmp, path);
    try {
      chmodSync(path, 0o600);
    } catch {
      /* best effort */
    }
  };
  const iso = () => new Date(d.now()).toISOString();
  const note = (what: string) => console.info(`[channel-binding] ${what}`);
  /** The file's rows the person hasn't unbound. */
  const fileLive = () => st.rows.filter((r) => !st.off.includes(r.id));
  const bareName = (r: { service?: BindService; channel: string }) => (svcOf(r) === "slack" ? r.channel.replace(/^#/, "") : r.channel).toLowerCase();
  /** A file's row that binds the same channel as this app row (by its id, else by its name): it wins (never two). */
  const fileFor = (a: { service?: BindService; channelId?: string; channel: string }) =>
    fileLive().find((r) => svcOf(r) === svcOf(a) && ((!!a.channelId && (r.channelId === a.channelId || st.chats[r.id] === a.channelId)) || (!r.channelId && bareName(r) === bareName(a))));
  const live = () => [...fileLive(), ...st.app.filter((a) => !fileFor(a))];
  /** Every row, the file's first (an Auto's reply finds its name and owner here). */
  const allRows = () => [...st.rows, ...st.app];

  /** The row a channel is bound by: its id, else its name as the chat app says it. */
  const rowFor = async (chat: string, service: BindService = "slack"): Promise<BindRow | undefined> => {
    const rows = live().filter((r) => svcOf(r) === service);
    if (!rows.length) return undefined;
    const byId = rows.find((r) => r.channelId === chat || st.chats[r.id] === chat);
    if (byId) return byId;
    if (!rows.some((r) => !r.channelId)) return undefined;
    const nk = `${service}:${chat}`;
    if (!names.has(nk)) names.set(nk, (await (service === "slack" ? d.chatName?.(chat) : d.chatName?.(chat, service))?.catch(() => undefined)) ?? null);
    const name = names.get(nk);
    const bare = (r: BindRow) => (svcOf(r) === "slack" ? r.channel.slice(1) : r.channel);
    const row = name ? rows.find((r) => !r.channelId && bare(r).toLowerCase() === name.toLowerCase()) : undefined;
    // Found by its name: its id is kept, and from now on a catch-up reads it back too.
    if (row) (st.chats[row.id] = chat), (st.last[chat] ??= nowTs());
    return row;
  };
  /** Slack's ts for now: a catch-up never reads what was said before the binding. */
  const nowTs = () => `${Math.floor(d.now() / 1000)}.000000`;
  const later = (a: string, b: string) => (Number(a.split(".")[0]) - Number(b.split(".")[0]) || Number(a.split(".")[1] ?? 0) - Number(b.split(".")[1] ?? 0)) > 0;
  const heard = (chat: string, ts: string) => {
    if (!st.last[chat] || later(ts, st.last[chat])) st.last[chat] = ts;
  };
  const catching = new Map<BindService, Promise<void>>();
  const autoOf = (row: BindRow) => {
    const l = d.local(row.inbox);
    return { title: l?.title ?? row.title ?? row.inbox, owner: l?.owner ?? row.owner, helper: l?.helper };
  };
  /** D930: the Auto reads every new post there (its wake, or its row), not only what is addressed to it. */
  const everyOf = (row: BindRow) => !!row.every || !!d.local(row.inbox)?.every;
  /** The Auto named as @{its title} or @{its inbox} in the words (a name, typed: no chat app knows it as a user). */
  const namedIn = (text: string | undefined, row: BindRow) => {
    if (!text) return false;
    const t = text.toLowerCase();
    const a = autoOf(row);
    return [a.title, row.inbox].some((n) => !!n && n.trim().length > 1 && t.includes(`@${n.trim().toLowerCase()}`));
  };
  const convOfMsg = (messageId: string) => Object.values(st.convs).find((c) => c.ids.includes(messageId));

  /** The words a Bridge message carries for it: one readable line, then the binding's fields (expenses/slack.md's shape). */
  const render = (env: Record<string, unknown>, line: string) => `${line}\n\n\`\`\`json\n${JSON.stringify(env, null, 2)}\n\`\`\``;

  const logIn = (body: Bodies["bridge_msg"]) => d.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body });

  /** D883: a new item is read first; only "not" (thanks, chit-chat) keeps it from the Auto. */
  const isWork = async (row: BindRow, m: Msg): Promise<boolean> => {
    // Addressed to the Auto: it was asked, so it answers (its own task can still decline).
    // D933: a reaction taken back asks nothing new; with no task on it, it is not work.
    if (m.raw?.removed) return false;
    if (!d.judge || !m.raw || m.addressed) return true;
    const a = autoOf(row);
    const l = d.local(row.inbox);
    const v = await d.judge({ auto: a.title, about: l?.about ?? "", channel: row.channel, who: m.who, text: m.raw.text, files: m.raw.files, ...(m.raw.reaction ? { reaction: m.raw.reaction } : {}) }).catch(() => undefined);
    return v !== "not";
  };

  /** D934: a follow-up into the item's task, reopening it when it ended. D890: while
   *  the Auto isn't ready it is held (logged `held`, the Ready check's one line said by its gate), and
   *  runs on the first flush after; one held before keeps every later one behind it, in order. */
  const reopen = async (c: Conv, helper: string, taskId: string, body: Bodies["bridge_msg"]) => {
    if (c.held?.length || (d.ready && !(await d.ready(helper)))) {
      (c.held ??= []).push({ taskId, body });
      logIn({ ...body, taskId, state: "held" });
      return;
    }
    await tellReopened(taskId, body);
  };
  const tellReopened = async (taskId: string, body: Bodies["bridge_msg"]) => {
    if (!d.atWork(taskId)) d.door?.reopened?.(taskId);
    logIn({ ...body, taskId, state: "task" });
    await d.tellTask(taskId, body.text, body.media);
  };

  /** Into the Auto this home runs, as Bridge mail to its inbox would come. */
  const deliverLocal = async (c: Conv, row: BindRow, helper: string, m: Msg) => {
    const binding = { conversation: `${svcOf(c)}:${c.chat}/${c.thread}`, kind: m.kind, via: { kind: svcOf(c), channel: row.channel, thread: c.thread }, who: m.who, whoId: m.whoId, ...(m.member ? { member: m.member } : {}), ...(m.unknown ? { unknown: true as const } : {}), ...(m.owner ? { owner: true as const } : {}) };
    const base: Bodies["bridge_msg"] = { direction: "in", messageId: m.messageId, from: labelOf(row), agent: labelOf(row), helper, text: m.text, sentAt: iso(), binding, ...(m.media?.length ? { media: m.media } : {}) };
    if (m.kind === "follow-up") {
      const h = d.handoffs?.byMessage(c.root);
      if (h && !HANDOFF_TERMINAL.has(h.state)) {
        if (h.taskId && d.atWork(h.taskId)) {
          // One thread is one conversation: its follow-up goes into the task already on it.
          logIn({ ...base, taskId: h.taskId, state: "task" });
          await d.tellTask(h.taskId, m.text, m.media);
          return;
        }
        if (!h.taskId) {
          // Nothing took it yet: it waits for the task that takes the conversation.
          (c.pending ??= []).push({ messageId: m.messageId, text: m.text, who: m.who, whoId: m.whoId, ...(m.member ? { member: m.member } : {}), ...(m.unknown ? { unknown: true as const } : {}), ...(m.owner ? { owner: true as const } : {}), ...(m.media?.length ? { media: m.media } : {}) });
          return;
        }
      }
      // D953: while the thread's item is open its task reads every reply, one that @-mentions someone
      // else too (hel 2026-12-10: the owner's "can you fix it? ask @Qizhi if you need help" waited
      // between rounds and never reached the run). Who it was said to is a fact on the line; the task judges.
      const itemOpen = !!h?.taskId && !HANDOFF_TERMINAL.has(h.state) && d.canReopen?.(h.taskId) !== false;
      // D930: said to someone else, with no open item on it: never a round of its own.
      // It is kept for the conversation's next round, and nobody is woken.
      if (m.context && !itemOpen) {
        c.context = [...(c.context ?? []), m.text.split("\n")[0]!].slice(-CONTEXT_MAX);
        logIn({ ...base, state: "not_work" });
        return;
      }
      // D934: one thread is one item. Its task ended: the same task takes the
      // follow-up as its next turn (hel, 2026-12-08: the approver's :ok: came two minutes after its task
      // was ended, went to the reader as a new round, and was dropped as not work). While the item is
      // still open it is the task's to read; once it finished, the reader still keeps a thanks from
      // waking it.
      if (h?.taskId && d.canReopen?.(h.taskId) !== false) {
        if (HANDOFF_TERMINAL.has(h.state) && !d.atWork(h.taskId) && !(await isWork(row, m))) {
          logIn({ ...base, taskId: h.taskId, state: "not_work" });
          return;
        }
        if (c.context?.length) {
          const W = wordsOf(d.lang());
          base.text = `${base.text}\n\n${W.contextHead}\n${c.context.map((x) => `- ${x}`).join("\n")}`;
          c.context = undefined;
        }
        await reopen(c, helper, h.taskId, base);
        return;
      }
      // Its task was dropped (or nothing in it was work yet): the conversation's next round, as new mail to the inbox.
      c.root = m.messageId;
    }
    // What was said to others in this thread since its last round rides along with the new one.
    if (c.context?.length) {
      const W = wordsOf(d.lang());
      base.text = `${base.text}\n\n${W.contextHead}\n${c.context.map((x) => `- ${x}`).join("\n")}`;
      c.context = undefined;
    }
    // Not work (thanks, people talking to each other): kept in the Log, no item, no reply, nobody woken.
    if (!(await isWork(row, m))) {
      logIn({ ...base, state: "not_work" });
      return;
    }
    // The binding is the owner's go for work arriving here: the home opens the Auto's task itself
    // (under its daily cap), and the owner's partner is never woken by it.
    if (d.door?.canTake(helper)) {
      const e = logIn({ ...base, state: "auto" });
      const rec = d.handoffs?.givenAgent({ body: base, at: e.ts });
      // D914: the Auto's first word in the thread, said only now that the door read took
      // it as work (its own "work", or "unsure, so work"): who is speaking and what it took.
      const a = autoOf(row);
      const ack = { auto: a.title, ...(a.owner ? { owner: a.owner } : {}), text: m.raw?.text ?? "", files: m.raw?.files ?? [], ...(m.raw?.reaction ? { reaction: m.raw.reaction } : {}) };
      if (rec && !rec.taskId) await d.door.take({ record: rec, body: base, ack }).catch((err) => note(`the Auto's task didn't open: ${(err as Error).message}`));
      return;
    }
    const e = logIn(base);
    d.handoffs?.givenAgent({ body: e.body as Bodies["bridge_msg"], at: e.ts });
  };

  /** To an Auto on another runtime: real Bridge mail, never sent twice. */
  const deliverRemote = async (q: State["queue"][number]): Promise<"sent" | "later" | "unknown"> => {
    if (!mail) return "later";
    const r = await mail(q.inbox, q.text, q.messageId).catch(() => ({ ok: false as const, unknown: true }));
    if (r.ok) {
      st.sent[r.messageId] = q.conv;
      return "sent";
    }
    return r.unknown ? "unknown" : "later";
  };

  const deliver = async (c: Conv, row: BindRow, m: Msg) => {
    c.ids.push(m.messageId);
    const helper = d.local(row.inbox)?.helper;
    if (helper) return deliverLocal(c, row, helper, m);
    if (m.kind === "act" && !(await isWork(row, m))) {
      logIn({ direction: "in", messageId: m.messageId, from: labelOf(row), agent: labelOf(row), text: m.text, sentAt: iso(), state: "not_work" });
      return;
    }
    const q = { key: m.messageId, inbox: row.inbox, text: m.text, conv: `${c.chat}/${c.thread}`, messageId: m.messageId };
    const r = await deliverRemote(q);
    if (r === "later") st.queue.push(q);
    if (r === "unknown") note("a mail's outcome is unknown; it is not sent again");
  };

  const api: ChannelBind = {
    load(a) {
      const autos = new Map(a.autos.map((x) => [x.inbox, x]));
      const listed = a.channels === null ? [] : parseChannelsMd(a.channels);
      const rows = listed.map((r) => ({ ...r, ...(autos.get(r.inbox) ? { title: autos.get(r.inbox)!.title, ...(autos.get(r.inbox)!.owner ? { owner: autos.get(r.inbox)!.owner } : {}) } : {}) }));
      for (const r of rows) if (r.channelId) st.last[r.channelId] ??= nowTs();
      st = { ...st, repo: a.repo, commit: a.commit, at: iso(), rows, off: st.off.filter((id) => rows.some((r) => r.id === id)), mentionable: a.people ? mentionableIn(a.people) : [] };
      names.clear();
      save();
      d.onChange?.();
      return { rows: rows.length, channels: [...new Set(rows.map((r) => r.channel))] };
    },
    repo: () => st.repo,
    async incoming(e) {
      const service: BindService = e.service === "feishu" ? "feishu" : "slack";
      const row = await rowFor(e.chat, service);
      if (!row) return false;
      // One key per event, the same whether it came live or was read back: a message by its ts, a
      // reaction by its message, person and name (a reaction read back has no time of its own).
      // D933: a reaction taken back by its event time (only live: a read-back sees
      // standing reactions only); once delivered, the same reaction added again is new.
      const added = `r:${e.chat}:${e.on}:${e.from.id}:${e.reaction}`;
      const key = e.kind === "message" ? `m:${e.chat}:${e.ts}` : e.removed ? `r-:${e.chat}:${e.on}:${e.from.id}:${e.reaction}:${e.ts}` : added;
      if (e.kind === "message") heard(e.chat, e.at ?? e.ts);
      const messageId = `${BOUND_MSG}${hash(key).slice(0, 24)}`;
      if (seen.has(messageId) || working.has(messageId)) return true;
      const skip = (why: string) => {
        seen.add(messageId);
        save();
        note(`ignored: ${why} in ${row.channel}`);
        return true;
      };
      // D930: who a post is said to is structure (the chat app's mention, or the
      // Auto's own name written as @{title}), so code decides it; what it asks is the Auto's to judge.
      const every = everyOf(row);
      const toAuto = e.addressed === "me" || (e.kind === "message" && namedIn(e.text, row));
      const top = e.kind === "message" && (!e.thread || e.thread === e.ts);
      const who = e.from.name || e.from.id;
      // D969 (research/299 case 9): in a channel whose Auto reads every post, an @ of
      // the bot is the partner's only from the person themself (their own linked account). A
      // teammate's @ there is the Auto's, as in any bound channel (D930): it was asked, so it is not
      // read first. Before, it reached the owner's partner, which could only make the owner a card.
      const mine = !!e.from.id && d.self?.(service) === e.from.id;
      const partners = every && e.addressed === "me" && mine;
      const W = wordsOf(d.lang());
      const where = service === "slack" ? fill(W.channel, { name: row.channel.slice(1) }) : fill(W.group, { name: row.channel });

      let c: Conv | undefined;
      let kind: "act" | "follow-up";
      let context = false;
      const open = (thread: string) =>
        (st.convs[`${e.chat}/${thread}`] ??= { inbox: row.inbox, ...(service === "feishu" ? { service } : {}), chat: e.chat, thread, root: messageId, at: iso(), ids: [], ts: thread === e.ts ? [e.ts] : [thread, e.ts] });
      if (top) {
        // An Auto that reads every post keeps D883's door, where the person's own @ of the bot at the top is the partner's.
        if (partners) return false;
        // D914: said to people, not to the bot: theirs, for every Auto.
        if (e.addressed === "others" && !toAuto) return skip("addressed to someone else");
        if (!every && !toAuto) return skip("not addressed to the Auto");
        kind = "act";
        c = open(e.ts);
      } else {
        const on = e.kind === "message" ? e.thread! : e.on!;
        c = st.convs[`${e.chat}/${on}`] ?? Object.values(st.convs).find((x) => x.chat === e.chat && x.ts.includes(on));
        if (!c) {
          // A reply or a reaction under something the binding never delivered (before it, or the channel's
          // own talk). An @ of the Auto there calls it into that thread: the thread becomes its conversation.
          if (e.kind !== "message" || !toAuto) return skip(`a ${e.kind} outside a conversation it carries`);
          if (partners) return false;
          kind = "act";
          c = open(e.thread!);
        } else {
          kind = "follow-up";
          // In a thread it was called into, every reply reaches it; one said only to someone else is context.
          context = e.addressed === "others" && !toAuto;
          if (e.kind === "message") c.ts.push(e.ts), (c.mentioned = undefined);
        }
      }
      working.add(messageId);
      try {
        // D893: a file reaches the Auto's task as something it can open, or is named unread with why.
        // An Auto this home runs gets it from the home's media store, as a person's own picture
        // (image input) or file (the files line, its path where the task runs); Mem's copy is an
        // extra. An Auto on another runtime gets only what Mem kept (its reference travels in the mail).
        const here = !!d.local(row.inbox)?.helper;
        const attachments: { ref?: string; name: string; media?: string; type?: string; unread?: Unread }[] = [];
        const kept: MediaRef[] = [];
        for (const f of e.files ?? []) {
          // A Slack Connect file's name is learnt by reading it (files.info); one it couldn't read may have none.
          const nameOf = () => f.name ?? W.file;
          let ref: string | undefined;
          let m: MediaRef | undefined;
          let unread: Unread | undefined;
          if (f.bytes !== undefined && f.bytes > FILE_MAX) unread = "too_large";
          else if (!(here && d.keep) && !d.saveFile) unread = "not_saved";
          else {
            // A file the chat app won't let it read says why (FileUnread); any other failure is not_saved.
            const bytes = await f.fetch().catch((err): Unread => (err instanceof FileUnread ? err.why : "not_saved"));
            if (typeof bytes === "string") unread = bytes;
            else if (bytes.length > FILE_MAX) unread = "too_large";
            else {
              if (here && d.keep) {
                try {
                  m = d.keep(bytes, nameOf());
                } catch (err) {
                  note(`a file from ${labelOf(row)} wasn't kept: ${(err as Error).message}`);
                }
              }
              if (d.saveFile) ref = await d.saveFile(bytes, nameOf()).catch(() => undefined);
              if (!m && !ref) unread = "not_saved";
            }
          }
          if (m) kept.push(m);
          attachments.push({ ...(ref ? { ref } : {}), name: nameOf(), ...(m ? { media: m.id.slice(0, 12), type: m.type } : {}), ...(unread ? { unread } : {}) });
        }
        // Feishu: the open_id is this app's; the user_id (tenant-wide) when the event carries one.
        const userId = e.from.alt?.find((x) => !/^o[nu]_/.test(x));
        const ids = service === "slack" ? { slack_user_id: e.from.id } : { feishu_open_id: e.from.id, ...(userId ? { feishu_user_id: userId } : {}) };
        const isSelfOf = (id: string | undefined) => !!autoOf(row).owner && !!id && d.self?.(service) === id;
        // A reaction on one of the Auto's own posts here: said as on its words, so its task never
        // has to ask which message it was (hel 2026-12-09: mem-release asked for the plan's link).
        const mineOn = e.kind === "reaction" && e.on ? c.mine?.[e.on] : undefined;
        const env = {
          conversation: `${service}:${e.chat}/${c.thread}`,
          kind,
          to: row.inbox,
          from: { name: who, ...ids, ...(isSelfOf(e.from.id) ? { is_owner: true } : {}) },
          ...(service === "slack"
            ? { slack: { channel: e.chat, ts: e.ts, thread_ts: c.thread, ...(e.kind === "reaction" ? { on: e.on, ...(mineOn ? { on_your_message: mineOn } : {}) } : {}) } }
            : { feishu: { chat_id: e.chat, message_id: e.ts, root_id: c.thread } }),
          // Who it was said to, as the chat app marked it: the Auto, or someone else (context only).
          ...(toAuto ? { addressed: "auto" } : context ? { addressed: "others" } : {}),
          ...(e.text ? { text: e.text } : {}),
          ...(e.reaction ? { reaction: e.reaction } : {}),
          ...(e.removed ? { removed: true } : {}),
          ...(attachments.length ? { attachments } : {}),
        };
        // D939 (G): the person themself, by the account they linked: said as the Auto's owner.
        const ownerHere = autoOf(row).owner;
        const isSelf = !!ownerHere && !!e.from.id && d.self?.(service) === e.from.id;
        const shown = isSelf ? fill(W.selfAs, { who, owner: ownerHere! }) : who;
        const unreadNames = attachments.filter((x) => x.unread && x.name !== W.file).map((x) => fill(W.unreadName, { name: x.name }));
        const anyUnread = attachments.some((x) => x.unread);
        // D893: said plainly, so a model looks at the picture it was given and reads the file.
        const keptWords = kept.map((m) => fill(isImageType(m.type) ? W.picture : W.attached, { name: m.name ?? W.file, id: m.id.slice(0, 12) })).join("");
        const line =
          (e.kind === "reaction" ? fill(e.removed ? W.unreacted : mineOn ? W.reactedMine : W.reacted, { who: shown, where, reaction: e.reaction ?? "", text: mineOn ?? "" }) : fill(W.said, { who: shown, where, text: (e.text ?? "").split("\n")[0]!.slice(0, 200) })) +
          keptWords +
          (anyUnread ? fill(W.unread, { names: unreadNames.join(W.unreadSep) }) : "") +
          (context ? W.context : "");
        await deliver(c, row, { messageId, text: render(env, line), kind, who, whoId: e.from.id, ...(isSelf ? { owner: true as const } : {}), raw: { text: e.text ?? "", files: attachments.map((x) => x.name), ...(e.reaction ? { reaction: e.reaction } : {}), ...(e.removed ? { removed: true as const } : {}) }, ...(toAuto ? { addressed: true as const } : {}), ...(context ? { context: true as const } : {}), ...(kept.length ? { media: kept } : {}) });
        seen.add(messageId);
        if (e.removed) seen.delete(`${BOUND_MSG}${hash(added).slice(0, 24)}`);
        save();
        note(`delivered: a ${kind} from ${labelOf(row)} to ${row.inbox}`);
      } finally {
        working.delete(messageId);
      }
      return true;
    },
    lines: () => live().map((r) => ({ id: r.id, channel: r.channel, auto: autoOf(r).title, ...(everyOf(r) ? { every: true as const } : {}), ...(r.service ? { service: r.service } : {}), from: r.from === "app" ? ("app" as const) : ("file" as const), ...((r.channelId ?? st.chats[r.id]) ? { chat: r.channelId ?? st.chats[r.id] } : {}) })),
    groups: (inbox) => [
      ...fileLive().filter((r) => r.inbox === inbox).map((r) => ({ id: r.id, channel: r.channel, ...((r.channelId ?? st.chats[r.id]) ? { channelId: r.channelId ?? st.chats[r.id] } : {}), ...(r.service ? { service: r.service } : {}), from: "file" as const })),
      ...st.app.filter((r) => r.inbox === inbox).map((r) => ({ id: r.id, channel: r.channel, ...(r.channelId ? { channelId: r.channelId } : {}), ...(r.service ? { service: r.service } : {}), from: "app" as const, ...(fileFor(r) ? { replaced: true as const } : {}) })),
    ],
    connect(a) {
      const service: BindService = a.service ?? "slack";
      const channel = service === "slack" ? `#${a.channel.replace(/^#/, "")}` : a.channel;
      const want = { ...(service === "feishu" ? { service } : {}), channelId: a.chat, channel };
      const file = fileFor(want);
      if (file) return { ok: false, error: "file", auto: autoOf(file).title };
      const had = st.app.find((r) => svcOf(r) === service && r.channelId === a.chat);
      if (had && had.inbox !== a.inbox) return { ok: false, error: "taken", auto: autoOf(had).title };
      if (had) {
        had.channel = channel;
        if (a.owner) had.owner = a.owner;
        save();
        return { ok: true, id: had.id, fresh: false };
      }
      const row: BindRow = { id: hash(`app:${service}:${a.chat}|${a.inbox}`).slice(0, 12), ...(service === "feishu" ? { service } : {}), from: "app", channel, channelId: a.chat, inbox: a.inbox, ...(a.owner ? { owner: a.owner } : {}), at: iso() };
      st.app.push(row);
      // From now on: a catch-up never reads what was said there before it was connected.
      st.last[a.chat] ??= nowTs();
      names.clear();
      save();
      d.onChange?.();
      // One notice in the channel, once per connect, in the home's language.
      const au = autoOf(row);
      const W = wordsOf(d.lang());
      // D930: what reaches it is what is addressed to it, unless its wake reads every post.
      d.notice?.(a.chat, fill(everyOf(row) ? W.noticeEvery : W.notice, { auto: au.title, as: au.owner ? fill(W.as, { auto: au.title, owner: au.owner }) : au.title }), service === "slack" ? undefined : service);
      note(`connected in the app: ${labelOf(row)} to ${row.inbox}`);
      return { ok: true, id: row.id, fresh: true };
    },
    unbind(id) {
      const at = st.app.findIndex((r) => r.id === id);
      if (at >= 0) {
        st.app.splice(at, 1);
        save();
        d.onChange?.();
        return true;
      }
      if (!st.rows.some((r) => r.id === id) || st.off.includes(id)) return false;
      st.off.push(id);
      save();
      d.onChange?.();
      return true;
    },
    owns: (messageId) => messageId.startsWith(BOUND_MSG) && !!convOfMsg(messageId),
    async reply(messageId, text) {
      const c = convOfMsg(messageId);
      return c ? post(c, text) : false;
    },
    status(messageId, run, text) {
      // One at a time per run, so two updates at once never post two status posts.
      const prev = statusLine.get(run) ?? Promise.resolve(false as const);
      const next = prev.catch(() => false as const).then(() => statusOnce(messageId, run, text));
      statusLine.set(run, next);
      return next;
    },
    answers: (inReplyTo) => inReplyTo in st.sent,
    async relay(inReplyTo, text) {
      const k = st.sent[inReplyTo];
      const c = k ? st.convs[k] : undefined;
      return c ? post(c, text) : false;
    },
    setMail(fn) {
      mail = fn;
      if (fn && st.queue.length) void api.flush();
    },
    catchUp(src, kind) {
      const service: BindService = kind === "feishu" ? "feishu" : "slack";
      const tag = (e: BoundEvent): BoundEvent => (service === "slack" ? e : { ...e, service });
      // A conversation's age: Slack's thread ts is its time; Feishu's ids are not times, so when it was carried.
      const born = (c: Conv) => (svcOf(c) === "slack" ? Number(c.thread.split(".")[0]) : Date.parse(c.at) / 1000);
      // One read-back per app at a time; a reconnect during one waits for it.
      const running = catching.get(service);
      if (running) return running;
      const job = (async () => {
        try {
          for (const chat of Object.keys(st.last)) {
            if (!(await rowFor(chat, service))) continue;
            const since = st.last[chat]!;
            for (const e of await src.history(chat, since)) await api.incoming(tag(e));
            const fresh = Object.values(st.convs).filter((c) => c.chat === chat && svcOf(c) === service && d.now() / 1000 - born(c) < OPEN_DAYS * 86400);
            for (const c of fresh) for (const e of await src.replies(chat, c.thread, since)) await api.incoming(tag(e));
            for (const c of fresh) for (const ts of [...c.ts]) for (const e of await src.reactions(chat, ts)) await api.incoming(tag(e));
          }
          save();
        } finally {
          catching.delete(service);
        }
      })();
      catching.set(service, job);
      return job;
    },
    async flush() {
      let dirty = false;
      for (const c of Object.values(st.convs)) {
        if (!c.pending?.length) continue;
        const h = d.handoffs?.byMessage(c.root);
        if (!h?.taskId || HANDOFF_TERMINAL.has(h.state) || !d.atWork(h.taskId)) continue;
        const row = allRows().find((r) => r.inbox === c.inbox && svcOf(r) === svcOf(c)) ?? allRows().find((r) => r.inbox === c.inbox);
        const helper = d.local(c.inbox)?.helper;
        for (const m of c.pending.splice(0)) {
          const label = labelOf({ service: svcOf(c), channel: row?.channel ?? "" });
          logIn({ direction: "in", messageId: m.messageId, from: label, agent: label, ...(helper ? { helper } : {}), text: m.text, sentAt: iso(), taskId: h.taskId, state: "task", binding: { conversation: `${svcOf(c)}:${c.chat}/${c.thread}`, kind: "follow-up", via: { kind: svcOf(c), channel: row?.channel ?? "", thread: c.thread }, who: m.who, whoId: m.whoId, ...(m.member ? { member: m.member } : {}), ...(m.unknown ? { unknown: true as const } : {}), ...(m.owner ? { owner: true as const } : {}) }, ...(m.media?.length ? { media: m.media } : {}) });
          await d.tellTask(h.taskId, m.text, m.media);
        }
        dirty = true;
      }
      // D934: follow-ups held while the Auto wasn't ready (D890) run once it is.
      for (const c of Object.values(st.convs)) {
        if (!c.held?.length) continue;
        const helper = d.local(c.inbox)?.helper;
        if (!helper || (d.ready && !(await d.ready(helper)))) continue;
        for (const x of c.held.splice(0)) await tellReopened(x.taskId, x.body);
        dirty = true;
      }
      // D1017: one queued as mail whose Auto this home runs after all (it was missed by its
      // name) goes into it here, as it would have at once; it was already read as work.
      for (const x of [...st.queue]) {
        const helper = d.local(x.inbox)?.helper;
        const c = st.convs[x.conv];
        const row = c && live().find((r) => r.inbox === x.inbox && (r.channelId === c.chat || st.chats[r.id] === c.chat));
        if (!helper || !c || !row) continue;
        st.queue.splice(st.queue.indexOf(x), 1);
        await deliverLocal(c, row, helper, { messageId: x.messageId, text: x.text, kind: c.root === x.messageId ? "act" : "follow-up", who: "", whoId: "", addressed: true });
        note(`delivered: a queued item to ${x.inbox}, which this home runs`);
        dirty = true;
      }
      if (mail && st.queue.length) {
        const q = st.queue.splice(0);
        for (const x of q) {
          const r = await deliverRemote(x);
          if (r === "later") st.queue.push(x);
        }
        dirty = true;
      }
      if (dirty) save();
    },
  };

  /** D981: a run's status post, one update at a time. */
  const statusLine = new Map<string, Promise<"posted" | "edited" | "cant" | false>>();
  const statusOnce = async (messageId: string, run: string, text: string): Promise<"posted" | "edited" | "cant" | false> => {
    const c = convOfMsg(messageId);
    if (!c) return false;
    const kind: ChannelKind = svcOf(c) === "feishu" ? "feishu" : "slack";
    if (!d.edit || !d.canEdit?.(kind)) return "cant";
    const at = c.status?.[run];
    if (at) return (await d.edit(c.chat, at, text, { name: asName(c) }, c.service ? kind : undefined).catch(() => false)) ? "edited" : false;
    const ts = await postTs(c, text);
    if (!ts) return false;
    c.status = { ...(c.status ?? {}), [run]: ts };
    save();
    return "posted";
  };
  /** The name an Auto's posts go under in a conversation's thread. */
  const asName = (c: Conv) => {
    const row = live().find((r) => r.inbox === c.inbox && (r.channelId === c.chat || st.chats[r.id] === c.chat)) ?? allRows().find((r) => r.inbox === c.inbox) ?? { id: "", channel: "", inbox: c.inbox };
    const a = autoOf(row);
    return a.owner ? fill(wordsOf(d.lang()).as, { auto: a.title, owner: a.owner }) : a.title;
  };
  /** The Auto's words into its thread, under its own name: the post's id. */
  const postTs = async (c: Conv, text: string): Promise<string | undefined> => {
    const name = asName(c);
    // D979: an @ of someone with a role in the people table is a real mention, once per
    // person until a person speaks here again; anyone else's stays written out.
    const said = [...new Set([...text.matchAll(/<@([UW][A-Z0-9]{2,})>/g)].map((m) => m[1]!))];
    const mentions = c.service ? [] : said.filter((id) => (st.mentionable ?? []).includes(id) && !(c.mentioned ?? []).includes(id));
    const ts = c.service ? await d.post(c.chat, text, c.thread, { name }, c.service) : mentions.length ? await d.post(c.chat, text, c.thread, { name }, undefined, mentions) : await d.post(c.chat, text, c.thread, { name });
    if (!ts) return undefined;
    if (mentions.length) c.mentioned = [...(c.mentioned ?? []), ...mentions];
    c.ts.push(ts);
    // Its own words by ts, the newest 20: an :ok: later on one is known as on its own plan.
    const mine = { ...(c.mine ?? {}), [ts]: text.trim().split("\n")[0]!.slice(0, 160) };
    c.mine = Object.fromEntries(Object.entries(mine).slice(-20));
    save();
    return ts;
  };
  const post = async (c: Conv, text: string): Promise<boolean> => !!(await postTs(c, text));

  return api;
}
