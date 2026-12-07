// D856 (design/channels.md §18): 频道绑定 / channel binding. A team's flow repository says,
// in channels.md, which Slack channel feeds which Auto's inbox; `ducter auto apply` reads it, and this
// home's own Slack app (the one the partner talks through) carries the channel to the Auto. Slack
// splits Socket Mode events across every connection on one app token, so a second program on the
// same app would take Ducter's events away: the binding lives here, inside the one reader.
//
//  - A message in a bound channel is not the partner's. A thread's first message is an `act` to the
//    Auto's inbox; a reply or a reaction in that thread is a follow-up on the same conversation (one
//    thread is one conversation). An @-mention of the partner there is still the partner's.
//  - Who said it is found by Slack user id in the repository's auto/tables/people.md (with their Mem member when
//    the table has one); anyone not there is marked unknown, never guessed from names or words.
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
// app in its own column; people by their Feishu ids; the Auto's reply into the message's thread
// (reply_in_thread), its name first (Feishu shows only the app's own name). One binding, two apps:
// nothing here knows more of an app than its ids and the words for where a message was.
//
// Code guards only what it must: which channel is bound (the file and the person's unbind), the
// conversation's identity, and who sent it. What the Auto does with it is its own file's business.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bodies, ChannelKind, LangTag } from "@ducter/protocol";
import type { HandoffBody } from "@ducter/protocol/src/handoff.ts";
import { HANDOFF_TERMINAL } from "@ducter/protocol/src/handoff.ts";
import { BOUND_MSG } from "@ducter/protocol/src/helpers.ts";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import type { ChannelDoor, DoorJudge } from "./channel-door.ts";
import type { BoundEvent, MissedSource } from "./channels/port.ts";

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
  /** The Auto's title and owner, from its file in the same repository (absent: the file wasn't read). */
  title?: string;
  owner?: string;
}

/** One person of auto/tables/people.md, by their Slack id and / or their Feishu ids. */
export interface BindPerson {
  slackId?: string;
  /** Feishu / Lark: their user_id (tenant-wide), open_id (this app's) or union_id, as the table has them. */
  feishu?: string[];
  name?: string;
  member?: string;
}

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
  /** D898 (proposed): the Auto's posts that wait for one reaction (Slack's name, e.g. `ok`), by ts,
   *  with the language they were written in; `hinted`: those that already told someone of another one. */
  awaits?: Record<string, { reaction: string; lang: LangTag }>;
  hinted?: string[];
  /** Follow-ups that came before any task of the Auto took the conversation. */
  pending?: { messageId: string; text: string; who: string; whoId: string; member?: string; unknown?: true }[];
}

interface State {
  repo?: string;
  commit?: string;
  at?: string;
  rows: BindRow[];
  people: BindPerson[];
  /** Rows the person unbound in Settings (by id). */
  off: string[];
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
  /** Feishu: an open_id (what a group's history names) → the person's id in people.md, learnt from a live
   *  message that carried their user_id or union_id too. */
  learnt: Record<string, string>;
}

/** One message on its way to the Auto: the rendered mail, who sent it, and the poster's own words (for the reader). */
type Msg = { messageId: string; text: string; kind: "act" | "follow-up"; who: string; whoId: string; member?: string; unknown?: true; raw?: { text: string; files: string[]; reaction?: string } };

/** D898 (proposed): a reply that waits for one reaction, and the language its words are in. */
export interface ReplyOpts {
  awaits?: string;
  lang?: LangTag;
}

/** A Slack reaction's name as one word: `:ok:` → `ok`, a skin tone dropped (`+1::skin-tone-2` → `+1`). */
export const reactionName = (r: string) => r.trim().replace(/^:+|:+$/g, "").split("::")[0]!.toLowerCase();

export type BindingMail = (inbox: string, text: string, messageId: string) => Promise<{ ok: true; messageId: string } | { ok: false; unknown?: boolean }>;

export interface ChannelBindDeps {
  dataDir: string;
  log: LogStore;
  now: () => number;
  lang: () => LangTag;
  handoffs?: { givenAgent(a: { body: Bodies["bridge_msg"]; at: string; title?: string }): HandoffBody | undefined; byMessage(id: string): HandoffBody | undefined };
  /** The Auto this home runs at that inbox: its helper (its Bridge address here), title and owner. */
  local: (inbox: string) => { helper: string; title: string; owner?: string; /** What it takes (its helper's words), for the reader. */ about?: string } | undefined;
  /** D883: the cheapest model reads a new post: work for the Auto, or not (no item). Absent: every post is work. */
  judge?: DoorJudge;
  /** D883: the home takes an item for an Auto it runs (its task opens now), instead of waking the owner's partner. */
  door?: Pick<ChannelDoor, "canTake" | "take">;
  /** Words into a task at work (the runner's send). */
  tellTask: (taskId: string, text: string) => Promise<boolean>;
  /** Whether a task is still at work (a finished one starts the conversation's next round instead). */
  atWork: (taskId: string) => boolean;
  /** The hub: a post into the thread under the Auto's name; its ts. `kind`: the chat app (absent: Slack). */
  post: (chat: string, text: string, thread: string, as: { name: string; icon?: string }, kind?: ChannelKind) => Promise<string | undefined>;
  /** The hub: a channel's name without the # (for a row that names it). */
  chatName?: (chat: string, kind?: ChannelKind) => Promise<string | undefined>;
  /** A file kept in Nowledge Mem: its reference, or undefined when it wasn't kept. */
  saveFile?: (bytes: Uint8Array, name: string) => Promise<string | undefined>;
  onChange?: () => void;
}

export interface ChannelBind {
  /** `ducter auto apply` read the repository: its channels.md (null: none) and its people file, and the
   *  Autos' titles by inbox; D864: a folder's binding names what feeds its inbox itself (`from`, its `inbox-from`). */
  load(a: { repo: string; commit: string; channels: string | null; people: string | null; autos: { inbox: string; title: string; owner?: string; from?: string[] }[] }): { rows: number; channels: string[] };
  /** The repository the binding came from (the 10-minute look reads it again). */
  repo(): string | undefined;
  /** A bound channel's message or reaction (true: it was the binding's). */
  incoming(e: BoundEvent): Promise<boolean>;
  /** Settings' lines: one per bound channel the person hasn't unbound (`service` absent: Slack). */
  lines(): { id: string; channel: string; auto: string; service?: "feishu" }[];
  unbind(id: string): boolean;
  /** A message id this binding delivered (its reply goes into the thread). */
  owns(messageId: string): boolean;
  /** The Auto's reply on a conversation, posted into its thread; true when it went. D898 (proposed):
   *  `awaits` names the one reaction the post asks for (Slack only): the post says which, and anyone who
   *  reacts to it with another is told once in the thread. */
  reply(messageId: string, text: string, o?: ReplyOpts): Promise<boolean>;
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
  zh: { as: "{auto}（{owner} 的 Auto）", said: "{who} 在{where}：{text}", reacted: "{who} 在{where} 点了 :{reaction}:", awaits: "给这条点 :{reaction}: 就开始。", hint: "{who}，要开始请给上面那条点 :{reaction}:，:{got}: 不算。", unknown: "（auto/tables/people.md 里没有这个人）", file: "附件", group: "「{name}」", channel: " #{name}" },
  en: { as: "{auto} ({owner}'s Auto)", said: "{who} in {where}: {text}", reacted: "{who} reacted :{reaction}: in {where}", awaits: "React :{reaction}: to this to start.", hint: "{who}, to start, react :{reaction}: to the message above; :{got}: doesn't count.", unknown: "(not in auto/tables/people.md)", file: "attachment", group: "{name}", channel: "#{name}" },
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
      out.push({ id: hash(`${service === "feishu" ? "feishu:" : ""}${channel}|${inbox}`).slice(0, 12), ...(service === "feishu" ? { service } : {}), channel, ...(valid.test(cid) ? { channelId: cid } : {}), inbox });
    }
    return out;
  }
  return [];
}

/**
 * D864: one `inbox-from` line of a folder's binding.md, when it is a Slack channel:
 * `slack #claim (C0123ABCD)`, `slack #claim`, or `slack C0123ABCD`. Other feeds (mail, GitHub) are
 * not this binding's and read as nothing.
 */
export function parseInboxFrom(value: string, inbox: string): BindRow | undefined {
  // D884: `feishu 报销群 (oc_…)`, `lark oc_…`, `飞书 报销群`.
  const fs = /^(?:feishu|lark|飞书)\s+(.*?)\s*(?:\(?\s*(oc_[A-Za-z0-9]{6,})\s*\)?)?\s*$/i.exec(value.trim());
  if (fs) {
    const name = (fs[1] ?? "").trim();
    if ((!name && !fs[2]) || !/^[a-z0-9-]{1,48}$/.test(inbox) || name.length > 80) return undefined;
    const channel = name || fs[2]!;
    return { id: hash(`feishu:${channel}|${inbox}`).slice(0, 12), service: "feishu", channel, ...(fs[2] ? { channelId: fs[2] } : {}), inbox };
  }
  const m = /^slack\s+(?:#([A-Za-z0-9._-]{1,80}))?\s*(?:\(?\s*([CG][A-Z0-9]{6,})\s*\)?)?\s*$/i.exec(value.trim());
  if (!m || (!m[1] && !m[2]) || !/^[a-z0-9-]{1,48}$/.test(inbox)) return undefined;
  const channel = `#${m[1] ?? m[2]}`;
  return { id: hash(`${channel}|${inbox}`).slice(0, 12), channel, ...(m[2] ? { channelId: m[2] } : {}), inbox };
}

/**
 * auto/tables/people.md: a CSV block or a Markdown table with a `slack_user_id` column; `name` and a Mem member
 * (`mem_member` or `member`) when it has them.
 */
export function parsePeopleMd(text: string): BindPerson[] {
  const rows: string[][] = [];
  const lines = text.split(/\r?\n/);
  let inCsv = false;
  let csv: string[][] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^```\s*csv\s*$/i.test(l.trim())) {
      inCsv = true;
      csv = [];
      continue;
    }
    if (inCsv && l.trim().startsWith("```")) {
      inCsv = false;
      if (csv[0]?.some((h) => /slack|feishu|lark/i.test(h))) rows.push(...csv);
      continue;
    }
    if (inCsv) {
      if (l.trim()) csv.push(l.split(",").map((c) => c.trim()));
      continue;
    }
    if (l.trim().startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "") && /slack|feishu|lark/i.test(l)) {
      rows.push(cells(l).map(clean));
      for (let j = i + 2; j < lines.length && lines[j]!.trim().startsWith("|"); j++) rows.push(cells(lines[j]!).map(clean));
    }
  }
  const out: BindPerson[] = [];
  let head: string[] = [];
  for (const r of rows) {
    if (r.some((h) => /^slack[_ ]?user[_ ]?id$|^slack$|^(feishu|lark)[_ ]?(user|open|union)?[_ ]?id$/i.test(h))) {
      head = r.map((h) => h.toLowerCase());
      continue;
    }
    const at = (re: RegExp) => head.findIndex((h) => re.test(h));
    const sid = r[at(/slack/)] ?? "";
    const slackId = /^[UW][A-Z0-9]{6,}$/.test(sid) ? sid : undefined;
    // Feishu / Lark: any of user_id (tenant-wide, the admin console's 用户 ID), open_id (ou_, this app's), union_id (on_).
    const feishu = head.map((h, n) => (/^(feishu|lark)/.test(h) ? (r[n] ?? "").trim() : "")).filter((x) => /^[A-Za-z0-9_-]{2,64}$/.test(x));
    if (!slackId && !feishu.length) continue;
    const name = r[at(/^name$|名字/)] || undefined;
    const member = r[at(/member/)] || undefined;
    out.push({ ...(slackId ? { slackId } : {}), ...(feishu.length ? { feishu } : {}), ...(name ? { name } : {}), ...(member ? { member: member.startsWith("mem:") ? member : `mem:member/${member}` } : {}) });
  }
  return out;
}

export function createChannelBind(d: ChannelBindDeps): ChannelBind {
  const path = join(d.dataDir, CHANNEL_BIND_FILE);
  const empty = (): State => ({ rows: [], people: [], off: [], convs: {}, seen: [], sent: {}, queue: [], last: {}, chats: {}, learnt: {} });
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
  const live = () => st.rows.filter((r) => !st.off.includes(r.id));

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
  /** Feishu: the person a message is from, by its open_id, its user_id / union_id, or an open_id learnt before. */
  const feishuPerson = (from: BoundEvent["from"]): BindPerson | undefined => {
    const ids = [from.id, ...(from.alt ?? [])];
    const p = st.people.find((x) => x.feishu?.some((id) => ids.includes(id))) ?? (st.learnt[from.id] ? st.people.find((x) => x.feishu?.includes(st.learnt[from.id]!)) : undefined);
    // A group's history names people by open_id only: remember who this one is.
    if (p?.feishu?.length && !p.feishu.includes(from.id) && st.learnt[from.id] !== p.feishu[0]) st.learnt[from.id] = p.feishu[0]!;
    return p;
  };
  const autoOf = (row: BindRow) => {
    const l = d.local(row.inbox);
    return { title: l?.title ?? row.title ?? row.inbox, owner: l?.owner ?? row.owner, helper: l?.helper };
  };
  const convOfMsg = (messageId: string) => Object.values(st.convs).find((c) => c.ids.includes(messageId));

  /** The words a Bridge message carries for it: one readable line, then the binding's fields (expenses/slack.md's shape). */
  const render = (env: Record<string, unknown>, line: string) => `${line}\n\n\`\`\`json\n${JSON.stringify(env, null, 2)}\n\`\`\``;

  const logIn = (body: Bodies["bridge_msg"]) => d.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body });

  /** D883: a new item is read first; only "not" (thanks, chit-chat) keeps it from the Auto. */
  const isWork = async (row: BindRow, m: Msg): Promise<boolean> => {
    if (!d.judge || !m.raw) return true;
    const a = autoOf(row);
    const l = d.local(row.inbox);
    const v = await d.judge({ auto: a.title, about: l?.about ?? "", channel: row.channel, who: m.who, known: !m.unknown, text: m.raw.text, files: m.raw.files, ...(m.raw.reaction ? { reaction: m.raw.reaction } : {}) }).catch(() => undefined);
    return v !== "not";
  };

  /** Into the Auto this home runs, as Bridge mail to its inbox would come. */
  const deliverLocal = async (c: Conv, row: BindRow, helper: string, m: Msg) => {
    const binding = { conversation: `${svcOf(c)}:${c.chat}/${c.thread}`, kind: m.kind, via: { kind: svcOf(c), channel: row.channel, thread: c.thread }, who: m.who, whoId: m.whoId, ...(m.member ? { member: m.member } : {}), ...(m.unknown ? { unknown: true as const } : {}) };
    const base: Bodies["bridge_msg"] = { direction: "in", messageId: m.messageId, from: labelOf(row), agent: labelOf(row), helper, text: m.text, sentAt: iso(), binding };
    if (m.kind === "follow-up") {
      const h = d.handoffs?.byMessage(c.root);
      if (h && !HANDOFF_TERMINAL.has(h.state)) {
        if (h.taskId && d.atWork(h.taskId)) {
          // One thread is one conversation: its follow-up goes into the task already on it.
          logIn({ ...base, taskId: h.taskId, state: "task" });
          await d.tellTask(h.taskId, m.text);
          return;
        }
        if (!h.taskId) {
          // Nothing took it yet: it waits for the task that takes the conversation.
          (c.pending ??= []).push({ messageId: m.messageId, text: m.text, who: m.who, whoId: m.whoId, ...(m.member ? { member: m.member } : {}), ...(m.unknown ? { unknown: true as const } : {}) });
          return;
        }
      }
      // Its task finished (or nothing in it was work yet): the conversation's next round, as new mail to the inbox.
      c.root = m.messageId;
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
      if (rec && !rec.taskId) await d.door.take({ record: rec, body: base }).catch((err) => note(`the Auto's task didn't open: ${(err as Error).message}`));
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
      const fed = a.autos.flatMap((x) => (x.from ?? []).map((v) => parseInboxFrom(v, x.inbox)).filter((r): r is BindRow => !!r));
      const listed = a.channels === null ? [] : parseChannelsMd(a.channels);
      // A channel said in both places is one binding (the same channel and inbox, the same id).
      const all = [...listed, ...fed.filter((r) => !listed.some((l) => l.id === r.id))];
      const rows = all.map((r) => ({ ...r, ...(autos.get(r.inbox) ? { title: autos.get(r.inbox)!.title, ...(autos.get(r.inbox)!.owner ? { owner: autos.get(r.inbox)!.owner } : {}) } : {}) }));
      for (const r of rows) if (r.channelId) st.last[r.channelId] ??= nowTs();
      st = { ...st, repo: a.repo, commit: a.commit, at: iso(), rows, people: a.people === null ? [] : parsePeopleMd(a.people), off: st.off.filter((id) => rows.some((r) => r.id === id)) };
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
      const key = e.kind === "message" ? `m:${e.chat}:${e.ts}` : `r:${e.chat}:${e.on}:${e.from.id}:${e.reaction}`;
      if (e.kind === "message") heard(e.chat, e.at ?? e.ts);
      const messageId = `${BOUND_MSG}${hash(key).slice(0, 24)}`;
      if (seen.has(messageId) || working.has(messageId)) return true;
      const p = service === "slack" ? st.people.find((x) => x.slackId === e.from.id) : feishuPerson(e.from);
      const who = p?.name ?? e.from.name ?? e.from.id;
      const W = wordsOf(d.lang());
      const where = service === "slack" ? fill(W.channel, { name: row.channel.slice(1) }) : fill(W.group, { name: row.channel });

      let c: Conv | undefined;
      let kind: "act" | "follow-up";
      if (e.kind === "message" && (!e.thread || e.thread === e.ts)) {
        kind = "act";
        c = st.convs[`${e.chat}/${e.ts}`] ??= { inbox: row.inbox, ...(service === "feishu" ? { service } : {}), chat: e.chat, thread: e.ts, root: messageId, at: iso(), ids: [], ts: [e.ts] };
      } else {
        kind = "follow-up";
        const on = e.kind === "message" ? e.thread! : e.on!;
        c = st.convs[`${e.chat}/${on}`] ?? Object.values(st.convs).find((x) => x.chat === e.chat && x.ts.includes(on));
        if (!c) {
          // A reply or a reaction under something the binding never delivered (before it, or the channel's own talk).
          seen.add(messageId);
          save();
          note(`ignored: a ${e.kind} in ${row.channel} outside a conversation it carries`);
          return true;
        }
        if (e.kind === "message") c.ts.push(e.ts);
        // D898 (proposed): another reaction on a post that waits for one is told once, in the thread.
        // The reaction still reaches the Auto: what counts is its own rules' business.
        const want = e.kind === "reaction" && e.on ? c.awaits?.[e.on] : undefined;
        if (want && e.reaction && reactionName(e.reaction) !== want.reaction && !c.hinted?.includes(e.on!)) {
          const HW = wordsOf(want.lang);
          // Slack writes a person it knows as a mention; the people file's name when it has one.
          const hint = fill(HW.hint, { who: p?.name ?? e.from.name ?? `<@${e.from.id}>`, reaction: want.reaction, got: reactionName(e.reaction) });
          if (await post(c, hint)) c.hinted = [...(c.hinted ?? []), e.on!];
        }
      }
      working.add(messageId);
      try {
        const attachments: { ref?: string; name: string }[] = [];
        for (const f of e.files ?? []) {
          const name = f.name ?? W.file;
          let ref: string | undefined;
          if (d.saveFile && (f.bytes === undefined || f.bytes <= FILE_MAX)) ref = await f.fetch().then((b) => d.saveFile!(b, name), () => undefined).catch(() => undefined);
          attachments.push({ ...(ref ? { ref } : {}), name });
        }
        // Feishu: the open_id is this app's; the user_id (tenant-wide) is the table's when it has one.
        const userId = p?.feishu?.find((x) => !/^o[nu]_/.test(x)) ?? e.from.alt?.find((x) => !/^o[nu]_/.test(x));
        const ids = service === "slack" ? { slack_user_id: e.from.id } : { feishu_open_id: e.from.id, ...(userId ? { feishu_user_id: userId } : {}) };
        const env = {
          conversation: `${service}:${e.chat}/${c.thread}`,
          kind,
          to: row.inbox,
          from: p ? { member: p.member ?? null, name: who, ...ids } : { member: null, unknown: true, name: who, ...ids },
          ...(service === "slack"
            ? { slack: { channel: e.chat, ts: e.ts, thread_ts: c.thread, ...(e.kind === "reaction" ? { on: e.on } : {}) } }
            : { feishu: { chat_id: e.chat, message_id: e.ts, root_id: c.thread } }),
          ...(e.text ? { text: e.text } : {}),
          ...(e.reaction ? { reaction: e.reaction } : {}),
          ...(attachments.length ? { attachments } : {}),
        };
        const shown = `${who}${p ? "" : ` ${W.unknown}`}`;
        const line = e.kind === "reaction" ? fill(W.reacted, { who: shown, where, reaction: e.reaction ?? "" }) : fill(W.said, { who: shown, where, text: (e.text ?? "").split("\n")[0]!.slice(0, 200) });
        await deliver(c, row, { messageId, text: render(env, line), kind, who, whoId: e.from.id, ...(p?.member ? { member: p.member } : {}), ...(p ? {} : { unknown: true as const }), raw: { text: e.text ?? "", files: attachments.map((x) => x.name), ...(e.reaction ? { reaction: e.reaction } : {}) } });
        seen.add(messageId);
        save();
        note(`delivered: a ${kind} from ${labelOf(row)} to ${row.inbox}${p ? "" : " (someone unknown)"}`);
      } finally {
        working.delete(messageId);
      }
      return true;
    },
    lines: () => live().map((r) => ({ id: r.id, channel: r.channel, auto: autoOf(r).title, ...(r.service ? { service: r.service } : {}) })),
    unbind(id) {
      if (!st.rows.some((r) => r.id === id) || st.off.includes(id)) return false;
      st.off.push(id);
      save();
      d.onChange?.();
      return true;
    },
    owns: (messageId) => messageId.startsWith(BOUND_MSG) && !!convOfMsg(messageId),
    async reply(messageId, text, o) {
      const c = convOfMsg(messageId);
      return c ? post(c, text, o) : false;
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
        const row = st.rows.find((r) => r.inbox === c.inbox && svcOf(r) === svcOf(c)) ?? st.rows.find((r) => r.inbox === c.inbox);
        const helper = d.local(c.inbox)?.helper;
        for (const m of c.pending.splice(0)) {
          const label = labelOf({ service: svcOf(c), channel: row?.channel ?? "" });
          logIn({ direction: "in", messageId: m.messageId, from: label, agent: label, ...(helper ? { helper } : {}), text: m.text, sentAt: iso(), taskId: h.taskId, state: "task", binding: { conversation: `${svcOf(c)}:${c.chat}/${c.thread}`, kind: "follow-up", via: { kind: svcOf(c), channel: row?.channel ?? "", thread: c.thread }, who: m.who, whoId: m.whoId, ...(m.member ? { member: m.member } : {}), ...(m.unknown ? { unknown: true as const } : {}) } });
          await d.tellTask(h.taskId, m.text);
        }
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

  /** The Auto's words into its thread, under its own name. */
  const post = async (c: Conv, text0: string, o: ReplyOpts = {}): Promise<boolean> => {
    const row = st.rows.find((r) => r.inbox === c.inbox) ?? { id: "", channel: "", inbox: c.inbox };
    const a = autoOf(row);
    const W = wordsOf(d.lang());
    const name = a.owner ? fill(W.as, { auto: a.title, owner: a.owner }) : a.title;
    // D898 (proposed): a post that waits for one reaction says which (Slack only: Feishu's reactions
    // aren't read yet), unless its own words already name it.
    const want = o.awaits && !c.service ? reactionName(o.awaits) : "";
    const lang = o.lang ?? d.lang();
    const text = want && !text0.includes(`:${want}:`) ? `${text0.trimEnd()}\n${fill(wordsOf(lang).awaits, { reaction: want })}` : text0;
    const ts = c.service ? await d.post(c.chat, text, c.thread, { name }, c.service) : await d.post(c.chat, text, c.thread, { name });
    if (!ts) return false;
    c.ts.push(ts);
    if (want) c.awaits = { ...c.awaits, [ts]: { reaction: want, lang } };
    save();
    return true;
  };

  return api;
}
