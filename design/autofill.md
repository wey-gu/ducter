# Autofill: sign-ins, cards and your details for errands (D191)

The person sees it as **密码和银行卡 / Passwords & cards** (D336): the Settings section, the docs page
and every word the partner says. "Autofill" is the builder's name for the mechanism (this note, the
code); it never reaches a screen. In zh a payment card is **银行卡**, never a bare 卡.

Status: decided as D191 (draft for the author's review), built on the home, the web client and the
Mac app; verified with unit tests, an integration test through the real core, and a fake checkout
in a local Chrome for Testing. Evidence: `(private research, 2026-11-11)` (and
`(private research, 2026-11-08)` for the credential model). Supersedes the vault parts of `system.md` "Credentials and
logged-in profiles" (D48).

## 1. Who, and what they feel

- **A heavy multi-agent developer.** Already has 1Password and their own Chrome on the Mac. On a
  Mac, tasks use the agent's own browser in that Chrome (D130), where their password manager fills
  as it always has; Ducter stores nothing. Autofill matters for the server (`hel`), where no
  password manager runs: save the two or three sign-ins and a card a server task needs. Feels: "it
  can't leak what it never saw", and can check every use.
- **A consumer (Muse, Grok bot).** Wants "book the hotel, use my Visa". Saves a card and their
  passport once on the phone. Every payment arrives as one card naming the merchant, the amount and
  the last four; they type the 3-digit code and tap Pay. Feels: in control without doing the work.
- **A fresh user.** Never sets anything up. The first errand that needs a sign-in shows the D151
  sign-in card (they sign in themselves); the first that needs paying stops at the checkout. The
  partner says once that Settings › Passwords & cards lets Ducter fill it next time. Nothing to learn first.

North star: easy (save once, tap once per payment), smooth (no copy-paste between apps),
delightful (a receipt-like card, not a form), trustworthy (the model never sees a secret, every
use is listed), pleasantly surprising (a passport number that fills on the airline site after one
OK).

## 2. What lives where

| Thing | Where | Who sees the value |
|---|---|---|
| The session (cookies) | Ducter's browser profile (D151) | nobody reads it; Signed-in sites lists the sites |
| A saved sign-in (site, user name, password) | Autofill on the home | the fill code only; clients see site + user name |
| A card (number, expiry, name, postcode) | Autofill on the home | the fill code only; clients and models see brand + last four + expiry + name |
| The card's security code | **never stored** (PCI DSS 3.3.1.2, private research, 2026-11-11 §8) | typed on each Pay card, held in memory for that payment's 15 minutes |
| Readable details: name, email, phone, seat, meal, passport country | Autofill on the home | the partner and its tasks may read them (to pick a seat, say whose name) |
| Private details: passport number and expiry, birthday, address, known traveler number, loyalty numbers | Autofill on the home | the fill code only; clients see "kept" and a hint (•••678) |
| The owner's own password manager | the owner's devices | untouched; on a Mac it fills in their own Chrome |
| A key a task asked for (D233, §8): name, variable, value | Autofill on the home (or only the task's grant, just this once) | the task's key file on the home, loaded inside one command; clients see the name, the variable and a head (`dop_v1_••••••`) or "kept" |
| A key copied to a computer (D539, §9): name, variable, value | that computer's own shelf (`kept-keys/keys.enc`, its lock in the keychain or a 0600 file), never the home's | a task there by reference, in its session's environment; clients see the name, the variable and where it came from |

**At rest:** `<dataDir>/saved/<persona>.enc`, AES-256-GCM, 0600. The key is apart from it: on a
Mac in the login keychain (generic password, service `Ducter Autofill`, an account per data folder,
via `/usr/bin/security`); elsewhere `<dataDir>/saved/key`, 0600. The screen says which, plainly:
**锁着存在 {home} 上，解锁用的密钥在 Mac 的钥匙串里 / Locked on {home}, its key in the Mac's
keychain** or **…解锁用的密钥在一个文件里，那台电脑上别的账号读不到 / …its key in a file other accounts can't read**; and, for both, that
tasks running commands there use the same account as Ducter, so they could get at it (`todo.md`).
Never synced to a client; a client sends a secret once (`saved_put`) and never gets it back.
Tests and the eval always use the key file (`DUCTER_SAVED_KEY=file`, and `bun test`).

## 3. Fill by reference

- A **handle** names a saved thing: `signin:github.com` (`#2` for a second account),
  `card:visa-4242`, `me.passport_number`. The partner reads handles with `saved_list` (listed only
  once something is saved) and puts one in a brief ("pay with card:visa-4242"). Tasks in Ducter's
  browser get `saved_list`, `browser_fill {ref, use, part}` and `browser_ask_to_pay`.
- A brief that names a saved handle makes the task run on **Ducter's own browser** wherever it can
  start (`DucterBrowserPort.wants`), on a Mac too, since only there is the fill out of the model's
  reach. If it can't start there, the usual order holds and the owner signs in or pays themselves.
- A field in a frame from another site is that site's (D1186): a sign-in fills there only when the
  frame is on the sign-in's own site too; a private detail asks its first-use OK for the frame's site
  by name, with the page it is on, and that OK is for the pair. A shop's card form is often its payment
  company's, so a card may fill there, but only where the Pay card said so: code reads the frame's site
  (the one card form on the page, or the field the task last tried; two sites' forms, and the task must
  say which) into **填在 / Entered on**, and the Go is for the page's site and that one. A frame that
  came later or shows another site by the time of the fill gets nothing, nor does a pay button in one:
  the task is told to ask again. A frame that isn't an https page of its own gets nothing.
- `browser_fill` types the value with CDP `Input.insertText` into field `[ref]`, then marks it
  `data-ducter-filled` and draws it as dots (`-webkit-text-security: disc`), so later reads say
  **(filled from saved; hidden)** and a screenshot shows dots.
- **Belt and braces:** every browser tool's answer is scrubbed of every saved value (and the card
  number with its usual spacings); a held security code is scrubbed as a whole number while its
  payment is open. The fake checkout test proves it against a page that echoes keystrokes.
- `browser_type` refuses password, one-time-code and card fields; the reader marks card fields
  **card number field (only from a saved card…)**.
- The live view's own "fill from saved" (being built beside this) plugs in as another `FillSeam`
  (`packages/core/src/saved/fill.ts`): `where(taskId)` and `fill(taskId, ref, value)`.

## 3b. In an app on a phone (D1191)

The same store, the same cards, on a phone a task borrows (`use-this-phone.md`) and on Ducter's own
(`phone-use.md`). `packages/core/src/saved/phone.ts` holds the rules; `android/tools.ts` the tools.

- **Tools:** `saved_list`, `phone_fill {ref, use, part}`, `phone_ask_to_pay {use, amount, currency, what}`,
  listed only while something is saved. The value goes from the home to the phone's app (bridge 5,
  `fill`) or over adb's standard input, and into that one field; the model never holds it.
- **Where** is the app in front as the phone itself names it: its id, name, the SHA-256 of its signing
  certificate, and whether it opens any website. An OK is kept per id and certificate, so an app that
  takes over a name asks again. Android's word on Ducter's own phone has no app name (the id stands in)
  and has a certificate only for an app with web links.
- **Whose app it is:** for a sign-in the home reads the site's own `/.well-known/assetlinks.json`
  (https, no redirect followed) and the card says what it found: names this app, doesn't, couldn't be
  asked. Most sites that have an app publish one; many don't, so it informs and never refuses.
- **A web page inside an app** has no address the home can trust: the card says so, and its OK is for
  that task only.
- **A browser on the phone gets nothing.** Its address bar is read through the same tree as the page,
  and a page's element ids show there too, so a page could draw a false address, and https can't be
  checked. The task uses the site's app, Ducter's own browser, or the person does that step.
- **What was filled is hidden** in every later read, and every phone tool's words are scrubbed of it.
  While it shows, no picture is taken and no recording starts; nothing is filled while one runs.
- **The Pay card's Go** is for that app, 15 minutes, and covers its pay button, never one that sends,
  withdraws, tops up, tips or subscribes. Paying with what the app itself keeps stays `phone_ask_go`.
- Banks, wallets, password managers, Android's settings and Ducter itself stay out of reach (`gate.ts`).
- A brief that names a saved handle no longer opens Ducter's browser when the task needs a phone.
- An empty field used to have no name in a read (only its hint had one, and it was dropped); a read now
  says the hint, or no task could tell the e-mail field from the card's.

Known limits: a phone linked over plain http on the home's own network carries the value as it carries
one being saved; adb types ASCII only.

## 4. When the owner is asked

| What | Rule | Card |
|---|---|---|
| A saved sign-in | only on its own site (the host or a subdomain of it); a look-alike page gets nothing and the task is told it may be one | the first use on that site: **第一次用存着的登录进 {site}？ / Sign in to {site} with what you saved, for the first time?**, **可以 / OK** · **暂不使用 / Not now**; never again on that site |
| A saved sign-in or private detail in an app on a phone (D1191) | per app (id and certificate); on a web page inside an app, per task | the first use there: the same card, with **应用 / App** (its name and id), **手机 / Phone**, **登录信息 / Sign-in** (whose it is) and a line on whether that site names the app as its own |
| A private detail | per site | the first time on each site: **第一次把你的{detail}给 {site}？ / Give {site} your {detail} for the first time?** |
| A readable detail | none | — |
| **Every payment** | the task calls `browser_ask_to_pay` on the checkout; the merchant is the page's host read by code, never the model's word | **在 {site} 付款？ / Pay on {site}?** with Amount, For, Merchant (+ **第一次在这里付款 / First payment here**), Card, and **填在 / Entered on** when the card form is another site's (D1186); the security-code field; **暂不付款 / Not now** · **支付 {amount} / Pay {amount}**. No default, never pushed past quiet hours as a default. Go without the code is refused. Without a saved card (or without the person's words to pay with it) an errand stops at the checkout instead: **去付款 / Go to checkout**, the person pays in the live view (D436, `errand.md`); a press that pays is refused by code outside this card's Go |
| A payment in an app on a phone (D1191) | `phone_ask_to_pay`; the app is the one in front, by the phone's word | **在 {app} 里付款？ / Pay in {app}?**, with App and Phone in place of Merchant |
| After Go | the card fills only on that site and in the form of the site the card named, for that task, within 15 minutes; a changed total means a new ask | — |
| Any page that isn't https | nothing fills, nothing pays | the task says so |

A Pay or OK card is never written by `report_to_main`: only Ducter's own tools set `pay` / `fill`
on a question. The partner does not ask first itself (one card, not two); it opens the task.

## 5. Two-factor, 3-D Secure, passkeys

- A 3-D Secure page, an SMS or email code, a TOTP prompt: the owner's, live (but for a code kept in a 1Password item, §6b). The task calls
  `browser_ask_sign_in` with that page; the owner finishes it in the live view (D151). Codes are
  not stored (private research, 2026-11-11 §9).
- Reading a code from a connected mailbox is **not built**: it would need its own consent per
  account and a filter like Muse's (`todo.md`).
- **Passkeys:** an agent can't use the owner's passkey. The owner signs in once in the live view;
  the session stays.

## 6. Settings › Passwords & cards (both clients)

**设置 › 密码和银行卡 / Settings › Passwords & cards** (D336), after Chat apps. Its line in the
Settings list says what it is for and where it is kept: **登录、付款、填地址时用，锁着存在你的电脑上 /
For signing in, paying and filling in addresses; locked on your computer**. One lede, then the
groups: **登录 / Sign-ins** (site, user name, last used, a dot row), **银行卡 / Cards** (a small clay card
with the last four, name, expiry), **你的资料 / Your details** (readable values; private ones by
name only), **使用记录 / Where it was used** (filled · said Go to {amount} · said OK · said no,
with the site, the task and when; the newest 30 shown, 300 kept). Add and edit in place; **删掉 /
Remove** asks once (**确定删掉**). Editing a secret replaces it (empty keeps it); nothing is ever
revealed, to anyone, the owner included: the owner's own password manager is where to look one up.
Removing a thing deletes its secret at once; its history lines stay.

**What is wrong is said under its field (D858).** The home names the check a save failed
(`code`: a card number's check digit, an expiry, a missing site, a variable name a key can't use, an
address with no user name, and the rest of `SavedErrorCode`), and each client says it at that field in
the person's words (**这张卡已经过期了 / This card has expired**); the home's own English never shows.
The forms check what the home would refuse as it is typed, and Save never goes grey without a word: a
tap names what is still empty. A field the form doesn't send (a sign-in's or card's name, a postcode)
is kept by an edit; sent empty, it is cleared.

Art: the 上网 clay (`ab_web`) for now, since Autofill lives in Ducter's browser; a dedicated clay
object goes through the metaphor process first (`todo.md`).

## 6b. Sign-ins that stay in 1Password (D1156, issue #895; phase 1 built; tried with a real account on Linux by its reporter, 0.1.296–0.1.325, and no longer called experimental from 0.1.334; not yet on a Mac, nor on a page with six code boxes)

*Who:* someone whose sign-ins all live in 1Password and whose tasks run on a server. *Felt before:* every password kept twice and
changed twice, or signing in by hand each time. *Felt after:* "it uses the one I already have, and I see each time it did."

**What 1Password offers (DOCUMENTED, its own pages, 2026-12-25).** *1Password for Agents* is for named partners who signed an agreement; no
way in for a program people run themselves is described. *A service account* reads the vaults chosen when it is made, never the built-in Personal,
Private or Employee vault; a new choice of vaults needs a new account; it is revoked at 1Password and has its own usage report. *The `op` command with
the desktop app* asks the person with Touch ID, Windows Hello or the system's own prompt, for that terminal or process, and again after 10 idle minutes; what it does without a
terminal is not said. `op read` gives a one-time code with `?attribute=otp`.

**One idea: a saved sign-in may be a pointer.** Its row holds the site, the user name and `op://vault/item`, never the password. At the fill,
the home asks 1Password for that one value, types it into the page and forgets it. Everything in §3 and §4 stays as it is: only the item's own site, dots
in the page, answers scrubbed, the first-use card, Where it was used.

1. **First: a vault made for Ducter** (a service account). The person puts what tasks may use in one vault, makes the account for it, read only, and
   pastes its token once in Settings › Passwords & cards › **从 1Password 用 / Use from 1Password**. The token is kept as a card number is (§2). The vault's
   sign-ins show in the list by site and user name with **在 1Password 里 / In 1Password**. Works on a server with no other computer on, and from a phone.
   A one-time code kept in the item is typed too, so a sign-in finishes without the person.
2. **Then: the person's own 1Password on their Mac,** for the built-in vault: the read runs on that computer and 1Password itself asks. Built only after a
   trial shows it can ask from Ducter's process with no terminal, and names Ducter in its prompt.
3. **1Password for Agents,** if it opens to programs people run themselves: the better way, since Ducter would never hold the value.

**Said plainly on the screen,** because it is weaker than 3: the password passes through Ducter on the home for the moment of the fill, and **a task with a
shell on the home could get at whatever the token reads**, since it runs as the same user as Ducter (the store's key, that `op` process's environment). So the
screen and the docs advise a small vault; what would close it is in `todo.md`. **Ducter itself never** puts a
password or token in a model's context, a log, a client or a command line (the token goes in the environment of that one `op` process); more than the one
item asked for read; a vault other than the one chosen.

**When it can't:** the token was revoked, the item moved, `op` isn't there, 1Password can't be reached. The task's sign-in card says which, in words, and offers the live view as
today. **No `op`:** Settings shows the one line that installs it; Ducter never fetches it unasked.

**Status (2026-12-26).** 1 is built on the home, the web client and the Mac app. Checked through the real core with a fake `op`: what is never
written anywhere, the wrong site, a revoked token mid-task, a restart in between. **Not tried with a real 1Password account:** the commands, flags and
limits are from 1Password's pages, the JSON and the error texts from other people's recordings of the real `op` (`research/324-1password-cli.md`); an
unknown answer reads "Couldn't read from 1Password". 2 and 3 are not built. Why `op` and not the SDK: the same report.

**As built, beyond the design:**
- *A read* is one `op item get <id> --vault <v> --format json`; the value is the field with `purpose` PASSWORD or USERNAME, or a one-time code's `totp`, never one found by its name. Nothing is typed if the item
  isn't the one asked for, is archived, or no longer names the page's site.
- *One-time code:* the task asks for it as the sign-in's `code` part. Over a row of one-character boxes each box gets its figure and all of them are hidden.
- *An OK is for one item,* by its own id, never for a handle: a handle can come to name another item. A card from before ids asks again.
- *An item's site* is never a public suffix (co.uk, github.io) or a mail address; `localhost` counts with its port, for a hand-saved sign-in too.
- *Names from the vault* others may edit reach a model as one short quoted line without control or format characters.
- *Which `op`:* the usual install places, then PATH; never a relative path, one others can write, or one in a folder tasks work in. The path is kept, and another is run only after **用这个 / Use this one**, a new token included. One another account can change is told apart from none (`unsafe_op`).
- *Stopping it:* its own process group, SIGTERM then SIGKILL after 1 s, output cut at 8 MB, a connect at most 90 s in all. Of two connects the later holds; Remove ends one under way.
- *One sign-in card* per task and site; it closes when a fill there works.
- *Check it* (检查一下) reads the list again and says how far it got. The home builds the text that is safe in public from its own words and counts: never `op`'s own words, a name, a site, a path or the token.
- *The list* is read again when it is older than 10 minutes and something needs it, or by **检查一下 / Check it**: an Individual or Family account allows 1,000 requests a day. A miss is remembered for a minute, at most two `op` run at once, and nothing is asked while a limit stands.
- *A wait* is at most 20 s for a value and 30 s for a list. A token is kept only after 1Password answered it.
- *An item with several websites* fills on each of them, each asked about once. One with none is counted, never listed.
- *Scrubbing:* a value read is remembered only as a keyed fingerprint in memory, enough to hide it if a page echoes it. A restart forgets these.
- *Unlike a hand-saved one,* it isn't edited or removed here, and it isn't counted in "I keep n sign-ins locked".
- *The fill puts the sign-in card up itself,* so moving to a computer already signed in (D505) isn't offered on that path.

## 7. Not in v1

- Reading from Bitwarden by reference (1Password: §6b;
  Bitwarden's Agent Access SDK is alpha, (private research, 2026-11-11 §5).
- Single-use or merchant-locked cards (Stripe Link's agent wallet, Privacy.com: US/Canada,
  (private research, 2026-11-11 §7) as a second rail behind the same Pay card.
- Face ID / Touch ID on the Pay card (the code is the fact only the owner has, for now).
- Codes from a connected mailbox; TOTP secrets kept by Ducter (one in 1Password is read there, §6b).
- A key pasted on the home for a task on a worker (§8; a key the person has on another computer is copied, §9).

## 8. Keys a task asks for (D233)

Status: built 2026-11-12 on the home, the web client and the Mac app, for the author's review;
unit tests for the store, an integration test through the real core (the card, the answer in the
waiting call, the run-ended case resumed, a restart in between, Don't give, once, the switch, a
worker task), the Mac card's tests. Not yet tried with a live harness.

**Who and what they feel.** The developer's deploy task needs `DO_TOKEN`; the consumer's errand
needs an API key they own; a fresh user has never set anything up. Before: paste a token into the
chat and hope, or a task that stops at "I need DO_TOKEN". After: one card, paste, **保存，继续 /
Save and continue**, and a receipt line. Easy (one field), smooth (the task carries on by itself,
even after its run ended), trustworthy (the key never enters the conversation, the Log or Ducter's
own model calls, and every use is listed). The card is not cancelled with the run: it stays until
the person answers it.

**The tool.** `ask_for_key({ env, name, why?, again? })`, for every task not in a browser place:

| The case | What happens |
|---|---|
| A key is kept under `env` | given to the task at once (a use listed); the answer says how to load it |
| Given to this task already | the same answer (`again: true` instead asks anew: the key didn't work) |
| The switch is off | no card; the task is told to say in its report which key it needs and why |
| The task runs on a worker | D539 (§9): kept there, given at once; on another of the person's computers, a copy card; else no card, and the task is told to ask with a `needs_input` question if it can't go on |
| Otherwise | a key card; the call waits up to the harness's MCP limit (`MCP_CALL_WAIT`: Claude Code 5 min, the others 50 s) |
| Answered while the call waits | the answer comes back in the call; the resolution is `delivered`, never forwarded again |
| Answered later (the run ended, or Ducter restarted) | the task is resumed with one message (D10's forward through `runner.send`) |

**The card** ({task} 需要一个密钥 / {task} needs a key), receipt-like, on the conversation, On hand
and a push like any decision, no default: 要什么 / What, 变量名 / Variable (mono), 为什么 / Why;
the masked field **把密钥粘贴到这里 / Paste the key here**; **记住，以后直接用 / Remember it**
(default) or **只这一次 / Just this once**; **不给 / Don't give** · **保存，继续 / Save and
continue** (**交给它，继续 / Give it and continue** when once). The note: **它只在要用的那条命令里读
这个密钥：不进对话，不进记录，Ducter 自己的 AI 也看不到。任务若故意把它打印出来，自己会看到。**
After: **已交给 {task} / Given to {task}** · **你没给 / You didn't give it**. A message to the task
never answers it; the Mac's menu bar opens the window for it rather than offering Go.

**How the task uses it.** The home writes `<dataDir>/task-keys/<taskId>.env` (folder 0700, file
0600, `export ENV='…'`) from the store, and the tool's answer says to load it inside the one
command that needs it: `. '<file>' && <command>`, never to print it. The file is rewritten on every
change (an edit or a removal reaches it) and at start; it goes when the task is done, dropped or
archived. A key given just this once lives only in the task's grant and goes with it.

**What is guaranteed.** Every event the Log takes is scrubbed of every key value first, so the
transcript, On hand, a push and the partner's reads show `••••••` even when a command printed it.
What is not: the task's agent sees what its own commands print, and its harness keeps that in its
own transcript. The card and the docs say so plainly.

**Settings › Passwords & cards › 密钥 / Keys.** **让任务向你要密钥 / Let tasks ask you for keys** (on by
default) with **任务要用 API 密钥或部署密钥时，会在对话里问你要。关掉后，它只在报告里说需要哪一个。**;
the kept keys (name; variable · last used; a head then `••••••`, or **已存 / kept**); **添加密钥 /
Add a key** (它是什么 / What it is, 变量名 / Variable name, 密钥 / Key); Remove as for the others.
使用记录 lists **把 {name} 交给了任务 / Gave {name} to a task** (**，只这一次 / , just this once**) and
**你没给 {name} / You didn't give {name}**, with the task. A variable is `^[A-Z_][A-Z0-9_]{0,63}$`
and never one that changes how a shell starts (PATH, LD_*, DYLD_*, NODE_OPTIONS, BASH_ENV…) or
Ducter's own (DUCTER_*, NMEM_*).

## 9. A key you already have, copied to your other computers (D539)

Status: built 2026-11-24 on the home, the worker, the web client and the Mac app, for the author's
review; checked with core's `key-copy.test.ts` over fake computers (the Mac has the variable in its
shell, hel and haswell don't, an older worker can't), the runner's worker test (a session on a
worker gets it by name), the partner eval's two puzzles from hel's case; shots in
`.shots/secret-copy/`. Not yet tried between the author's real computers. The mechanism and its
threat model: `system.md` "Keys copied between computers".

**Who and what they feel.** The developer moving his Prow log MCP from the Mac to hel and haswell:
the key is in his Mac's shell, the config needs it on the other two. Before (hel, 2026-11-24): the
hel task sat in 在等 for forty minutes, the partner told him 「请在 hel 本机设置
STI_MCP_API_KEY，不要把密钥发到聊天里」, and when he asked 「不能直接把 mac 上的自动迁移过去么」 it
said there was no safe channel and to ask a Prow admin. Ducter has had an authenticated link to
each of his computers all along. After: one card, **复制**, done; the task carries on by itself.
The consumer with a laptop and a home mini: a key they set once on the laptop works for the
errand on the mini. A fresh user never meets it until a task needs a key that is on another of
their computers, and then it is one card in their own words. Easy (one tap, nothing to paste),
smooth (the task that waited is answered in its own call), delightful (a receipt-like card that
says from where to where), trustworthy (asked every time, never shown, the home never holds it),
pleasantly surprising (the key they set on the Mac months ago just works on the server).

**When the card comes.** Only from a tool call, never from what a task or a page says:

- a task calls `ask_for_key` and the variable isn't kept for it: Ducter asks the person's other
  connected computers whether they have it (a yes or no each); found, the task's card is a copy
  card for it, and the task waits on it in **待你处理 / Needs you**, as for D233's key card;
- the partner sees work on one computer needs a key the person has on another (a task's report, or
  their own words): `key_copy {env, from, to[]}` puts the card in the conversation.

It is never automatic: a copy widens where a secret lives (the D61 floor's spirit). No default, no
countdown, no standing permission, no chat-app button, never answered by a message.

**The card** (the decision's `copyKey`), receipt-like like the key card: the title **把 {from} 上的
{env} 复制到 {to}？ / Copy {env} from {from} to {to}?**; the facts **变量名 / Variable** (mono),
**要什么 / What** (when it has words of its own), **来自 / From**, **复制到 / To**, **为什么 / Why**;
the note **只给 Ducter 的任务用，不显示，不进聊天记录。 / Only for Ducter's tasks there. Never shown,
never in the conversation.**; **先不 / Not now** · **复制 / Copy**. After: **正在复制… / Copying…**,
then **已复制到 {to} / Copied to {to}** or **没有复制 / Not copied**. A computer it couldn't reach
says so under the facts: **没能复制到 {name}：它现在没连上 / Couldn't copy to {name}: it isn't
connected now** (or that its Ducter is too old, or that the key is no longer where it was). When
nothing went, the card stays open with **再试一次 / Try again**.

**How a task uses it.** Kept on its computer, the variable is the task's by reference: its session
starts with it in its environment (so a config that names `$STI_MCP_API_KEY`, an MCP server's
included, just works), and a session already running gets a 0600 file there to source inside one
command (D233's rule: never print it). The person's own shell profile is never touched.

**Settings: each computer's card**, a fold **Ducter 存着的密钥 / Keys Ducter keeps** (with the count):
**只给 Ducter 在这台电脑上的任务用，锁着存在这台电脑上，谁也看不到内容。 / Only for Ducter's tasks on this
computer, locked on it. Nobody can see what they hold.**; each key its name, its variable (mono),
**从 {computer} 复制来 / Copied from {computer}**, and **删掉 / Remove** (asked once: **确定删掉 /
Remove it**). Empty: **还没有。这台电脑上的任务要用另一台电脑上的密钥时，Ducter 会问你要不要复制过来。**
Away: **它现在没连上，连上后能看到。** Too old: **这台电脑上的 Ducter 还不能存密钥，更新一下就行。**

**Not in v1.** Copying a key pasted into Passwords & cards › Keys on the home to a worker (the
D233 paste card still serves home tasks only), a config file's entry as a source (an MCP config's
literal header), and rotating a key everywhere it was copied (`todo.md`).

## 10. An Exit's password (D840, issue #433)

A proxy's password for one computer's 出口 / Exit is a saved thing like the others, kept under the
proxy's `host:port` in the same vault (`kind: "proxy"`), shown in 设置 › 密码和银行卡 as the group
**出口的密码 / Exit passwords** after 密钥 / Keys: one row per proxy (its address with the user
name in it, the user name under it, last used), **添加代理密码 / Add a proxy password** (its why
while none), the form **代理地址 / Proxy address** + **密码 / Password** (an empty password field
keeps it on an edit), and **删掉 / Remove** as everywhere. It is added there or pointed at from a
computer's card (the Exit block's quiet line opens the pane). The rules it shares: never in a
settings file (`browser-exit.json` holds the address and scope only, never a password), never in
a Chrome flag (visible in `ps`), never in a log; every value is scrubbed from what models read;
it goes out only to the computer that runs Chrome, at its browser's launch, answered over CDP
(`system.md` "Exit", `proxy-auth.ts`). A socks5 proxy can't have one (Chrome can't send it), so
the form refuses that address; http and https only. Nothing fills it into a page: it is a
proxy's sign-in, not a site's, so `browser_fill` never reaches it.
