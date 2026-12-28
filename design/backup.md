# Backups

> 2026-12-28 · **Agreed by the author with all five defaults (D1212);** phase 1 is being built. Nothing here is in the product yet. Built and tested as a part of its
> own: the pieces (`packages/core/src/backup-pieces.ts`). Evidence, prices and measurements:
> [research/335](../research/335-off-site-backups.md). Restoring is the arrival of [box.md](box.md) and the
> switch-over of [move.md](move.md) §5a, not a second way in. Labels: **VERIFIED**, **DOCUMENTED**, **INFERRED**.

**Recommendation.** Every night Ducter sends what is new, in locked pieces, to one place the person chose: a folder (a disk,
a NAS, a folder that syncs) or their own bucket (Cloudflare R2 or another that speaks S3). One engine for both.
A made-up day costs 1 to 3 MB instead of a full copy, and the heavy home stays free on R2 for over four months (INFERRED).
**Its main cost:** the engine knows how the Log is stored, so a change to the `events` table is a change here too, and search is
made again when it comes back (about 80 s for 3 GB, INFERRED). **The alternative:** today's one file, weekly. It
is nearly built, and right for a few hundred MB; for the heavy home it is 5.5 GB up the line and on the disk each time.

## Who, what they feel, how it starts

- **The heavy developer.** Months of work and every Auto live on one server. *Before:* a script of their own that copies a
  live database, or nothing, and a small dread. *After:* 放心: it's in my bucket, nobody can read it there, and I know the time of
  the last one. They have a bucket, and paste four things once.
- **An ordinary person**, on a Mac or a NAS, who has never heard of a bucket. *Before:* they don't think of it until the laptop
  is lost, and then it's everything the partner knew of them. *After:* they chose a folder once. No account, no key, no word to learn.
- **A fresh user** meets nothing. There is nothing worth keeping yet, and an empty Ducter that talks of disaster is no welcome.

**How it starts.** One row in Settings › 在哪儿运行 / Where it runs, saying Off. The partner may offer it once, in a quiet moment,
after two weeks with real work in them; a no is a no. Zero concepts: the first question is *where*, and the first answer is a folder.

**The five:** easy, one choice and one passphrase; smooth, it works at night and Ducter never stutters; delightful, one calm row,
no dashboard; trustworthy, locked before it leaves and quiet only while it's true; a surprise, the new computer that says
**我回来了 / I'm back**.

## What the person sees

One row. No history, sizes or progress there. The web and phone screens are built with these words (`apps/web/src/i18n-backup.ts`
holds all of them, every reason included); the Mac's come from the same.

| Where | 中文 | English |
|---|---|---|
| The row, its value | **备份** · 没有开。开了以后，每天夜里存一份到你选的地方。 / 昨晚 3:12 / 正在传第一份 | **Backup** · Off. Turn it on, and I keep a copy every night in a place you choose. / Last night, 3:12 / Sending the first one |
| A place this computer has | its own name · 会同步到云端 / 移动硬盘 / 在你的网络里, the account when there are two | its own name · Syncs to the cloud / External disk / On your network |
| Opened, off | **备份放哪儿？** | **Where should backups go?** |
| A folder | **一个文件夹** · 移动硬盘、NAS，或会同步到云端的文件夹。 | **A folder** · An external disk, a NAS, or a folder that syncs to the cloud. |
| A bucket | **自己的云存储** · Cloudflare R2，或别的兼容 S3 的。 | **Your own cloud storage** · Cloudflare R2, or another that works like S3. |
| Over them | 每天夜里，我把新的内容锁好再送过去，放在那里谁也看不了。 | Every night I lock what's new and send it there. Nobody can read it. |
| Under them, and folded once it's on | **备份里有** · 我们的对话、每个任务的记录、设置、Auto，还有你存在我这里的密码和卡。 **备份里没有** · 你的代码仓库，还有没提交的改动。登录也不在里面，换了电脑要重新登录。 | **What's in a backup** · Our conversation, every task's record, settings, Autos, and the passwords and cards you keep with me. **What isn't** · Your code repositories, and changes you haven't committed. Sign-ins aren't either: on a new computer you sign in again. |
| A folder on this computer | 这个文件夹就在 {computer} 上。电脑丢了，备份也没了。 | This folder is on {computer} itself. If you lose the computer, you lose the backup too. |
| The bucket's fields | **地址** · **存储桶** · **Access Key ID** · **Secret Access Key** | **Address** · **Bucket** · **Access Key ID** · **Secret Access Key** |
| Its help | 在它那边建一把只能进这一个存储桶的钥匙，把这四样贴过来。 | Over there, make a key that opens this one bucket only. Then paste these four here. |
| Passphrase | **抄下这个口令** · 换新电脑时，要用它打开备份。 · **电脑和口令要是都丢了，谁也打不开，我也不行。** | **Write down this passphrase** · You'll need it to open the backup on a new computer. · **If the computer and the passphrase are both lost, nobody can open it, me included.** |
| Its button | **抄好了** | **I've written it down** |
| Opened, on | 每天夜里备份，只传新的。 · {place} · **上一次** {time} | Every night, only what's new. · {place} · **Last one** {time} |
| Its actions | **现在备份** · **换一个口令** · **换个地方** · **停止备份** | **Back up now** · **New passphrase** · **Change place** · **Stop backing up** |
| Under Stop | 已经在 {place} 的会留着。 | What's in {place} stays there. |
| Stopping, asked in the row under its title | 以后不再备份。已经在 {place} 的会留着。 | No more backups. What's in {place} stays there. |
| Seven days without one, said once by the partner | 已经 7 天没备份成了：{why}。 | I haven't managed a backup for 7 days: {why}. |
| {why} | 连不上 {place} · {place} 不认这把钥匙了 · {place} 满了 · 那块硬盘没接上 | I can't reach {place} · {place} no longer takes the key · {place} is full · the disk isn't plugged in |
| Another Ducter's | 这里放的是另一个 Ducter 的备份。换个地方，它的不会动。 | These are another Ducter's backups. Choose another place; I won't touch them. |

**When it speaks.** Never that a backup went well. Never at the first failure: a laptop shut for a weekend or a disk in a drawer is
life. Seven days with no backup while Ducter was running for some of each: once, in the conversation, with the one
thing to do. The row says the same until it works again. It isn't a card: nothing waits on it.

## Bringing it back

The arrival page's second choice, 把我的 Ducter 搬到这里 / Bring my Ducter here, already takes a backup file. It gains one line under the two
choices, **原来的电脑不在了，我有备份 / The old computer is gone, I have a backup**: the place, the passphrase, then **最近一份：{time} / The latest one: {time}** with **用更早的 / Use an earlier one** folded.

From there it's D1210 and D1211 as they are: the pieces are read into `<folder>.incoming` beside a Ducter that goes on running; every
piece, the numbers without a hole, the count and the last entry are checked; the one question is asked (will the other one
ever run again?); one rename lets it in. Search is made before that, not after. A place that is lost half way is asked again
for what is missing. The new one goes on backing up to the same place.

The date is shown because it is also the guard: a store that hides the newest backups can only offer an older, honest one, and the
person sees how old.

## What is in it

What a move carries (`NOT_CARRIED`, `move-state.ts`), by the same code, and no second list: the Log, media, evidence, partners,
settings, keys, saved sign-ins (opened, then locked again as a bundle does), devices, chat apps. **Not** code in repositories,
working copies, the agents' own sign-ins and session files, or browser profiles: some 50 GB on the heavy home, most of it
on GitHub or made again. **Work that is only in a working copy isn't in a backup**, and the screen says so where backups are turned on:
**你的代码仓库不在里面。/ Your code repositories aren't in it.** (Question 3.)

## How it works

```
key.json          the backup's own key, locked with the passphrase
p/<name>          a piece: a stretch of the Log, or up to 8 MB of a file
m/<number>-<who>  one backup: the pieces it is made of. Written last
```

- **The Log, cut by number.** Events never change and have no holes, so a stretch of about 8 MB is sent once. Only the
  last, unfinished one is sent again each night. Search tables and indexes (two thirds of the file) aren't sent.
  Every other table goes in a small copy, read in the same moment as the Log's last number. What is left out is a
  list of names, so a table added next year goes along by itself.
- **Files, by content.** Unchanged by size and time: not even read. The same bytes twice: sent once.
- **Names are keyed hashes and contents are sealed together with their names** (HMAC-SHA256, AES-256-GCM, zstd before). A piece that was
  changed, or given in place of another, doesn't open.
- **A night:** list what is there, send what is missing, write the backup last. Killed or cut off anywhere, the next try
  finds the pieces and goes on. No multipart, no lock, nothing remembered here that matters.
- **The folder is the same store**, written to a temporary name and renamed.

**Where it runs.** A process of its own (as a move is), only while this folder is the home (`moveStand`). Short reads of 200 rows,
none that holds the Log back; a quarter of the time working, the rest asleep; at night, in quiet hours, or at the
next quiet hour the computer is awake. Measured: Ducter's longest pause stayed under 10 ms, against 1.6 s for a copy inside it (VERIFIED,
1 GB, made up).

**Two writers.** No lease and no lock. A backup holds its last entry's number and hash; if that entry isn't in this Log, the backups
aren't its past, and it writes nothing and says so. A moved Ducter goes on by itself, since its Log holds the last backup. The old
one's stand-in isn't a home and never writes. One started from an older backup says which one it goes on from. Two that race write two names: nothing is
overwritten, and no store's special feature is needed.

**Keeping.** The newest of each of 7 days, 4 weeks and 6 months. Each costs only what changed. Clearing reads every list first, deletes old
lists, then pieces none names, and only pieces over 7 days old. If one list can't be read, it deletes nothing.

**Forgetting.** What the person has Ducter forget (`forgetIn`) must leave the backups too. The row's number is noted in the same step;
the next night sends its stretch again, writes the kept lists anew with it, and deletes the old piece. Until
that night the backups still have it, and with backups on, the place that offers forgetting says so. Not built: the pieces send the
stretch again, the rest is phase 1.

### Keys

- **The backup's own key** is random and stays on the home, readable by its user only. The passphrase only opens the copy of it in
  `key.json`. So nightly backups never ask for it, and **a person who lost it makes a new one while Ducter still runs**, with nothing sent again.
  With the computer gone and the passphrase gone, nobody can open it. That is said plainly, once.
- A new passphrase doesn't lock out someone who has the old one *and* an old `key.json`. After a real leak: a new place, a new key.
- **The bucket's key** lives in `keys.env` like every key (D102): not shown again, never given to a task or a model, never in a log.
- **What the store's owner learns:** when backups happen, how many pieces and how large. Not names, kinds, words, or whether a file they know is in it.
- **Someone who takes over the home** has its keys and can delete backups. What helps is the store's own: on R2 a bucket lock on `p/` and
  `m/` for 90 days, which Ducter's key can't lift. Clearing takes "locked" for "later". It protects pieces for 90 days from when they were sent,
  not old ones still in use; a lock for good does, at the price of never clearing. Offered in the user docs, not on screen.

### The store

Four verbs (put, get, list, delete) and two of them: a folder, and S3 with a small signed client of our own (42 lines in the trial).

**Why not OpenDAL now** (the author's idea, judged in research/335 §1): it's healthy, and would bring WebDAV and the drives; it adds 21 to 95 MB
and a native module on every platform to a program of about 90, for a protocol that takes 40 lines. Bun's own S3 client can't be told to give up on a store that never
answers, and can't say why one refused. When someone needs a store that neither a folder nor S3 reaches, OpenDAL can be the third one
behind the same four verbs.

## When things go wrong

| What | What happens |
|---|---|
| Killed, asleep, the line drops | Pieces sent stay; tried again in the same night, then the next. No half backup can be seen |
| The store is slow or says wait | Each request ends after 2 minutes; growing waits; then the next night |
| The key is refused, the place is full, the disk isn't there | Tried each night; the partner says it once after 7 days |
| Settings change while it reads | The new one is in the next backup. Chat cursors can be some seconds apart from the Log, as in a bundle today |
| A piece is damaged or missing there | Noticed on the way back, never let in; an earlier backup is offered. A missing one is sent again the next night |
| Damaged there, and nobody looks | Phase 2: each night a few old pieces are read back, all of them in a season |
| The store offers an old backup as the newest | The date is on the screen |
| Two Ducters on one place | The second writes nothing and says so |
| This disk is full | Nothing large is written here |
| A newer Ducter made it | The list has a version; an older one asks for an update and opens nothing |
| The clock is wrong | Backups are ordered by number; clearing counts by their dates, and never takes the newest |

## One system, not two

- **存一份 / Save a copy is this**, with a folder. `box.md`'s weekly full file is dropped.
- **The one-file bundle stays for what it is good at**: what a move sends, and a file to carry by hand (`ducter move --bundle`).
- One list of what goes along, one check, one arrival. The engine gets its files from the bundle's own collecting.

## Phases

1. **The engine and both stores, nightly**, the row and its page (Mac, web, phone), the passphrase, from a backup on the arrival page, the one word
   after 7 days, `ducter backup` (now, status) for a server. Forgetting reaches the backups. Clearing is on. Proof: two real processes killed at every step, as D1210;
   Windows and Linux; then the author's own R2 bucket and one real restore, before anyone is told to rely on it.
2. **Read back a few old pieces each night.** The passphrase kept in the phone's own keychain or 1Password. The partner's offer.
3. **On request:** unsaved work in working copies; a third store (OpenDAL).

Not planned: continuous copying. A night is the most that can be lost, and what an agent did is mostly in GitHub too.

## Agreed 2026-12-28 (each default)

1. **A folder and a bucket both in the first version?** One engine, so the second is small. *Default: both, the folder first on screen.*
2. **Every night, keeping 7 days, 4 weeks, 6 months?** *Default: yes, no setting for it.*
3. **"All data": is what a move carries enough?** Code and unsaved work in working copies stay out. *Default: yes, said on screen; unsaved work later.*
4. **A passphrase made by Ducter, shown once, and a new one any time while Ducter runs?** Lost with the computer, nothing opens it. *Default: yes.*
5. **Our own small S3 client now, OpenDAL when a store needs it?** *Default: yes.*
6. **Personal cloud drives** (Google Drive, Dropbox and the like), asked for by the author the same day. Phase 1: a drive whose app already keeps a
   folder on this computer is offered by its own name, as a folder. Signing in to a drive directly, for a server without such an app: research/336 first.
