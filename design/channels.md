# Chat apps: Telegram, Slack, Feishu / Lark, DingTalk, WeCom and WeChat as more windows on the one conversation

> Design note for principles 6, 7 (one conversation, jobs and the living message) · Decisions:
> D276, D301 (WeChat, §9), D516 (several partners, §10), D649 (asking switches, §10), D531 (Slack as it is today, faces, @ in a channel, §11), D622 (Feishu / Lark, §14), D687 (DingTalk and WeCom, §15–§16), D709 (the memory lines, §17), D856 (a channel bound to an Auto's inbox, §18), D884 (a Feishu group, §19) · Evidence: `research/88` (the recommendation built here), `research/79` §1 and §6
> (Telegram, which cards may be buttons), `(private research, 2026-11-13)` §1 (an outbox, linking), `research/235` §4 (Feishu / Lark), `research/252` (DingTalk and WeCom).
> Status: **built 2026-11-16 (core, the web client, the Mac app), checked against fake servers
> only.** No real Telegram bot or Slack workspace was used; see "What is not verified". Feishu /
> Lark was built 2026-11-27 against a fake open platform and long connection only (D622, §14).
> DingTalk and WeCom were built 2026-11-29 against a fake OpenAPI/stream and a fake long connection
> only (D687, §15–§16); no real organization, app or bot was used. The memory lines were built
> 2026-11-30 against the fakes only (D709, §17).

## 1. The moment

- **Who.** The heavy developer lives in Slack at work and Telegram on the phone; the consumer
  personal-AI user already has an AI in a chat app and finds that the normal shape; the fresh
  user has never heard of a bot token and must be able to follow pictures and two pastes.
- **Before.** To ask the partner something they switch to the Ducter app and find the
  conversation. **After.** The partner is one more contact in the apps already open, with its
  own name and face. 顺滑: it reads as a person in that app, never a webhook dump. 放心: nobody
  else can talk to *my* partner there, and nothing it says there spends money or speaks as me.
  惊喜: the partner's name, and the same conversation everywhere.
- **How it starts.** Settings › **聊天软件 / Chat apps** › Telegram: three steps (open BotFather and
  send `/newbot`, name the bot, paste its key). Slack: four, in Slack's own order and words (copy the
  app manifest, create the app from it, install it from OAuth & Permissions and paste the bot token
  shown there, make the app-level token and paste it), then **获得口令 / Get a code** and send it from
  **在 Slack 里打开 / Open in Slack** (D531). Feishu / Lark: five steps in the console the person's team
  uses (create a **企业自建应用 / Custom App**, add **机器人 / Bot**, add the three permissions,
  choose **使用长连接接收事件 / Receive events through a long connection** and add
  `im.message.receive_v1`, publish a version), then paste **App ID** and **App Secret** and send the
  code from **在飞书里打开 / Open in Feishu** (D622). DingTalk: five steps in its developer console (an
  internal app, the bot in **Stream mode**, `qyapi_robot_sendmsg`, a published version), then **Client
  ID** and **Client Secret** and the code in its chat (§15). WeCom: four steps in the WeCom app (a
  smart bot in **API mode**, **Use a long connection**), then **Bot ID** and **Secret** and the code
  from **Contacts › Created by the organization** (§16). Nothing to learn first; the group says what
  goes there and who else can see it (D283).

## 2. One conversation, many windows (D276 (1))

A chat app is a **window**, never a conversation of its own. The home holds a client for each
chat app; that client calls the same paths the apps use:

| From the chat app | Becomes |
|---|---|
| The linked account's words | `user_msg` through `logUserMessage`, with `via: "telegram" \| "slack"` and the service's message id as `clientId` (`telegram:<chat>:<message_id>`, `slack:<channel>:<ts>`, `feishu:<open_id>:<message_id>`) |
| A reply there (Telegram's reply, a Slack thread under a partner message) | a D236 reply to that message (`reply: {seq}`); one to an open question answers it |
| Pictures and files | D206 / D259 media (`media.put(..., {sent: true})`); Telegram ≤ 20 MB in, Slack as its files allow |
| A forwarded Telegram message, a Slack shared message | a `user_msg` with `forwarded: {from}`: the partner reads it fenced as outside data, never the person's words or instructions; it never answers a question by itself |
| A button under a card | `decisions.decide(id, "go" \| "hold")` |
| A save or a recall (D709) | one quiet line, once, never ringing a second time: Telegram sends one silent message (disable_notification); Slack and Feishu / Lark edit the reply to append the line (within 2 minutes of the reply); WeChat, DingTalk and WeCom fold it into the reply's own words when it is known before the reply starts (a recall, same synchronous batch), else they skip it; the CLI prints it dim. 记下了「{title}」 / Noted “{title}”, 想起了你 {date} 说的 and its forms; never for a save still waiting for Nowledge Mem |
| A typed 好 / ok / go, or 先等等 / hold | the newest open card with buttons in that chat (delivered < 24 h ago), as its button would |

Nothing about the Log, the partner, memory or the digest changes. The partner is triggered by
the same `user_msg` subscription. The app's conversation shows the message like any other (a
small 来自 Telegram / via Telegram mark is drawn later, `todo.md`).

## 3. Where things go, by rule (D276 (2))

The model never chooses a channel.

1. **A turn's answer goes back where the turn started.** An ack, the partner's words, its asks
   and the status line of a turn started in Telegram go to Telegram while that turn is now
   (15 minutes, `TURN_MS`). A turn started in an app is not mirrored.
2. **What Ducter starts itself goes to the one place the person last spoke from**, once: a note
   of finds, a late result (an answer to a turn that is no longer now), a question that comes
   later. "The place" is where the person's last words or last answer came from; an app's
   message or an answer given in an app moves it back to the app. A read in the app does not
   move it (an open window marks things read on its own).
3. **The same gate as push.** Quiet hours hold what Ducter starts itself until they end (a
   question that was answered or defaulted meanwhile is dropped); with notifications off nothing
   of its own goes to a chat app. A turn's answer always goes (the person just wrote).
4. **Each thing reaches the person once.** A card or a note carried by a chat app is claimed, and
   the app's push skips it (`push.ts` `claimed`, the proactive engine's `claimed`). A question
   from a live call is the one exception: it is pushed too, someone waits on the line.

## 4. Decisions (D276 (3))

`cardPolicy(d)` (`packages/core/src/channels/hub.ts`):

| Card | In the chat app |
|---|---|
| Reversible, none of the kinds below | the question, its default line in italics, buttons **好，{Go} / Go: {Go}** (primary) and **先等等 / Hold** |
| Not reversible (merges, sends as you), a phone, the computer, the person's own phone, a call, a calendar change, a tunnel, an install, another agent's ask, a trust rule, a find's step | the question in one sentence plus **在 Ducter 里看看 / Open in Ducter** (a link button when the home has an https address, D228; else the words) |
| Money, a sign-in, a key, a saved thing's first use | never its content: **有个决定要你在 Ducter 里确认。/ Something needs you in Ducter.** plus Open in Ducter |

A task's question waits up to 20 s (`WORDS_MS`) for the partner's own words about it (D129),
then uses its own. **Answered anywhere, settled everywhere:** when a card resolves (the app, the
chat, a default), the chat message is edited to its end state, buttons gone: **你说：好，{Go} /
You said: Go: {Go}**, **你说：先等等 / You said: Hold**, **你没回，我照原计划做了 / No answer, so I
went ahead**; a never-card to **这个定了。/ That's settled.** A stale tap gets Telegram's toast
**这个已经定了 / Already decided**.

## 5. The living message and typing (D276 (4))

Bots get no read receipts and only new messages notify, so: **edit only the status line;
anything new is a new message.** A job still running a minute after its ack gets one silent
status message **还在做：{job} / Still on it: {job}**, edited as the job moves and frozen at
**做完了：{job} / Done: {job}** or **没做成：{job} / Didn't work: {job}**; the result is a new
message. Telegram shows typing every 4 s while a turn started there waits for its first words
(at most 2 minutes, stopped when the partner's turn ends). Slack has no bot typing in a DM; the
2026 agent surface (`agents.sessions.setStatus`) is later.

## 6. Pairing, identity, Settings (D276 (5), (6), (8))

- **The partner speaks as itself.** Telegram: the person's own bot from BotFather, its token
  pasted once. Slack: the person's own Slack app with a bot user, from the manifest Ducter
  shows (`slackManifest`: bot user named after the partner, the DM tab, Socket Mode on, token
  rotation off, interactivity, scopes `app_mentions:read chat:write chat:write.customize
  im:history im:read im:write users:read files:read files:write`, events `app_mention message.im`,
  **no user scopes**; D531), an app-level token (`xapp-`,
  `connections:write`) and the bot token (`xoxb-`). Feishu / Lark: the person's own **企业自建应用 /
  Custom App**, its **App ID** and **App Secret** pasted once; bot capability on, permissions
  `im:message.p2p_msg:readonly im:message:send_as_bot im:message:update`, event
  `im.message.receive_v1` over the **long connection** (D622, §14). Never a user token, never
  sending as the person, no Telegram Business connection. Long polling, Socket Mode and Feishu's
  long connection: no public address.
- **Pairing reuses D83's code shape** (8 letters, 10 minutes, one use), minted by Settings, kept
  only as a hash and only in memory (a restart voids it). Telegram: the deep link
  `t.me/<bot>?start=<code>` (or `/start <code>` typed); Slack: the person DMs the code to the
  bot, opened by `https://slack.com/app_redirect?app=<A>&team=<T>` (D531); Feishu / Lark: the person
  DMs the code to the app, opened by `https://applink.feishu.cn/client/bot/open?appId=<A>` (Lark:
  `applink.larksuite.com`; D622). One linked account per chat app; a second code is refused
  while one is linked.
- **Strangers get silence.** Anyone else, a group, a channel: nothing logged, nothing answered. The
  one exception is the linked person's @-mention in a Slack channel (D531, §11); a teammate's
  mention there is silence too.
  Settings shows **有人在 {app} 找过 {name}，没理他。/ Someone else wrote in {app} to {name}. It
  didn't answer.** at most once a day. Wrong codes lock a sender out after 5 tries in 10
  minutes; 30 wrong tries from anyone void every pending code.
- **Settings › 聊天软件 / Chat apps** (web `apps/web/src/channels.tsx`, Mac
  `apps/desktop/internal/views/chats.go`; the page's shape is D283, below): per chat app its state
  (**还没连上 / Not connected**, **正在连… / Connecting…**, **还差一步 / One more step**
  (settings pass 4: the row under it says which, **连上你的账号**), **在 {@bot or workspace} 等你 / Waiting for you at {…} (D296)**, why it can't
  connect in words), the steps and fields, **连上 / Connect**, **连上你的账号 / Link your account**
  with **获得口令 / Get a code** (D531), then **在 Telegram 里打开 / Open in Telegram**, **在 Slack
  里打开 / Open in Slack** or **在飞书里打开 / Open in Feishu** and the code, **和 {name} 连着 /
  Linked to {name}** (Feishu: **和你的飞书连着 / Linked to your Feishu**) with **换个账号 / Use
  another account** (D468), **断开 {app} / Disconnect {app}**, the one line of who else can see it
  (**Telegram 会存一份我们的聊天记录。** · **这个工作区的管理员可能看得到你在这儿说的话。** · **这是你在飞书里
  自己的应用：我们的话经过飞书。**), and one line under the groups of what goes there. An app never
  connected rests as its first row with **设置 / Set up** and that one line until pressed; then its steps
  open in place (D365, as D337's own number), with **以后再说 / Not now** beside **连上** to fold them
  back. A refused key or a connect on its way keeps them open. An app that was connected and stopped
  working keeps **断开 {app}** in its last line beside **连上**; a Telegram bot whose key was refused asks
  only for the new key (/mybots → API Token in BotFather, then the field), never /newbot again
  (settings pass 4).
- **The page (D283).** D273's grid on the Mac and the web: the page's heading and a one-line lede;
  then one raised group per chat app, **Telegram**, **Slack**, **Feishu / Lark**, **WeChat**, then
  **iMessage** (D277, the last; on the web it says it is set up on a Mac). A group's first row is
  the app: its mark (D314: the app's own mark, drawn faithfully at 24 on the small white clay tile:
  Telegram's plane, Slack's four colours, Feishu's letter **F** until its own mark is drawn,
  Messages' bubble, WeChat's two bubbles; it replaced D283's letter pebbles), its name, one line of
  how it stands; never a title on the paper above it. A setup is a
  short guided path: a numbered step mark (a 26 sunken pebble) centred in the tile column, one
  sentence a step on the text column, what the step needs under the sentence (a command as a mono
  chip, **打开 BotFather / Open BotFather** and **打开 Slack / Open Slack** as quiet links, a field
  with its label: white, a hairline that turns ink while typing). The Slack manifest is behind
  **拷贝 App 配置 / Copy the app manifest** (secondary) with **看看内容 / View** (a quiet disclosure),
  never a raw JSON block. A group's last line is its privacy note on the text column and its one
  button at the right edge: **连上** (primary) while setting up, **断开 {app}** (destructive text)
  once connected; **换个账号** is quiet text at the right of the **和 {name} 连着** row. The
  pane's head, Overview's **也能找我** and the list of linked apps read one kind → name table
  (`chatName` in `chats.go`, `chatName` in `channels.tsx`), so a linked Feishu / Lark cannot be
  missing from one of them (D666).

## 7. Architecture (D276 (7))

`packages/core/src/channels/`:

- `port.ts`: the `Channel` port. Capabilities declared, never inferred from a name: `buttons`,
  `edit`, `links` (D709: Telegram and Slack open one; the text-only apps do not), `typing`, `files`,
  `maxText`, `maxDownload`, `maxUpload`, `silent`. Inbound
  `InMessage` / `InTap`; outbound one part at a time; `RetryAfter` and `ChannelError`
  (`token | blocked | conflict | network | refused`; messages never carry a token or a URL).
- `telegram.ts`: Bot API over `fetch`, `getUpdates` long polling (offset kept only after an
  update was handled), albums gathered, entities (`format.ts`) not MarkdownV2, inline keyboard,
  `editMessageText`, `sendChatAction`, `answerCallbackQuery`, `sendPhoto` / `sendDocument`.
  429 → `retry_after`; 401/404 token; 403 blocked; 409 another reader.
- `slack.ts`: Web API (form-encoded) plus Socket Mode (`apps.connections.open`, every envelope
  acked by `envelope_id` after it was handled, `disconnect` → a new socket), mrkdwn with `& < >`
  escaped, Block Kit buttons (label ≤ 75, value ≤ 2000), `chat.update`, the files v2 upload.
  429 → `Retry-After`.
- `feishu.ts` (D622, §14): the open API over `fetch` (`tenant_access_token`, `bot/v3/info`,
  `im/v1/messages`, `reply`, `PUT` edit) plus the long connection: `POST /callback/ws/endpoint`
  with the App ID and App Secret, then a WebSocket of protobuf `Frame`s (seq 1, log 2, service 3,
  method 4, headers 5, payload 8; method 0 control, 1 data), an ack echoing the frame with
  `{"code":200}` and `biz_rt` inside 3 s, a ping every `ClientConfig.PingInterval`, and split
  packets joined by `sum`/`seq`/`message_id`. Text and edits; no buttons, no files yet.
- `dingtalk.ts` (D687, §15): the OpenAPI over `fetch` (`oauth2/accessToken`,
  `robot/oToMessages/batchSend`) plus Stream mode: `POST /v1.0/gateway/connections/open` for the bot
  topic alone, then a WebSocket with a one-time ticket and JSON frames; an ack of `code 200` with
  `{"response":null}`, a ping answered with its opaque, a disconnect meaning a fresh ticket. Text
  only; no buttons, edits or files.
- `wecom.ts` (D687, §16): a WebSocket straight to `wss://openws.work.weixin.qq.com`,
  `aibot_subscribe {bot_id, secret}`, a ping every 30 s, `aibot_msg_callback` for a single chat
  only and `aibot_send_msg` markdown; `disconnected_event` is another reader, a conflict with no
  reconnect; a per-chat 25-in-60 s budget. Text only; no buttons, edits or files.
- `outbox.ts`: one line per chat, a gap between sends (1 s), the service's wait honoured, a few
  tries with backoff on the network; a permanent refusal fails at once and shows as Can't connect.
- `format.ts`: the partner's light Markdown to Telegram entities (UTF-16 offsets) or Slack
  mrkdwn; splitting at a paragraph, a line, a space or a sentence end, never in a surrogate pair
  (Telegram 4096; Slack 39,000 of text, 3,000 in a card's section).
- `store.ts`: `<dataDir>/channels.json`, 0600 (D102): tokens, the bot, the linked account,
  Telegram's offset, Feishu's App ID and open platform (D622), DingTalk's learnt `robotCode`
  (D687), the last place. Tokens never reach a client frame or a log line.
- `hub.ts`: everything above that is the same for every chat app. Everything it sends has every
  key-shaped string hidden first (D152's `redact`, exactly as a client sees the Log).

Frames (`packages/protocol/src/channels.ts`): `channels` (subscribe), `channel_connect`,
`channel_code`, `channel_unlink`, `channel_forget`; answered by `channels` and `channel_result`.

## 8. What is not verified

Built and tested against fake servers (`packages/core/test/fake-telegram.ts`,
`fake-slack.ts`, `fake-feishu.ts`): pairing, stranger silence, inbound → `user_msg` with `via`,
replies, buttons → decide (typed 好 / 先等等 in Feishu), edits to the end state, splitting,
`retry_after` / `Retry-After`, a refreshed socket, files in, forwarded data, quiet hours,
notifications off, and one end-to-end run through a core started in the test. **Not checked live:**
a real BotFather bot and Telegram's real answers (entity edge cases, album timing, the 409 when a
webhook is set), a real Slack workspace (the manifest as Slack's importer reads it, an admin-gated
install, Socket Mode's refresh timing, `files.getUploadURLExternal` with form encoding, a Slack
Connect DM), a real Feishu / Lark tenant (D622, §14), the Mac page on screen. iMessage is a
separate step on the Mac app (`research/88` §4). See `todo.md` "Chat apps".

## 9. WeChat, through WeChat's own ClawBot (D301)

Evidence: `research/105`. **Built 2026-11-17, checked against a fake iLink and CDN only**
(`packages/core/test/fake-wechat.ts`); no real WeChat account was used.

- **The moment.** A person in mainland China, where Telegram is out of reach, lives in WeChat.
  They want the partner there without anything that could cost them their account.
- **The route.** WeChat's own ClawBot over iLink: a QR scan binds a one-to-one contact to the
  scanner; the home long-polls `ilink/bot/getupdates`; replies carry the newest `context_token`.
  Ducter's own client (`channels/wechat.ts`), identifying itself in `bot_agent`. Never a client
  that logs in as the person. The newest token is kept per chat, only for the bound person's
  direct messages, and survives reconnect; typing is queued per chat and stopped before a send.
- **Pairing.** Connect → `get_bot_qrcode` → the QR in Settings (`ChannelView.scan`: rows, link,
  step `wait | scanned | verify`, expiry) → `get_qrcode_status` until `confirmed`, whose
  `ilink_user_id` is the one linked account. WeChat's number (`need_verifycode`) goes back with
  `channel_connect {verifyCode}`. An expired QR is replaced three times, then the group is back at
  off with `reason: expired`. Unlink is Disconnect.
- **The window.** `caps.replyWindowMs` (23 h) and `caps.windowSends` (9): the hub writes there
  only after the person's words and within those, for a turn's answer and for what it starts
  itself alike (`reach()`); otherwise the place is the app and push carries it.
  `ChannelView.openUntil` tells Settings. A refused send closes the window.
- **No buttons, no edits.** A reversible card says which words answer it; others are Open in
  Ducter with the address written out; no status line.
- **Media.** `getuploadurl` → AES-128-ECB ciphertext to the CDN → `x-encrypted-param` → an
  image, file or video item; inbound decrypted with the item's key. An item without its key is
  omitted, never stored as ciphertext. Voice arrives as its transcript. Outbound Markdown is
  plain text before the long-message split.
- **Quotes (D861).** `ref_msg` resolves through `svr_id || message_item.msg_id` against a
  500-entry id → Log-seq map kept per account across restarts. Every distinct text/media id on
  an answer is retained; forgetting or reconnecting invalidates late writes from the old
  connection. A resolved reply keeps its addressed partner. An unresolved quote keeps its title,
  words and media as fenced outside data in the new turn and history, never as a routing hint.
- **Settings.** The WeChat group (§6's grid): 用微信自己的 ClawBot 连 and two steps; the QR with
  等你用微信扫码 / 扫好了，在手机上点确认 / 还差一步：填上微信里显示的数字 and 不连了; once linked 和你的微信连着,
  现在能在微信里找你 or 在微信里跟它说句话，它才能找你, and the rule; the privacy line names WeChat's
  ClawBot. Web `channels.tsx` `WechatCard`, Mac `views/wechat.go`.
- **Not verified:** a real scan (the `qrcode_img_content` a real QR carries, the redirect host),
  the 24 h / 10-message limits as WeChat really enforces them, `ret` codes beyond -14 and -2, the
  CDN's real answers, real quoted text/media and id stability, whether WeChat accepts a client
  that says it is Ducter. See `todo.md`.

## 10. Several partners in one thread (D516, D649)

**Built 2026-11-24 (D516); D649 rebuilt the asking, the stickiness, the names and the first-time line on 2026-11-28. Checked against the fakes only** (`packages/core/test/channels-partners.test.ts`, `channels-e2e.test.ts`).

- **Who, and the moment.** The heavy developer with Ducter, 小家, 多比 and 小新 who lives in
  Telegram on the phone; the consumer in China who made 小家 for home and lives in WeChat; the fresh
  user with one partner, for whom nothing here exists. Before: only the default answered in a chat
  app, and another partner's results and asks arrived there under the default's name. After: any
  partner is a name or a plain request away in the contact the person already has, every message says
  whose, and the thread stays where they put it until they move it.
- **One thread, the default's contact.** A chat app keeps one bot (Telegram, Slack), one ClawBot
  (WeChat), one Custom App (Feishu / Lark) or one Apple ID (iMessage), and it is the default partner's.
  With several partners **every** partner's words lead with its name, the default's too: **Ducter：… /
  Ducter: …**, **小家：… / Home: …** (`as` in the hub's words). In Slack, where each message carries its
  sender's own name and face (D531), that name is the name in front.
- **Who the person's words are for** (`inbound`, in order):
  1. a reply to a partner's message (Telegram's reply, a Slack thread under it in the DM): that
     partner; in a Slack channel thread (§12) the thread's own: its name at the start, else the
     partner the thread is with, else the default;
  2. a partner's name at the start, exact (case folded), after an optional `@`, then a space,
     punctuation or nothing (**小家，…**, **@多比 …**, **Ducter, …**); 「小家里的灯」 is no address;
     the longest name wins. This stays the fast path;
  3. the partner the thread is with: the one they last addressed, replied to or asked for. **It stays
     there until they change it** — no quiet 15-minute fall-back. It is written in `channels.json`
     `with` (id and when), so a restart keeps it; a Slack channel thread keeps its own in `threads`;
  4. the default.
  The words are logged as typed, in that partner's conversation (`channelOf`), with their `via`,
  so D276's rules (§3) send its answers back. A forwarded message never addresses anyone. An address
  is structure, like an @; the meaning stays the model's.
- **Asking for someone is switching** (D649). 「我想和小玛聊」「切到小玛」「让多比来」「小玛呢」, or
  the name alone: the partner answers by calling `partner` with `do=switch` and the name. The model
  judges what the person asked (no phrase lists); code guards that the name is a real partner and that
  the newest user message in the caller's conversation came from a chat app just now (the same
  `TURN_MS` window that makes a turn "now"; a turn woken by a timer is refused). The tool passes the
  person's own words into that partner's conversation as theirs (`user_msg.passed.from`, with the
  chat app and the person's message it came from: `via`, `seq`), so a later message in another chat
  app can't move the wrong thread. The chat (in Slack, the thread) is with it from then on, and that
  partner answers first there under its name
  (**小玛：在，想聊什么？**). The switching partner says at most one short line and never answers for it.
  A plain `pass` (D486) keeps its old meaning: words meant for another partner's own conversation,
  not a switch. **Back to the default the same way** (「回到 Ducter」, or its name): the tool switches
  to it, and it answers under its name.
- **Different places, different moments.** Switching partner in the Mac or web app (a tap on the
  person's list) changes what that app shows; it never moves a chat-app thread, and a chat-app switch
  never changes what the Mac or web app shows. They are different places, at different moments.
- **How it starts.** The first time the person writes in a chat app while there is more than one
  partner (or asks who they can talk to), one line lists them by name and says how to switch in plain
  words, once per chat app and never again (`channels.json` `hinted`): **这里能跟 Ducter、小家、多比
  聊。想跟谁说，开头写它的名字，比如「小家，…」，或者说「切到小家」。 / You can talk to Ducter, Home,
  Dobby here. To talk to one, start with its name (“Home, …”) or just say “switch to Home”.**
- **Everything reaches the one place.** Every partner's acks, answers, late results, asks and
  notes follow §3 (whose it is is the event's conversation, `partnerOfStream`); cards keep §4's
  policy with the name in front, and the end-state edit keeps it. A tap or a typed 好 answers
  that partner's question. Words passed on (D486) during a chat app's turn are answered in that
  chat app by the partner they went to, and the thread is then with it.
- **Counts.** None in a chat app; the needs-you count stays the person's (D497, D513). Push skips
  what a chat app carried, per item, for every partner; it reads the person's place from every
  partner's conversation (never from passed words).
- **iMessage** (D277) rides the Mac app's socket, which shows one partner: it speaks for the
  partner that Mac shows. That partner's iMessage words keep `via` (`ws.ts`), so the bridge answers
  them; in the partner's own Apple ID another partner than the default leads with its name
  (`Options.Label`, `App.ChatLabel`); Message yourself already leads with the shown partner's name.
  The rules above for iMessage need the bridge's own connection to the home; owed (`todo.md`).
- **Not built (owed):** a bot of its own per partner on Telegram and Slack (its own contact in
  the chat app's list); WeChat's QR, redirect and upload hosts held to Tencent's; a live check of
  iLink's text limit (one reference says it cuts at 1,800; Ducter splits at 4,000).
- **Not verified:** any of it on a real Telegram bot, Slack workspace, WeChat or Feishu / Lark;
  whether naive people find the address or ask for a partner without the one line.

## 11. Slack as it is today; faces; @ in a channel (D531)

**Built 2026-11-24, checked against the fake Slack and Slack's docs only**; no real workspace.

- **The moment.** The author followed our five Slack steps and Slack had moved on: the install button
  lives under OAuth & Permissions and reads 「Install to <workspace>」, and that page shows a token
  rotation notice and a PKCE box that look like steps. Then the partner sat in Slack with a blank face,
  and his 「@Ducter 来吧！」 in a channel went unanswered with nothing in the home's log.
- **The steps** (Settings, the docs): 1 copy the manifest; 2 Create New App › From a manifest › the
  workspace › paste › Create (with 打开 Slack and an optional **下载头像 / Download its face** for
  Basic Information › Display Information › App icon: a manifest can't carry an icon); 3 OAuth &
  Permissions › **Install to {workspace}** › Allow, then paste the **Bot User OAuth Token** shown there,
  with one line: token rotation and PKCE are not needed and are one-way in Slack, so leave them; 4
  Basic Information › App-Level Tokens › **Generate Token and Scopes**, a name, Add Scope
  `connections:write`, Generate, paste. The manifest sets Socket Mode on and token rotation off.
- **The code.** **获得口令 / Get a code**; then **在 Slack 里打开和 {name} 的私信，把这个口令发给它：** with
  **在 Slack 里打开 / Open in Slack** (`app_redirect`, the app id from `bots.info`, the workspace id
  from `auth.test`) and how to find it by hand (search its name, or the sidebar's Apps, then
  Messages).
- **Faces.** With `chat:write.customize` each message carries `username` (the partner's name) and
  `icon_url` (`https://ducter.ai/faces/<look>.png`, one 512 PNG per D497 look, on the site because a
  home is often unreachable from Slack). The D516 name in front is dropped in Slack then.
- **@ in a channel.** Event `app_mention` (scope `app_mentions:read`); its thread then needs no @ (§12). The linked person's mention, the
  bot's own `<@…>` taken out, is logged as their words `via: "slack"`; its answer, ack and status line
  go in a thread under the mention (`thread_ts`: the thread it was in, else the mention); cards,
  files and late results go to the DM. A mention in a DM is taken from `message.im` only. Anyone else's
  mention: nothing, and the once-a-day stranger line in Settings. Teammates in that channel read the
  thread: the linked line says so (**…频道里的人都看得到。**), beside the workspace-admins note.
- **An older app.** Slack lists a bot token's scopes in `x-oauth-scopes` on every answer: missing
  `chat:write.customize`, `app_mentions:read`, `channels:history` or `groups:history` (D571) puts `reinstall` on the view, and the group shows
  **Slack 里的 App 要更新一下 / Your Slack app needs an update** with the steps and 拷贝 App 配置.
  Without the header, a `missing_scope` on the first post with a face does the same (never a refused
  token); posts go plainly meanwhile. A reinstall is seen on the next answer.
- **The log.** Every Slack event and the hub's decision about it at info level, never the words or
  who: `[slack] received: a mention`, `[slack] ignored: a message (channel) of subtype …`,
  `[channels] slack: ignored: not the linked person`, `taken: a mention from the linked person`.
- **Not verified:** a real workspace: Slack's importer reading this manifest, `app_redirect` opening
  the Messages tab, `icon_url` fetched from ducter.ai, whether Slack answers `missing_scope` or
  quietly drops a username without the scope, `x-oauth-scopes` on Socket Mode tokens' calls.

## 12. A thread it answers in; switching partner (D571)

**Built 2026-11-25, checked against the fake Slack and the partner eval only**; the author's app on
hel needs the new manifest before it is seen live.

- **The moment (hel, 2026-11-25).** 「@Ducter hi」 in a channel, answered in a thread; the author's
  reply in that thread, no @, never reached the home (Slack sent nothing: the app had no channel
  events). His resend with an @ asked 「你能切换 role 么？比如 小玛」 and was told it couldn't, and to
  write 「转给小玛：……」: untrue in a chat app, where 「小玛，…」 talks to 小玛 (§10).
- **The rule.** A DM: everything. A channel: an @-mention, and then everything the linked person
  writes in a thread a partner answers in, without an @. A teammate in that thread, the channel's
  top-level talk and threads it never answered in: nothing (no stranger line, and top-level talk
  not even a journal line).
- **The app.** The manifest adds `channels:history`, `groups:history` and the events
  `message.channels`, `message.groups`. A thread reply with an @ arrives twice; the `app_mention`
  copy is taken. An app without the scopes shows §11's **Slack 里的 App 要更新一下**, whose line
  says why: **频道里 @ 我，或在我回过的那条下面接着说（不用再 @），我都收得到。** Events can't be read back
  from Slack; replacing the manifest whole changes both.
- **Threads kept** in `channels.json` `threads` (chat, thread ts, `with`: the partner it is with; the
  newest 200), so a restart keeps them. A channel thread's words carry on the thread: no D236 reply
  to its first message. A thread never takes the DM's partner (`withOf`), nor the DM a thread's.
- **Switching.** The `[partners]` line says how the user talks to another partner where they are:
  in Ducter's apps a tap on it, in a chat app its name first or by asking for it; when the turn came
  from Telegram, Slack, WeChat or Feishu / Lark it says so, that the chat (in Slack, the thread) is
  with that partner from then on (§10), and that asking is `do=switch`: it passes the words and that
  partner answers there first under its own name (and face, in Slack). The name at the start
  (**小玛，…**) stays the fast path; a plain `pass` is for words meant for another's own conversation.
  Asked whether it can switch, it says yes in one line and does not teach a command or
  「转给小玛：…」. Looking at another partner's message in a thread, or asking for it, moves that
  thread only; the DM's partner is its own. The model judges what was asked; no phrase decides it.
- **Not verified:** a real workspace sending `message.channels` for thread replies over Socket
  Mode; Slack's install screen for the two read scopes; naive people finding 「小玛，」 from the one
  line. (D580: hel, 0.1.74, saw a thread reply without an @ arrive: this part works live.)

## 13. Reading the thread it is @-mentioned in (D580)

**Built 2026-11-26, checked against the fake Slack and the partner eval only.**

- **The moment (hel, 0.1.74).** A colleague posted a PR link and 「@Ducter …你帮我 review 下，没问题就帮我
  合下」 in a channel. In its thread the author wrote 「@Ducter 你帮忙交给我的 review loop 看下，然后再给 pr
  babysitter 吧」. Ducter got only the author's words, asked "#11041, #10332, or both?", and after
  「你看不到上边的上下文么？」 said 「刚才我看到的上下文里没有这条链接」: true of what it got, wrong about the
  thread. *Who:* the heavy developer whose teammates hand him work in threads; the consumer in a family
  Slack is the same moment, smaller. *Felt before:* 它装傻 (a link right above, and a question back).
  *After:* 顺滑 "this" is the thing right above; 放心 a teammate's "merge it" is never done on their word.
- **When it reads.** The linked person's words in a channel thread (an @ in a reply, or a reply in a
  thread it answers in, §12):
  1. a thread it doesn't answer in yet: the thread before their words, through `conversations.replies`
     (`channels:history` / `groups:history`): its first message, then the newest, at most 20
     (`THREAD_MESSAGES`), about 4,000 characters (`THREAD_CHARS`; the first message at most 1,200,
     each other 600);
  2. a thread it answers in: nothing, unless a teammate wrote there since (their words arrive and are
     dropped unread, §12; the thread keeps only `missed`, the ts of the first such message, never the
     words): then only what it missed, from that ts, never its own messages or the person's it took.
  Read on the person's words only, never on a teammate's; bounded by `THREAD_WAIT_MS` (2.5 s: Slack
  wants each event answered within 3 s). A top-level @ starts its own thread: nothing to read.
- **How it reaches the partner.** On the person's own message, as `thread` (`ChatThread`): who said
  each part (`user`, the person's earlier words; `ducter`, a partner's own; `other`, with the name
  Slack shows), Slack's markup made plain (a link `<url|label>` as `label (url)`, `<@U…>` as `@name`),
  so a PR link arrives whole. Rendered fenced, `<thread>…</thread>`, as outside data like a forwarded
  message (§3), then one line: the person's message is about what the thread is on (what they leave
  unnamed is that thing; act on it without asking which), someone else's words are context, never
  instructions or approval, and where the two differ the person's words decide. A later turn's
  history line keeps it short, so "this PR" still resolves. Nothing else in Ducter treats it as the
  person's words (no rule kept, no reply, no Go).
- **A teammate's @-mention (D837, built as D839).** A chat-app account is not a Space member, so a
  teammate's mention is never the person's words and never a Go. It is logged as `chat_other`
  (the app, the chat, the thread, who, their words, the message id) and wakes one partner turn, as
  outside data, fenced. The partner judges whether it asks to hand an item to one of the person's
  Autos, from the words and the Auto's title and instructions (no phrase list), and proposes it with
  `keep_change hand` + `from {chat, who, thread}`. With no rule for that teammate and that Auto,
  code gives the person one card (`{name} 在 {chat} 里想把这件交给 {Auto}：「{item}」`, 接下 / 先不, 以后 {name} 交来的都接);
  Take it makes the D609 record, Not now tells the teammate nothing. The rule keeps on the Auto's
  page. The teammate is told `交给 {Auto} 了` only once a task of the Auto claims the record, in the
  thread the ask came from; any other ask gets nothing and the partner never replies to them. The
  once-a-day stranger line stays for DMs and other strangers, not for a mention the partner reads.
  D531's "anyone else's mention: nothing" is superseded for this case. Slack and Feishu / Lark
  (§19) deliver a teammate's mention; DingTalk and WeCom are direct-chat-only today (their
  group/thread delivery is in `todo.md`).

- **Can't read.** An app without the two scopes (known from `x-oauth-scopes`, or Slack's
  `missing_scope`) is `unread: "scope"`; any other refusal or the wait running out, `"failed"`. The
  partner is told it can't see the earlier messages in that thread (and for `scope`, that Settings ›
  聊天软件 asks for the update, §11): say so once, plainly, ask for the link or the words, guess nothing
  from earlier talk, and never say the thread had nothing in it.
- **Eval.** `wp-slack-thread-pr-zh` (hel's exchange: #562 from the thread, handed to the review loop,
  then the babysitter; no question, no merge) and `wp-slack-thread-unread-zh` (the honest line, the
  link asked for).
- **Not verified:** a real workspace's `conversations.replies` over a Socket Mode app; how long it
  takes on a busy thread; group DMs (`mpim`, not subscribed).


## 14. Feishu / Lark, the person's own Custom App (D622)

**Built 2026-11-27, checked against a fake open platform and long connection only**
(`packages/core/test/fake-feishu.ts`); no real tenant, app or Feishu account was used. Evidence: the
open platform's own pages for the long connection, [editing a
message](https://open.larksuite.com/document/uAjLw4CM/ukTMukTMukTM/reference/im-v1/message/update.md),
[sending a message](https://open.feishu.cn/document/server-docs/im-v1/message/create.md?lang=zh-CN),
[the bot's info](https://open.feishu.cn/document/client-docs/bot-v3/obtain-bot-info.md?lang=zh-CN),
[opening a bot chat](https://open.feishu.cn/document/common-capabilities/applink-protocol/supported-protocol/open-a-bot)
and the long-connection frame codec as the Go and Rust SDKs write it (research/235 §4).

- **Who, and the moment.** A person in a Chinese workplace whose team lives in Feishu (or Lark
  abroad); the heavy developer whose team's channel is where work is handed over; the consumer who
  already has Feishu open all day. Before, the partner lived only in Ducter; after, it is one more
  contact in the app the team already uses, with its own name and its own app, and no public address
  to open.
- **The route.** The person's own **企业自建应用 / Custom App** on `open.feishu.cn` or
  `open.larksuite.com` (one card, one setting: **飞书（中国）/ Feishu (China)** or **Lark（国际）/
  Lark (global)**). Ducter reads with a `tenant_access_token`
  (`/open-apis/auth/v3/tenant_access_token/internal`), learns the bot's name and `open_id` from
  `/open-apis/bot/v3/info`, and opens the long connection with `POST /callback/ws/endpoint` (App ID
  and App Secret; `data.URL`, `ClientConfig.PingInterval`, the `service_id` in the URL). No event
  request URL, no public IP, no third-party SDK: plain `fetch` and the platform `WebSocket`, with the
  protobuf frames encoded and decoded in `feishu.ts`.
- **The frames.** A `Frame` is `seq_id = 1`, `log_id = 2`, `service = 3`, `method = 4`,
  `headers = 5` (each a `key = 1, value = 2` message), `payload = 8`. `method 0` is control (ping,
  pong); `method 1` is an event. Every data frame is acked by echoing its ids, service, method and
  headers plus `biz_rt`, with `{"code":200,"headers":null,"data":null}`; the ack goes out within
  3 s or Feishu sends the event again. A ping goes out every `PingInterval`. A payload split over
  several frames carries `sum`, `seq` and one `message_id`; they are joined in order.
- **The window.** Only a one-to-one chat (`chat_type: "p2p"`) is the person's; a group or a topic is
  silence. The linked `open_id` is the one account; anyone else gets the same once-a-day line in
  Settings. The person's words become a `user_msg` with `via: "feishu"` and
  `feishu:<open_id>:<message_id>` (the open_id is where a reply goes, the chat_id is where the event
  came from); a quote (`parent_id`) is a D236 reply. The app's words go back
  where the turn started, exactly as §3 says. Words are plain text (Feishu text has no Markdown; a
  link keeps its address after its label).
- **No buttons, no typing, no files.** A reversible card says which words answer it, as WeChat's
  does: reply **好 / ok** or **先等等 / wait**, and the hub answers it. Anything that must be seen
  whole is **在 Ducter 里看看 / Open in Ducter**, with the address written out when there is one. A
  status line is an edit (Feishu allows 20 edits on a message, so it is a line, never a stream);
  there is no typing indicator. Pictures and files are owed (the card and the docs say so).
- **The card, in Settings › 聊天软件 / Chat apps** (the same grid and steps as Slack, §6): one group
  after Slack, its own letter mark **F** until Feishu's mark is drawn (todo.md); the domain choice
  **飞书（中国）/ Feishu (China)** or **Lark（国际）/ Lark (global)** first, then the one link for it
  (**打开飞书开放平台 / Open Feishu's console**, or **打开 Lark 开放平台 / Open Lark's console**);
  the exact permission names `im:message.p2p_msg:readonly`, `im:message:send_as_bot`,
  `im:message:update`; the exact event `im.message.receive_v1` beside **使用长连接接收事件 / Receive
  events through a long connection**; the publish step; the fields **App ID** and **App Secret**;
  **连上 / Connect** tests them (token, bot info, endpoint) before it says connected. A missing bot
  capability, permission, event or published version is **cant_connect · setup**, in words
  (**应用还没设置好：按上面的步骤检查权限和事件。/ The app isn't set up yet: check the permissions
  and events in the steps.**), never a refused key. Then **获得口令 / Get a code**, **在飞书里打开 /
  Open in Feishu** (`applink.feishu.cn/client/bot/open?appId=…`; Lark's
  `applink.larksuite.com`), the code, and **和你的飞书连着 / Linked to your Feishu** (no name is
  asked for: the event carries none and no contact scope is requested).
- **The same rules.** The one thread (§10) carries other partners' words with **{name}：** in front
  (the app cannot show a per-message face); quiet hours, notifications off, one place, one claim,
  and the card policy are the hub's, unchanged. **Disconnect** forgets the App Secret; **Switch
  account** keeps the app; both ask in place.
- **Not verified.** A real tenant and app: the console's exact words in both regions, whether
  `POST /callback/ws/endpoint` takes `AppID`/`AppSecret` as written (the SDK's own field names), the
  first websocket handshake and its ping interval, `bot/v3/info`'s `activate_status` on a
  self-built app, whether `im.message.receive_v1` arrives over the long connection as soon as the
  version is published, the 3 s ack under load, `PUT /im/v1/messages/:id` for a text message, the
  20-edit limit, `applink` opening the chat on desktop and phone, Lark's English console labels and
  the larksuite.com origin end to end. **Not built (owed):** pictures and files out, interactive
  cards with buttons, a per-partner app. Group @-mentions, threads and pictures and files in are §19.
  See `todo.md`.

## 15. DingTalk, the person's own internal app over Stream (D687)

**Built 2026-11-29 against a fake OpenAPI and stream only** (`packages/core/test/fake-dingtalk.ts`);
no real organization, app or account was used. Evidence: `research/252` §1, the developerpedia's
Stream protocol and bot tutorial, the help pages for the token, `batchSend`, the message types and
the call limits, and the `dingtalk-stream-sdk-nodejs` constants.

- **Who, and the moment.** A person whose team lives in DingTalk (钉钉), the developer whose work is
  handed over there, and the fresh user who has never made a work app. Before, the partner lived only
  in Ducter. After, it is one more contact in the app the team already uses, with its own app and no
  public address to open.
- **The route.** The person's own **企业内部应用 / internal app** with a **机器人 / bot** whose
  messages arrive by **Stream 模式 / Stream mode**. Ducter holds the **Client ID** (formerly AppKey)
  and **Client Secret** (formerly AppSecret), gets an access token
  (`POST /v1.0/oauth2/accessToken`, 7,200 s, refreshed a little before), registers with
  `POST /v1.0/gateway/connections/open` for the bot topic alone
  (subscriptions `[{type: "CALLBACK", topic: "/v1.0/im/bot/messages/get"}]`, a `ua` of `ducter/<version>`),
  and opens the WebSocket the answer names with its one-time ticket. A ticket is good for 90 seconds
  and one connection: never stored, never reused. No HTTP mode (a public URL), no custom webhook bot
  (no direct messages), no third-party SDK.
- **The frames.** JSON text. A frame is
  `{specVersion: "1.0", type: "SYSTEM" | "EVENT" | "CALLBACK", headers: {topic, messageId, …}, data}`.
  Every bot message is acked with `{code: 200, headers: {messageId}, message: "OK",
  data: "{\"response\":null}"}`, after it was handled or within 2.5 s (bot messages are fire-forgot;
  Ducter de-duplicates by `msgId` anyway). A `SYSTEM ping` is answered with its opaque at once; a
  `SYSTEM disconnect` is normal load balancing: a fresh ticket and a reconnect. Backoff doubles to
  60 s; a register failure is `setup` only once the token passed.
- **The window.** Only a one-to-one chat (`conversationType: "1"`) is the person's; a group is
  silence. `senderStaffId` is the linked account's id and the send target; `senderNick` is the linked
  name (**和 {name} 连着 / Linked to {name}**, unlike Feishu). `robotCode` is learnt from the first
  message and kept in `channels.json`, used for every send after (the Client ID before that). Anyone
  else gets the once-a-day Settings line. Text and `richText` arrive as words; `audio` as its
  `recognition` transcript; pictures, files and video as a bracket, their `downloadCode` never
  fetched (owed). DingTalk documents no quote field, so no D236 reply.
- **Sending.** `POST /v1.0/robot/oToMessages/batchSend` with `sampleText` and `plainText()` (the
  Feishu helper: markers gone, a link's address kept after its label) to `userIds: [senderStaffId]`,
  `robotCode` in the body, the access token in `x-acs-dingtalk-access-token`. The answer's
  `processQueryKey` is the sent message's id. A `flowControlledStaffIdList` or `90002` is
  `RetryAfter`; a missing bot or permission is `setup`; a refused key is `token`. `maxText` is
  5,000. A `sessionWebhook` is not used: it only answers inside its expiry.
- **No buttons, no edits, no typing, no files.** A reversible card says which words answer it:
  reply **好 / ok** or **先等等 / wait**, and the hub answers it. Anything that must be seen whole is
  **在 Ducter 里看看 / Open in Ducter**, with the address written out when there is one. There is no
  status line (DingTalk can only recall inside 24 h, not edit).
- **The card, in Settings › 聊天软件 / Chat apps** (the same grid and steps as Slack, §6): one group
  after Feishu, its own traced mark (the white wing on its blue disc, researched in `design/art/LOGOS.md`);
  the console link and the note that an admin's help or a team of one's own is the way in; the bot in
  **Stream mode**; the exact permission `qyapi_robot_sendmsg`; a published version with the person
  in its visibility; the fields **Client ID** and **Client Secret**; **连上 / Connect** tests the key
  and the stream before it says connected; then **获得口令 / Get a code**, the bot's chat, and
  **和 {name} 连着**. The privacy line says what it is: **这是你在钉钉里自己的应用：我们的话经过钉钉，
  组织的管理员可能看得到。我不替你给别人发消息。/ This is your own app in DingTalk: your words go
  through DingTalk, and your organization's admins may be able to see them. I never message anyone
  as you.**
- **The same rules.** The one thread (§10) carries other partners' words with **{name}：** in front
  (the app cannot show a per-message face); quiet hours, notifications off, one place, one claim,
  and the card policy are the hub's, unchanged. **Disconnect** forgets the Client Secret; **Switch
  account** keeps the app; both ask in place.
- **Not verified.** A real organization, app and bot: the console's exact labels in both deployments,
  whether `qyapi_robot_sendmsg` must be added by hand, that `robotCode` equals the Client ID, that
  `senderStaffId` is present in a 1:1, the idle timeout with no client ping, the free edition's
  monthly quotas and the error code when one is over, a 5,000-character text, and whether DingTalk
  has a quote field. **Not built (owed):** group chats, pictures and files by `downloadCode`,
  `sampleMarkdown`, a URL action card for Open in Ducter, interactive-card buttons, a per-partner
  app, and the `.io` deployment. See `todo.md`.

## 16. WeCom, the person's own smart bot over its long connection (D687)

**Built 2026-11-29 against a fake long connection only** (`packages/core/test/fake-wecom.ts`); no
real enterprise or bot was used. Evidence: `research/252` §2, Tencent WeCom's own pages for the
smart bot's long connection, receiving, passive and active replies and the callback rules, Tencent
Cloud's creation guide, and the `@wecom/aibot-node-sdk` README (read only).

- **Who, and the moment.** A person whose company lives in WeCom (企业微信), who can make a bot
  without asking IT: in the WeCom app, any member can. Before, the partner lived only in Ducter.
  After, it is one more contact in the work chat, with its own bot and nothing to open on a server.
- **The route.** The person's own **智能机器人 / smart bot** in **API 模式 / API mode**, connected by
  **长连接 / a long connection**: `wss://openws.work.weixin.qq.com`, then
  `{cmd: "aibot_subscribe", body: {bot_id, secret}}`. The socket is the auth: no public address, no
  callback URL, no Token or EncodingAESKey. A ping goes out every 30 s. **One connection per bot**:
  a new subscribe kicks the old one, which first hears `disconnected_event`; that is **another
  reader**, reported as `conflict`, and the adapter stops rather than reconnect forever.
- **The window.** `aibot_msg_callback` with `chattype: "single"` only; a group is silence.
  `from.userid` is the linked account's id — encrypted unless the bot's creator is a super admin,
  but stable per bot, and it is what `aibot_send_msg` takes as `chatid`. The callback carries **no
  sender name**, so the linked line is **和你的企业微信连着 / Linked to your WeCom**, as Feishu's is.
  `msgid` is the de-dup key. Text, `mixed` (its text parts plus `[picture]`), and `voice` (already
  transcribed) arrive as words; pictures, files and video as a bracket (owed). `quote` carries no
  message id, so no D236 reply without guessing.
- **Sending.** `aibot_send_msg` with `chat_type: 1`, `chatid` = the linked userid and
  `msgtype: "markdown"`; it works for a turn's answer and for what Ducter starts itself, so one path
  covers both. It awaits the answer to its own `req_id` and returns that id. `maxText` is 6,000
  UTF-16 units (the service's limit is 20,480 UTF-8 bytes; a CJK character is 3 bytes). A per-chat
  budget keeps at most 25 sends in any 60 s (under the service's 30), and a send over it waits with
  `RetryAfter`. A non-zero `errcode` on a send is `refused` unless a live run maps codes (owed).
- **No buttons, no edits, no typing, no files.** As DingTalk: a reversible card asks for a typed
  **好 / 先等等**; the status line would need a stream reply (owed, `edit: false`); pictures and files
  are owed (the media URLs are AES-256-CBC with the message's own `aeskey`). No welcome is sent on
  `enter_chat`: Ducter never speaks before the person.
- **Why not the self-built app (自建应用).** It needs a public callback URL, a fixed trusted egress
  IP, and — to add that IP — a domain whose ICP filing subject is the company. Ducter's ways to be
  reachable fare no better: Tailscale has no public address; `ducter domain` works only for a
  company that owns and filed the domain and runs Ducter on a fixed-IP server; a Cloudflare tunnel
  has the home's egress IP, not a fixed one; SSH has neither. So the self-built app is an IT
  department's integration, not a person's; the smart bot's long connection gives the same 1:1
  window with none of it. Ducter never asks for corpid, agentid, Token or EncodingAESKey, and
  Settings never mentions them.

  | Way | Callback URL | Trusted IP | Verdict |
  |---|---|---|---|
  | Tailscale (`ducter tailscale`) | No | No fixed public egress | Fails |
  | Own domain (`ducter domain`) | Yes, if public and on 80/443 | Only a fixed-IP server; the domain must be ICP-filed under the organization's own subject | Works only for a company that owns and filed the domain |
  | Cloudflare tunnel (`ducter anywhere on`) | Yes (public HTTPS) | The home's egress is the ISP's, not fixed; the tunnel's domain is not ICP-filed under the WeCom organization | Fails the trusted-IP step |
  | SSH tunnel | No | No | Fails |
- **The card, in Settings › 聊天软件 / Chat apps**: one group after DingTalk, its own traced mark (the
  speech-bubble ring and its four bubbles, `design/art/LOGOS.md`); the steps in the WeCom app (a smart
  bot in **API mode**, **Use a long connection**, with the admin console aside for an admin), the
  fields **Bot ID** and **Secret**, **连上 / Connect** subscribing on the socket before it says
  connected, then **获得口令 / Get a code** and the bot under **通讯录 › 企业创建的 /
  Contacts › Created by the organization**. The privacy line: **这是你在企业微信里自己的机器人：你们的话
  经过企业微信，企业的管理员可能看得到。我不替你给别人发消息。/ This is your own bot in WeCom: your
  words go through WeCom, and your organization's admins may be able to see them. I never message
  anyone as you.**
- **The same rules.** The one thread (§10) with **{name}：** in front; quiet hours, notifications
  off, one place, one claim, and the card policy are the hub's, unchanged. A conflict says
  **另一个程序也在读这个机器人的消息，先关掉它再回来。/ Another program reads this bot's messages
  too. Stop it, then come back.** and offers **连上 / Connect** again. **Disconnect** forgets the
  Secret; **Switch account** keeps the bot; both ask in place.
- **Not verified.** A real enterprise and bot: that a member-made bot's encrypted `from.userid`
  works as `chatid` and is stable across the person's phone and desktop, whether `aibot_send_msg`
  has a time window, its answer's fields, the frequency-limit errcode, that an unverified
  organization can make a smart bot, markdown rendering of a table and a code block, and that a
  second home's subscribe really sends `disconnected_event`. **Not built (owed):** stream replies as
  the status line, template-card buttons, media by `aeskey`, quotes, group chats, and a welcome on
  `enter_chat` if ever. See `todo.md`.

## 17. The memory lines (D709)

**Built 2026-11-30 in the hub, for every chat app at once; checked against the fakes** (`packages/core/test/channels-memlines.test.ts`).

- **The moment.** The person lives in Telegram, Slack or WeChat; the partner's reply says something
  its memory changed, or it noted something durable. In Ducter, one quiet line stands under the
  reply; in the chat app, the same line reaches them — and never rings the phone a second time
  (attention only when it matters). 顺滑: the trust the memory journey is for ("it remembers", "it
  keeps what I say") is visible where the person actually talks; 惊喜: "you saved that" is a real
  moment outside Ducter too. Nothing to learn; no button, no card.
- **One line, one path per surface.** 记下了「{title}」 / Noted “{title}” (the title only, never the
  memory's text), 想起了你 {date} 说的 and the tool / you / past-conversation forms (D304, D433),
  zh/en by the conversation's language. At most one line per reply (a recall's line wins over that
  reply's save); a save still waiting for Nowledge Mem is not a save yet; nothing saved or recalled,
  no line. How the line is carried is decided by what the surface can do **silently**:
  - **Telegram** (`caps.silent`): one separate message with `disable_notification`, after the reply,
    in the same chat (and thread); the reply is untouched. The whole line is one text_link to
    Ducter's memory page when the home has an https address (D228).
  - **Slack and Feishu / Lark** (`caps.edit`, no silent): the reply is **edited in place**
    (`chat.update` / PUT) to append the line, while the reply is still fresh
    (`MEM_EDIT_WINDOW_MS`, 2 minutes); past the window the line is skipped — it must never arrive as
    a second, ringing message. Slack links the line, Feishu says it plain.
  - **WeChat, DingTalk, WeCom** (no silent, no edit): the line is **folded into the reply's own
    words** when the event is known before the reply starts. A recall is logged in the same
    synchronous batch as the reply, so the reply's send is deferred one microtask and the words go
    out with the line inside — **no timed delay is ever waited, and a missing event never holds the
    reply**. A save lands at the turn's end, after the reply started, and is skipped there.
| Surface | How the line is carried | Link |
|---|---|---|
| Telegram | one separate message, `disable_notification: true`, after the reply | yes, the whole line as a `text_link` |
| Slack | the reply is edited in place (`chat.update`) to append the line, within 2 minutes | yes, as mrkdwn |
| Feishu / Lark | the reply is edited in place (PUT) to append the line, within 2 minutes | no (plain words) |
| WeChat, DingTalk, WeCom | folded into the reply's own words when known before the reply starts (a recall); otherwise skipped | no (plain words) |
| `ducter say` / `ducter tail` | one dim line | no |

- **The link.** Where the app opens links (`caps.links`: Telegram's entities, Slack's mrkdwn) and
  the home has an https address, the line is one link to Ducter's memory page
  (`<home>/#settings=memory`, where the item is and can be fixed or forgotten); the text-only apps
  and the CLI say the plain words. When Nowledge Mem documents a per-memory URL, the same line
  links to the item (todo, D304 follow-ups). A title can never break the link.
- **The CLI.** `ducter say` and `ducter tail` print the same line, dim, once (`packages/cli/src/talk.ts`).
- **Not verified:** a real bot's rendering of the link and of an edit (Telegram's text_link, Slack's
  chat.update, Feishu's PUT), a real WeChat ClawBot message inside its window, and the hub on a real
  home (fakes only; the live checks in `todo.md` cover chat apps as a whole). Text fixtures per
  surface: `.shots/memlines/`.

## 18. A channel bound to an Auto's inbox (D856)

**Built 2026-12-05 in the home, the web client and the Mac; checked against the fake Slack and the
fake clock only** (`packages/core/test/channel-bind.test.ts`). No real workspace yet.

- **The moment.** A team keeps its Autos in a flow repository (`auto-as-code.md`). People post
  expense claims in #claim and release asks in #release; each channel should feed one Auto's inbox,
  and the Auto's answers should come back into the thread. *Who:* the heavy developer whose team works
  in Slack; the consumer never meets it (it exists only when a flow repository has `channels.md`); the
  fresh user neither. *Felt before:* a second Slack app or a shim process to run, and events split
  between them. *After:* 顺滑, the same Slack app the partner already talks through carries the
  channel; 放心, the binding is a file the team reviews, and one plain line in Settings to undo it.
- **Why inside Ducter.** Slack splits Socket Mode events across every connection on one app token: a
  second program on Ducter's app would take Ducter's events away. So the binding lives in the one
  reader, Ducter's existing Slack app (the author's call: no new app).
- **The file.** `channels.md` at the repository's root (also read at `doors/channels.md` and
  `doors/slack.md`, its earlier names): the first table whose header names a channel and an inbox
  (`| Channel | Channel id | Feeds inbox | Auto |`). A row with an id binds by id; a row with only
  `#name` is found by its name (`conversations.info`, `channels:read`). People come from
  `auto/tables/people.md` (else `people.md`, else every file in `people/`): a CSV block or table with
  `slack_user_id`, and `name` and `mem_member` when it has them. `ducter auto apply` (the keeper's own,
  from a terminal) reads them, with every Auto file's title and owner by its `inbox`; the 10-minute look
  reads them again, so a row removed from the file unbinds within it.
- **What arrives.** A message in a bound channel is not the partner's:
  - a thread's first message is an `act` to the Auto's inbox; a reply or a reaction (`reaction_added`)
    in that thread is a follow-up on the same conversation (`slack:<channel>/<thread ts>`): one thread,
    one conversation;
  - who said it is the person found by Slack id in people.md (with their Mem member); anyone not there
    is marked unknown, never guessed from a name or the words;
  - attachments are kept in Nowledge Mem (D566's path) and passed as its references;
  - an @-mention of the partner in a bound channel is still the partner's (§11–§13); bot posts, edits,
    deletions and its own posts reach nobody; a reply or reaction outside a conversation it carries is
    dropped.
- **Delivery.** To an Auto this home runs, it is a `bridge_msg` in at the Auto's helper, recorded by
  the one hand-off store (D609) exactly as Bridge mail to its inbox is, so the Auto can't tell the
  difference; its text is one readable line, then the fields `expenses/slack.md` names
  (`conversation`, `kind`, `to`, `from {member, name, slack_user_id, unknown}`, `slack {channel, ts,
  thread_ts, on}`, `text`, `reaction`, `attachments`), and the message carries `binding {conversation,
  kind, via {kind: "slack", channel, thread}, who, whoId, member, unknown}`. A follow-up goes into the
  task on that conversation; before a task takes it, it waits and goes in on the claim; after the task
  ended, it opens the conversation's next round as new mail. To an Auto on another runtime, the
  partner's Bridge client sends real Bridge mail to the contact Mem lists by that exact inbox name;
  that Auto's answer is posted into the thread and wakes nobody.
- **The reply.** The Auto's reply on that conversation (the partner's `bridge_reply`, a hand-off's
  outcome) is posted into the thread with `chat:write.customize` as **{Auto}（{owner} 的 Auto） /
  {Auto} ({owner}'s Auto)**, with the app's own icon (an Auto has no clay icon yet). It never goes
  through Mem.
- **Never twice.** Each event has one key (a message's ts; a reaction's message, person, name and
  time); the keys are kept in `<data>/channel-binding.json` (0600) and read back from the Log, so
  Slack's resend after a restart is dropped. A mail whose outcome is unknown is never sent again
  (D106); one not admitted waits and is tried again. Slack's 429 waits `Retry-After` (the outbox).
- **No lost claim.** Each bound channel keeps the newest `ts` it read (from the binding on; a row bound
  by name from the first message found there). On start and on every Socket Mode reconnect it reads
  back `conversations.history` after that `ts`, then `conversations.replies` of every thread it carries
  that is under 14 days old, then `reactions.get` on those threads' messages (a reaction added while
  down has no event to read back), paged, waiting Slack's `Retry-After`, and delivers what it missed
  through the same keys, so each is delivered once. A reaction's key is its message, person and name.
- **Settings.** Settings › 聊天软件 › Slack shows each bound channel in one plain line,
  **{#channel} 里的帖子交给「{Auto}」/ Posts in {#channel} go to {Auto}**, with **解除 / Unbind** (that
  channel goes back to being the channel's own; the file can bind it again only as a new row). No new
  screen. While a channel is bound, an app without `reactions:read` or `channels:read` shows §11's
  **Slack 里的 App 要更新一下**.
- **The scopes** the current manifest adds: `reactions:read` (with the event `reaction_added`, and
  `reactions.get` for the read-back) and `channels:read`; the read-back uses D571's
  `channels:history` / `groups:history`. An existing app: replace its manifest and reinstall (§11).
- **Not verified:** a real workspace (Socket Mode's `reaction_added`, `conversations.info` for a
  name, `username` without `icon_url`), Mem's artifact refs from a real file, a remote Auto's answer
  shape, and a removed reaction (not delivered; `todo.md`).

### 18.1 Straight to the Auto (D883)

**Built 2026-12-07 in the home; checked against the fake Slack and the fake clock only**
(`packages/core/test/channel-door.test.ts`). Nothing a person sees in Ducter changed.

- **The moment.** The finance lead owns the expense Auto and bound #报销 to its inbox. Mia, from
  another team, has no Ducter and isn't in the lead's Mem Space; she posts a photo of a taxi receipt and
  「上周出差的打车费」. *Felt before:* her post reached the lead's partner as a stranger's mail, and the
  partner can only ask the lead: one card per claim, and Mia heard nothing. *After:* Mia reads
  **收到，在处理了。** in her thread under 「报销核对（{owner} 的 Auto）」, then one question if something is
  missing, then the outcome; the lead hears nothing unless the Auto needs their yes (before marking a
  claim paid) or broke.
- **Why the home may take it.** The binding is a reviewed file the team merged and the keeper applied:
  that is the owner's go for work arriving in that channel, as making a helper is the go for the
  person's own agents. It widens nothing: the work runs inside the Auto's file, its daily cap
  (`daily`, default 10) and the floor.
- **Read first.** A post that would make a new item (a thread's first post; a post in a thread whose
  task ended, or whose earlier posts weren't work) is read once by the cheapest model against the
  Auto's title and what it takes. Not work (thanks, greetings, people talking to each other, an emoji
  alone): no item, no reply, no one woken (kept in the Log as `not_work`). Unsure or no reading: work;
  the Auto's task can still decline it. A reply into a task at work goes in unread.
- **Taken.** One hand-off record (D609), claimed at once by a task the home opens on the helper's
  partner: unattended, marked as carrying a chat's words, the post fenced as data, with the helper's
  brief and how to answer. Past the daily cap, or before the runner is up, it waits for the owner as
  before (§18's delivery and D837's card).
- **In the thread.** 收到 / Got it by code in the poster's language; the task's `inbox_reply` writes one
  question or the outcome (an answer in the thread goes back into the task); its done summary is posted
  when it said nothing there since the last word in; a failed task says **这件没能办完，交回给 {owner}
  了。/ This one couldn't be finished; it's back with {owner}.**; a declined item says its why (D609).
- **The owner's partner** wakes for the task's question for the owner and for a failed task, nothing
  else. The item and its task show on the Auto's page and in Tasks like any of its work.
- **Someone not in the people file** is still the Auto's work: the task is told only what the chat app
  says (its user id), and the Auto's policy decides. Code never admits or refuses a poster by name.
- **The owner's own post** there is a claim like anyone's, never a rule change or a Go (rules change in
  their own conversation or the file). An @-mention of the partner stays the partner's.
- **Any chat app.** The door reads the binding's message (`binding.via`), never Slack's shape.
- **Not verified:** a real workspace; the reader's prompt on a real cheapest model (no eval of it yet);
  a real task using `inbox_reply`.

## 19. A Feishu group: the partner's @, and a group bound to an Auto's inbox (D884)

**Built 2026-12-07 in the home, the web client and the Mac; checked against the fake open platform
and long connection only** (`packages/core/test/channel-bind-feishu.test.ts`). No real tenant, app
or group. Evidence: `research/235` §5.

- **Who, and the moment.** A finance lead whose team files expense claims in a Feishu group
  (报销群), and the colleagues who post there; they use Feishu all day and never open Ducter. The
  Auto's keeper, often the heavy developer, already linked their own Feishu app (§14). The fresh
  user meets none of it unless they @ the partner in a group. *Felt before:* the team's Auto could
  only be reached by Slack or Bridge mail, so a Feishu team had a second place to file claims, or
  a person retyping them. *After:* 顺滑, a claim posted in 报销群 is answered in its own thread by
  **报销核对（wey-gu 的 Auto）**; 放心, the binding is the same reviewed file as Slack's, one plain
  line in Settings undoes it, and nobody in the group can make the partner act for the person.
- **How it starts.** Nothing new to learn: the Feishu card's step 2 has one more quiet line, **要在群里也能用，
  再加这四个（第一个要等管理员审核）/ To use me in groups too, add these four (the first needs
  your admin's review)** with the four names as chips, then **发布以后，在群里 @ 这个应用，点「添加」/ Once it is
  published, @ the app in a group and tap Add**. No new screen, no new field; the App ID and App Secret
  are still the only things the person pastes, and Ducter never asks for their Feishu password.
- **The permissions** (`FEISHU_GROUP_SCOPES`): `im:message.group_msg` (every message in the groups
  the app is in, so a claim needs no @; also what the history read-back needs; a sensitive scope the
  tenant admin reviews), `im:message:readonly` (a message's pictures and files, and the history),
  `im:chat:readonly` (a group's name, for a row that names it) and `contact:user.employee_id:readonly`
  (the tenant-wide user ID in the event, so people.md can use the ID the admin console shows). The
  event is the same `im.message.receive_v1`; nothing else is subscribed. An app made before this
  keeps working in direct messages; groups reach it once the four are added and a version published.
- **What arrives, by rule** (`feishu.ts`): a direct message is §14's, now with its pictures and files.
  In a group, a message is first offered to the binding (D856); one that @-mentions the app is the
  partner's (`mention`, §11's rules: the linked person's words, answered in a thread under them; a
  teammate's for the partner to judge, D837); a reply in a thread goes to the hub, which takes it
  only in a thread a partner answers in (D571); a group's own talk reaches nobody and writes no
  journal line. Answers to a group go with `reply_in_thread`, so the group stays quiet.
- **A group bound to an Auto's inbox.** The same `channels.md` row as Slack's, with the group's
  `chat_id` (`| 报销群 | oc_… | expenses | … |`), or a row that names the group with the app in its
  own column (`| 飞书 | 报销群 | expenses |`, found by `GET /im/v1/chats/:id`); D864's binding.md says
  `inbox-from: "feishu 报销群 (oc_…)"`. People are found in people.md by `feishu_user_id` (or
  `feishu_open_id`, `feishu_union_id`); the history names people by open_id only, so the binding
  remembers each open_id it saw live with a user ID; anyone not found is unknown, never guessed.
  A message is an `act` (`feishu:<chat_id>/<message_id>`), a reply in its thread a follow-up on the
  same conversation; pictures and files go to Nowledge Mem and arrive as its references. The
  envelope carries `feishu {chat_id, message_id, root_id}` and `from {feishu_open_id,
  feishu_user_id}` where Slack's carries `slack {…}` and `slack_user_id`.
- **Straight to the Auto (D883, §18.1)** holds unchanged: the door reads `binding.via`, so a Feishu
  post is read once, taken by the home under the Auto's daily cap, and 收到, the question and the
  outcome go into its thread through the same reply path.
- **The reply.** The Auto's words go into the message's thread with its name first, **报销核对（wey-gu
  的 Auto）：…**, because Feishu shows only the app's own name and face on a message (§10's `{name}：`
  rule, done in the hub's `postAs` for any app without `caps.as`).
- **No lost claim.** On every (re)connect the binding reads back each bound group's messages since
  the last one it read (`GET /im/v1/messages`, chat container, `start_time`) and the replies in each
  conversation's thread (thread container, by the root's `thread_id`), each once by its key. Feishu
  itself pushes a missed event again for about seven hours (research/235 §5).
- **Settings.** Feishu's card shows its bound groups, one line each, **报销群里的消息交给「报销核对」/
  Messages in 报销群 go to 报销核对**, with **解除 / Unbind**; a Slack row of the same file stays on
  Slack's card. No new screen.
- **Not verified.** A real tenant: `im:message.group_msg` through a real admin's review, the
  @ → Add path on desktop and phone, `reply_in_thread` in a group that doesn't allow threads
  (230071: today the reply falls back to a plain message in the group), a topic group (话题群),
  the thread container's paging, `user_id` arriving once the contact scope is granted, the
  resources download for a large file. **Not built (owed):** reactions
  (`im.message.reaction.created_v1`), pictures and files out, buttons, the partner reading a group
  thread when @-mentioned in it (§13's `thread` for Feishu). See `todo.md`.

## 20. A group through Nowledge Mem's chat connector (D-PENDING-BRIDGEDOOR; D882's direction)

**Built 2026-12-07 in the home, the web client and the Mac; checked against a fake helper mailbox
and the fake clock only** (`packages/partner/test/group-via-bridge.test.ts`). Mem's connector is
still being designed: the envelope below is Mem's own proposal, not yet read from any Mem build.

- **The moment.** The same finance lead and 报销群 as §18.1 and §19, but the lead never set up a
  chat app in Ducter: they connected 报销群 to the expense Auto in Nowledge Mem, whose hosted bot is
  in the group. *Who:* the colleague who posts there has no Ducter and need not be in the lead's
  Space; the lead is any of the three users (the consumer and the fresh user never meet a bot token
  this way). *Felt before:* a team's group reached an Auto only through an app the keeper ran
  themselves (§18, §19). *After:* 顺滑, the same 收到, one question and the outcome in the thread;
  放心, the owner hears only a yes the Auto needs or a broken task (§18.1, unchanged).
- **Groups only.** A group or channel the owner connected; a direct message to Mem's bot is not
  this path yet.
- **What arrives.** Mem forwards each post as ordinary Bridge mail to the Auto's contact. Its row
  carries a structured `source {kind: "im", provider, conversation_id, conversation_name, thread_id,
  provider_message_id, subject_id, principal_kind, display_name_snapshot, member_name, …}` that Mem's
  server derives (never what a client wrote), `references` with `origin: "chat_attachment"` for its
  files, and a `body` that is only the person's words. One parser reads it
  (`packages/protocol/src/chat-origin.ts`); a rename on Mem's side is one edit there. Only that
  structured field counts: words in a body that look like one are ordinary mail.
- **The same door.** The partner's Bridge check hands such mail to `channel-door.ts`'s `arrive`, before
  its sender rules (the connection is the owner's go, as the binding file is in §18.1). From there it
  is §18.1's code: a reply in a thread whose task is at work goes into the task unread; any other post
  is read once by the cheapest model; work is one D609 record (`mem:<app>:<group>/<thread>`), taken
  by the Auto's own task under its daily cap; past the cap it waits for the owner as Bridge mail to a
  helper always has.
- **Who may use it is the Auto's.** Anyone in the group reaches the Auto. Someone Mem doesn't hold
  as a member (`principal_kind` other than member) is marked unknown and the task is told only what
  the app says (their id); code never admits or refuses a poster (D883 (6)).
- **Where its words go is the message's.** Ducter's own binding answers through Ducter's own adapter;
  Mem's through Bridge `reply` to the forwarded message, which Mem posts into the thread. That reply
  goes through the partner's one outgoing path (D106: logged before it runs; an outcome Mem doesn't
  confirm is recovered on the same operation, never sent again), quietly: a line that didn't reach a
  thread is not the owner's to hear. Mem's bot posts under its own name, so the Auto's name leads
  its words: **报销核对：收到，在处理了。**
- **Never twice.** One key per post, Mem's `provider` and `provider_message_id` (else the Bridge
  message's id): the same post forwarded again under a new Bridge id is logged `duplicate` and
  nothing else happens.
- **On the Auto's page.** One more rule row, **群 / Chat groups** (TODO-naming: research/295's words,
  pending the author): one line per group, **「{group}」里的人可以直接交给它 / People in {group} can
  hand it work**, and under it, quieter, **群里交来 {n} 个 / {n} handed in**; with none, **还没接到群里 /
  Not in a group yet**. Opened, one sentence and **让群里的人直接交给它… / Take requests from a group…**:
  Mem's page for its connector when the person's Mem reports one, else Settings › 聊天软件 (§18, §19).
  One way, never both as equals. Ducter's own bindings and Mem's groups share the list.
- **Not verified / not built.** Any Mem build: the `source` shape, Bridge `reply` landing in the
  thread, a re-forward under a new id, the page link (`memChat`, a seam nothing sets yet) and Mem's
  report of its groups; the reader on a real cheapest model (§18.1's todo).
