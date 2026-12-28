# Backups

> 2026-12-28 · **Agreed by the author with all five defaults, and the drives decided (D1212).** Phase 1's engine, doors and command line are built and
> tested on made-up data ("As built" below); its screens for the web, the phone and the Mac app too. Not yet tried on a real bucket, drive, NAS, Windows or a real home. Evidence, prices and
> measurements: [research/335](../research/335-off-site-backups.md), and for the drives [research/336](../research/336-backups-to-personal-drives.md). Restoring is the arrival of [box.md](box.md) and the
> switch-over of [move.md](move.md) §5a, not a second way in. Labels: **VERIFIED**, **DOCUMENTED**, **INFERRED**.

**Recommendation.** Every night Ducter sends what is new, in locked pieces, to one place the person chose: a folder (a disk,
a NAS, a folder that syncs) or their own bucket (Cloudflare R2 or another that speaks S3). One engine for both.
A made-up day costs 1 to 3 MB instead of a full copy, and the heavy home stays free on R2 for over four months (INFERRED).
**Its main cost:** the engine knows how the Log is stored, so a change to the `events` table is a change here too, and search is
made again when it comes back (about 90 s for a file of 3.4 GB, VERIFIED on made-up words). **The alternative:** today's one file, weekly. It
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

One row. No history, sizes or progress there. The web, the phone and the Mac app are built with these words (`apps/web/src/i18n-backup.ts`
holds all of them, every reason included; `apps/desktop/internal/i18n/backup.go` is held equal to it).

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
| Asked before a new passphrase, and over the new one | 以后所有备份都用新的打开。你抄好之前，旧的还能用。 | The new one will open every backup. Until you've written it down, the old one still does. |
| Under the question, for a leak | 旧口令被别人知道了，换一个不够：用「换个地方」，再选「换一个新口令」。 | If someone else knows the old one, this isn't enough: use Change place, with a new passphrase. |
| A switch under the places when one is changed, off by itself | **换一个新口令** · 有别人知道旧口令时才用换。会从头传一遍。 | **With a new passphrase** · Worth it if someone else knows the old one. Everything is sent again. |
| The new place's own passphrase | **抄下新的口令** · {place} 可以用了，它有自己的新口令。抄好以后，备份就放到那里。在那之前，备份还是放在 {was}。 · 原来那里的，还是用旧口令打开。旧口令被别人知道了，就把原来那里的删掉。 · **不放这里了** | **Write down the new passphrase** · {place} works, and has a new passphrase of its own. Once you've written it down, backups go there. Until then, backups stay in {was}. · What's in the old place still opens with the old passphrase. If someone else knows it, delete what's there. · **Not this place** |
| Written down, of one that nobody was shown | 这个口令还没给你看过 · 换一个新的，就会显示出来，你再抄。 | You haven't been shown this one yet · Make a new one. It's shown here, and you write it down. |
| Didn't read back right last time, a quiet line | 有 {n} 样上次读回来不对 · 可能只是还没传到 {place}。每天夜里我会再看一次。 | {n} things didn't read back right last time · They may still be on their way to {place}. I look again every night. |
| After the partner says it has forgotten the agents' records, where backups work | 备份里的，今晚也会去掉。 A drive adds: 网盘自己还会把删掉的文件留一阵。 | Tonight it leaves the backups too. A drive adds: The cloud drive itself keeps deleted files a while longer. |
| Several folders the passphrase opens | 这个口令能打开这里的 {n} 处备份。要哪一处的？ Each by its computer, its last one, and the folder where one computer has two | This passphrase opens {n} sets of backups here. Which one? |
| What a move couldn't bring | 有 {n} 个文件没能一起过来 · 还在原来的电脑上。其余的都过来了，也都核对过了。 | {n} files couldn't come along · Still on the old computer. Everything else is here, and checked. |
| Under a drive's card | 已放进 {computer} 上的 {place} 文件夹，由 {place} 自己传上去。（第一份还没好时：会放进…） | It's in the {place} folder on {computer}. {place}'s own app sends it up from there. (Before the first one is made: It goes into…) |
| A region, asked only when the store wants one and doesn't say which | **区域** · 存储桶 {bucket} 在另一个区域。它没说是哪一个。在它那边的页面上能看到，填在这里。 | **Region** · The bucket {bucket} is in another region. It doesn't say which. Your provider's page shows it: enter it here. |
| A file here it can't read: a quiet line, never a failure | 有 {n} 样没能备份 · 我在 {computer} 上读不了，备份里没有，或者还是以前的样子。能读了，下一份就有。 | {n} things couldn't be backed up · I can't read them on {computer}, so the backup has them as they were before, or not at all. Once I can, the next one has them. |
| Files lost for good: said like a loss | 旧的备份里少了 {n} 个文件 · 它们在 {place} 里坏了，{computer} 上也已经没有了。其余的都好。再有坏的，就换个地方放。 | Older backups are missing {n} files · They went bad in {place} and are no longer on {computer} either. Everything else is fine. If more goes bad, choose another place. |
| Backups that are gone, or not whole, for good | 有 {n} 份旧的备份回不来，或者回不全 · 它们已经不在 {place}，或者在那里坏了一部分，补不回来。其余的都好。 | {n} older backups are gone or not whole · They are no longer in {place}, or something in them went bad there, and can't be made again. The others are fine. |
| Something forgotten of the agents' records that can't be deleted there | 让我忘掉的 AI 记录内容，还留在旧的备份里 · and what to look at: a lock and the key's rights on a bucket, locked files elsewhere | What you had me forget of your agents' records is still in older backups |
| Which ones, behind one tap | **看看是哪些** · the first few names or dates, 还有 {n} 样 | **See which** · and {n} more |
| The row, after a real loss only | 昨晚 3:12 · 有旧备份坏了 | Last night, 3:12 · Some older ones are damaged |
| Under Stop | 已经在 {place} 的会留着。 | What's in {place} stays there. |
| Stopping, asked in the row under its title | 以后不再备份。已经在 {place} 的会留着。 | No more backups. What's in {place} stays there. |
| Seven days without one, said once by the partner | 已经 7 天没备份成了：{why}。 | I haven't managed a backup for 7 days: {why}. |
| {why} | 连不上 {place} · 找不到 {place} · 那块硬盘没接上 · {place} 不认这把钥匙了 · {place} 这个存储桶不在了 · {place} 满了 · 这台电脑的时间不对，{place} 不收 · 这台电脑不让我进 {place} · {place} 里现在是另一个 Ducter 的备份 · {place} 里有更新版本的 Ducter 做的备份，要先更新 · 这台电脑的硬盘满了 · 备份时出了错 | I can't reach {place} · I can't find {place} · the disk isn't plugged in · {place} no longer takes the key · the bucket {place} isn't there any more · {place} is full · this computer's clock is wrong, so {place} refuses it · this computer doesn't let me into {place} · {place} now holds another Ducter's backups · {place} has backups made by a newer Ducter, so this one has to be updated first · this computer's disk is full · something went wrong while making it |
| Another Ducter's, when choosing and when found in the night | 这里放的是另一个 Ducter 的备份 · 它的不会动。我可以在旁边另开一个文件夹。 · **放在旁边** | These are another Ducter's backups · I won't touch them. I can keep mine next to them, in a folder of my own. · **Keep mine next to them** |
| Where something is forgotten, with backups on | 备份里的今晚也会去掉。网盘自己还会把删掉的文件留一阵。 | Tonight it leaves the backups too. A cloud drive keeps deleted files for a while longer. |

**When it speaks.** Never that a backup went well. Never at the first failure: a laptop shut for a weekend or a disk in a drawer is
life. Seven days with no backup while Ducter was running for some of each: once, in the conversation, with the one
thing to do. The row says the same until it works again. It isn't a card: nothing waits on it.

## Bringing it back

The arrival page's second choice, 把我的 Ducter 搬到这里 / Bring my Ducter here, already takes a backup file. It gains one line under the two
choices, **原来的电脑不在了，我有备份 / The old computer is gone, I have a backup**: the place, the passphrase, then **最近一份：{time} / The latest one: {time}** with **用更早的 / Use an earlier one** folded.
What is missing is said before anything is chosen and again after: **少 {n} 个文件 / {n} files missing** beside its size; a newer one that can't be read
(**有一份更新的，但读不出来 / There's a newer one, but it can't be read**, about when, and for a drive to let it finish downloading), under which the first one is **读得出来的最近一份 / The
latest that can be read**; and with the one question, **有 {n} 个文件没能带回来 / {n} files couldn't be brought back**, by name on demand.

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
key-copy.json     the same again: without it nothing here opens
p/<name>          a piece: a stretch of the Log, or up to 8 MB of a file
m/<number>-<who>  one backup: the pieces it is made of. Written last
README.txt        for whoever tidies up: what this folder is, in both languages
```

All of it in one folder of our own name, `Ducter Backup` (`ducter-backup/` in a bucket). Nothing beside it is read or written. Next to another
Ducter's it is `Ducter Backup 2`, and on the way back the passphrase finds its own. A folder is ours by what is in it (a key file, or lists in `m/`), so a renamed one still is; a bucket's folders are listed, never counted up to the first that is free.

- **The Log, cut by number.** Events never change and have no holes, so a stretch of about 8 MB is sent once. Only the
  last, unfinished one is sent again each night. Search tables and indexes (two thirds of the file) aren't sent.
  Every other table goes in a small copy, read in the same moment as the Log's last number. What is left out is a
  list of names, so a table added next year goes along by itself.
- **Files, by content.** Unchanged by size and time: not even read. The same bytes twice: sent once. Each is read through one open file and looked at again after; changed meanwhile, it is read once more. Unchanged
  means the same size, time, change time and inode.
- **Links and leftovers.** A link at the top of the home is followed (media on a larger disk), unless it leads back around the home. Any other link is named in *couldn't be backed up*. Left out without a
  word is only what nobody made: `.DS_Store`, a half-written file of ours, and `node_modules` beside a `package.json`. A move carries the same and says the same. A home that can't be listed is a failed
  night, never an empty one.
- **Names are keyed hashes and contents are sealed together with their names** (HMAC-SHA256, AES-256-GCM, zstd before). A piece that was
  changed, or given in place of another, doesn't open.
- **A night:** list what is there, send what is missing, write the backup last. Killed or cut off anywhere, the next try
  finds the pieces and goes on. No multipart, and no lock in the place.
- **The folder is the same store**, written to a temporary name and renamed. A store never shows a piece that isn't whole: a rule for every store to come.

**Where it runs.** A process of its own (as a move is), only while this folder is the home (`moveStand`). Short reads of 200 rows,
none that holds the Log back; a quarter of the time working, the rest asleep; at night, in quiet hours, or at the
next quiet hour the computer is awake. Measured: Ducter's longest pause stayed under 10 ms, against 1.6 s for a copy inside it (VERIFIED,
1 GB, made up).

**The place is the truth.** What is kept here of a place (its lists, when each piece was read back) is a shortcut that can go at any time, and never
a reason to delete. A list kept here counts only while the place gives the same size and time for it, and only one that opened is kept. The place's own listing
can be late: names known from here are asked for one by one, and a new backup looks for a free name before it takes one, so nothing is written over.

**"Backed up" means it could come back.** After a night the place is asked again: every piece sent is seen there and the list reads back the same, else the night failed. A list holds each piece's sealed size; one that is missing or another size is sent again the same night. Every night some
of what is there is read back, what was read longest ago first and the Log's stretches before files, so that **everything is read within 25 days** (the page says a month). A bad piece
is made again from here when the same bytes still exist; a stretch of the Log also from the same entries as they are now. If not, the page says from the first night that it is looked at again, and only on the third
day that it is lost. **Those days are needed:** a drive that is still fetching, or a listing that is late, looks the same as a loss for a night or two, and "your backups are damaged" said wrongly is worse than said two days later.
A piece that is there and damaged then goes with its file. **A bad stretch of the Log costs that stretch, not the backup:** another night's piece of the same entries stands in, and failing that the restore goes on, holds the numbers with empty entries (`missing`) and says how many and from when to when. Only a backup of which nothing of the Log opens goes. **No second copy of the stretches:** in the same place it
shares most causes of a loss, doubles the Log's share (some 1.2 MB a day more on the heavy home, INFERRED) and is one more place to forget in; what it would save is one stretch, when it rots and the computer is lost before it was read back. One that only *isn't there* costs nothing yet (next paragraph). A file here that can't be read is left out, noted in the list and said; it stops nothing.

**Out of sight isn't gone.** A restored Ducter, or one on a drive, may see a place that shows less than it holds. So unnamed pieces are deleted, and what is missing is given up, only when for 30 days and at least 7 nights nothing
this Ducter knew to be there has gone from sight but by its own hand (`isSure`, `backup-pieces.ts`). Each thing that newly goes from sight starts the count again, and from one look to the next at most 5 days count: a clock that jumps isn't time. Only a place it made itself, empty, is known from the start; a drive's folder never is.
Until then a place costs a little more room and nothing is lost. What forgetting replaced goes at once all the same; a list that shows up later and still names it takes what it became.

**Two writers.** No lease and no lock. A backup holds its last entry's number and hash. Ducter goes on from the newest one whose last entry is in its own Log, so after a power cut
or with an older copy of its home its own backups stay its own, and the newer ones stay beside. Only a backup that **another writer made since this Ducter began there**, and that isn't
its past, means that two are at it: then it writes nothing and says so, on choosing the folder too. A moved Ducter goes on by itself, and every arrival writes under a name of its own (`backup-writer.ts`), so two computers that took one bundle see each other. A home that finds a backup under its own name which it neither made nor went through (put back from an older copy, or its folder copied and both run) takes a new name too: from the next night on the other is told apart, and only one goes on. A home put back from an older copy twice can't tell its own later name from another's: it stops and says so, and the person's "next to them" goes on. Two that race write two names: nothing is overwritten,
and no store's special feature is needed.

**Keeping.** The newest of each of 7 days, 4 weeks and 6 months. Each costs only what changed. Only names of our exact form are ours; anything else in the folder is neither counted, read nor deleted, and
links aren't followed. Clearing deletes old lists, then pieces none names that are over 7 days old, once the place is known (above). While a list can't be read it deletes nothing; seen so on three days, that list goes. After a restore
from an older backup the newest one of the way not taken stays 28 days, for a change of mind.

**Forgetting.** What goes through `forgetIn` leaves the backups too. That is one thing only: what Ducter said from the AI agents' records, forgotten by turning off *Read what they keep* (also *Stop looking*) or by *Leave this folder out*. Forget on a memory hides its line and tells Mem;
the Log keeps the words and so do the backups (`todo.md`), and the user page says so. The row's number is noted in the same step;
the next night sends its stretch again, writes the kept lists anew with it, and deletes the old piece; the night after goes through it once more, for what a late listing hid. Until
that night the backups still have it. Something damaged there can hold it up for up to three more nights with a backup; longer than that, it is said. A bucket's own lock keeps it until the lock ends. **A place that isn't used any more
keeps what it had.** A drive keeps deleted files for weeks after (Dropbox up to 30 days, 坚果云 its old versions 1 to 3 months). With backups on, the
place that offers forgetting says the first and the last.

### Keys

- **The backup's own key** is random and stays on the home, readable by its user only. The passphrase only opens the copy of it in
  `key.json`. So nightly backups never ask for it, and **a person who lost it makes a new one while Ducter still runs**, with nothing sent again.
  With the computer gone and the passphrase gone, nobody can open it. That is said plainly, once.
- **Changing the passphrase keeps both until the new one is written down.** `key.json` holds a list of locks. A change writes both locks, on this disk first; only *I've written it down* makes the new one the
  only one here, and that moment or the next night takes the old one out of the place. So whatever is cut off, and whosever answer is lost, the passphrase the person last confirmed opens everything. The other way,
  keeping only the old one until then, would show a passphrase that opens nothing yet. The price: the old one goes on opening until the new one is confirmed. `ducter backup` says an unconfirmed one and ends
  with 1. A change back to an earlier place puts the current one beside what opened it then, so one that fails half way took nothing away; the first backup there takes the older out. Every writer of the file takes one lock (`overKeys`), and what a night puts there is what holds then, not when it began. An older copy of the home never puts an older passphrase back.
- **What a new passphrase does:** the old one opens nothing with the `key.json` that is there now. Someone who has the old one *and* an older copy of `key.json` or `key-copy.json` (their own, or a drive's or bucket's version
  history) can open everything there, later backups too, as long as they can read the place. So the words are "no longer in use", never "locked out".
- **After a real leak: a new place with a new key** (`use` with `fresh`; `ducter backup to <place> --new-passphrase`). By choice, not always: most people change place because a disk is full, and a second passphrase to look after is
  a real cost, while the same key in a new place is only a risk once somebody has the old one. The new place gets a key and passphrase of its own, is proven readable with it, and **waits** (`backup-next.json`): backups go on to the old
  place until the passphrase is written down. Then everything is sent again. What the person writes down is that one passphrase; the old place still opens with the old one, so they keep it as long as they keep
  that folder, or delete the folder. The old place chosen again later counts as another Ducter's.
- A key file that isn't whole has a checksum that says so. It is called damaged, never a wrong passphrase, and either of the two files is enough.
- The key is synced to this disk before anything in the place is locked with it.
- **The bucket's key** lives in `keys.env` like every key (D102): not shown again, never given to a task or a model, never in a log.
- **What the store's owner learns:** when backups happen, how many pieces and how large. Not names, kinds, words, or whether a file they know is in it.
- **Someone who takes over the home** has its keys and can delete backups. What helps is the store's own: on R2 a bucket lock on `p/` and
  `m/` for 90 days, which Ducter's key can't lift. Clearing takes "locked" for "later". It protects pieces for 90 days from when they were sent,
  not old ones still in use; a lock for good does, at the price of never clearing. A piece that went bad under a lock can't be written over: the same bytes go under another name beside it (`Shelf.keep`), and the nights go on. Offered in the user docs, not on screen.

### The places

**A drive is a folder its own app keeps here**, offered by its name, so nobody picks a path (`backup-places.ts`). On a Mac `~/Library/CloudStorage` and iCloud Drive; the older folders in the home;
on Windows what OneDrive and Dropbox say themselves, and Google Drive's letter; on Linux Dropbox's own file. Then disks and NAS that are mounted now. In a container,
whatever was mounted beside `/data`. Two accounts of one drive show whose they are.

- **The app may take the content out of this computer** ("optimise storage"). A night needs names, the lists kept here, and the few pieces it reads back: about a 25th of the whole, which the drive then
  fetches. Restoring needs all of the content; the store asks the drive for a stand-in's (`.icloud`) and waits two minutes for each.
- **The Mac asks its own question** before a program may use those folders, disks and NAS (INFERRED for the exact cases). It is asked only when the person has pressed the place, by Ducter's own
  process, and shown on the screen of the Mac Ducter runs on. After 4 s of waiting the page says to look there; after 3 minutes it says the Mac doesn't let Ducter in.
- **Signing in to a drive** (research/336, decided by the author): after phase 1 comes **WebDAV** with a small client of our own (坚果云 / Nutstore, Nextcloud, Koofr,
  another address), each piece sent under a temporary name and then renamed. **Dropbox** waits for the first person who asks. **Google Drive and OneDrive never by our sign-in**: both
  providers' terms for programs stand against backups. They are reached through their app's folder, or a NAS that syncs on, and the user page says so.

### The store

Four verbs (put, get, list, delete) and two of them: a folder, and S3 with a small signed client of our own (`backup-store.ts`). WebDAV is the third behind the same four.

**Why not OpenDAL** (the author's idea, judged in research/335 §1 and research/336 §2): it's healthy, and would bring WebDAV and the drives; it adds 21 to 95 MB
and a native module on every platform to a program of about 90, for a protocol that takes 40 lines. Bun's own S3 client can't be told to give up on a store that never
answers, and can't say why one refused. For the drives, what is missing is the sign-in and the providers' yes, which it doesn't bring. **It becomes the better choice** when a fourth or
fifth kind of store is really asked for that is neither WebDAV nor S3 and whose rules allow it, when its package gives each service apart in a few MB on Windows too, or when two real WebDAV servers in a row
work with it and not with ours.

## When things go wrong

| What | What happens |
|---|---|
| Killed, asleep, the line drops | Pieces sent stay; tried again in the same night, then the next. No half backup can be seen |
| The store is slow or says wait | A request ends when nothing has moved for a minute, with more time for a large piece on the way up; growing waits; then the next night |
| The job says nothing any more | Stopped after 20 minutes without a word while the computer was awake (sleep doesn't count), and that is a failure like any other |
| It dies without a word, or this disk is full | A failure all the same, kept in memory too: on the page, waited after, said after 7 days |
| The key is refused, the place is full, the disk isn't there | Tried each night; the partner says it once after 7 days |
| Settings change while it reads | The new one is in the next backup. Chat cursors can be some seconds apart from the Log, as in a bundle today |
| A piece is damaged or missing there | Missing or of another size: sent again the next night. The same size and wrong inside: found within 25 days, and made again from here |
| It is no longer here either | After three days: a file is taken out of the backups that had it; a backup that can't come back without it goes. Both are said (`flaws`) |
| Bringing back, and something is bad | Everything else comes back, and what didn't is said: files by number, a stretch of the Log by its entries and dates |
| The newest one can't be read | The page offers the next one and says that a newer one exists |
| A file here can't be read | Left out, or as it last was; on the page at once, said by the partner after 7 days. A folder that can't be opened the same |
| The store offers an old backup as the newest | The date is on the screen |
| The store says yes and keeps nothing, answers with nothing or a sign-in page, or cuts a list short | No answer that isn't a whole listing counts as one, and what was sent is looked for: the night failed, like any other |
| Somebody deletes older backups there | Said after three days, like a loss |
| A job that is stuck holds this home | With the last backup over 36 hours old that is a failure, said after 7 days |
| Most files are gone here from one night to the next | Said once: older backups still have them |
| A passphrase that was never written down | Said once after 7 days |
| Two Ducters on one place | The second writes nothing and says so; choosing that folder says it too |
| Two taps, or the command line and the page at once, on the way back | One lock beside the new home; the second is told that one is on its way |
| This disk is full | Nothing large is written here |
| A newer Ducter made it | A list has a version of its own: with a newer one there, a night writes nothing and says so. On the way back the home's own version counts too: that folder is not opened, others are offered, and the page asks for an update. A night doesn't look at the home's version, and the key files have none |
| A new passphrase, or a new key, is cut off | The one before opens everything; the page and `ducter backup` say that the new one isn't written down |
| One passphrase opens several folders | All are offered, each with its computer's name; one that is named is the one |
| A name this system can't hold, or two that are one here | That file is left out and said, everything else comes back; the same for a saved sign-in the keychain won't take. (A move stops at a keychain that says no: its other computer is still there) |
| Something was already let in here and hasn't started | It is left as it is, and that is said |
| The bucket is in another region | The region the store names is used, also in the address; only when it names none, `region` |
| The clock is wrong | Backups are ordered by number; clearing counts by their dates, never takes the newest, and thins the ones dated after now by themselves, so neither side pushes the other out |

## As built (phase 1)

| Part | Where |
|---|---|
| Pieces, lists, clearing, forgetting | `backup-pieces.ts`; what was forgotten: the Log's own table `forgotten` |
| Folder and bucket | `backup-store.ts` |
| Places by name | `backup-places.ts` |
| A night, setting up, the passphrase | `backup-home.ts`; files `backup.json`, `backup.key`, `backup-status.json` (they move along), `backup-next.json` and `backup-work/` (they don't) |
| Whole made-up lives at random | `packages/core/test/backup-life.ts`, `scripts/backup-lives.sh` |
| Bringing back | `backup-back.ts`, ending as a bundle does (`finishReceived`, `move-bundle.ts`) |
| Its own process | `backup-job.ts`: `ducter backup job`, what to do on stdin with its secrets, how it goes on stdout. It ends when the Ducter that started it does |
| The door and the nights | `backup-door.ts` (`/backup`), `move-door.ts` (`/move`: looking, found) |
| The terminal | `packages/cli/src/backup-cmd.ts` |
| The screens, web and phone (the Mac's: `views/backup*.go`, `views/mv_backup.go`) | `backup-settings.tsx` (Settings › Your devices), `move.tsx` (from a backup), `backup-places.tsx`, the words in `i18n-backup.ts` |

Decided while building:

- **When.** In quiet hours, or 1:00 to 6:00 when the person has none; 36 hours without one and it is any hour. The first starts as soon as the place is set. A try that failed waits 30
  minutes, then twice as long each time, up to 6 hours. A move stops it, and it goes on after.
- **Seven days** are days with a try that failed, so a computer that was off for a month doesn't complain. Said once for each time it stops working, in a quiet moment.
- **The passphrase is shown only to the device that asked.** Another one, or Ducter started over before "I've written it down", sees that one is waiting and can have a new one made. Any device can then say that it is written down, but not of a passphrase that a kill kept from everybody.
- **Another place keeps the passphrase**, unless a new one is asked for (Keys); so does stopping and starting again in the same place. A person should have one to look after.
- **Forgetting reads the old piece, not our Log.** So backups of a branch that was given up lose the row too.
- **A day keeps its last backup only.** Ten presses of Back up now are one.
- **Changes to the key or the place are said once by the partner**, so nobody else can make them unseen: "Your backups have a new passphrase…", "Your backups go to {place} now…". Never with the passphrase.
- **`beside` always begins a folder of its own.** The same bucket with a new key is a change of key.
- **What to sign in to again** is asked once a week, not each night: starting every agent's program took 20 s, the rest of an empty night under half a second.
- **The bucket's key and the passphrase** go to the process by stdin, so they are in no argument, no environment and no log. No Auto's script gets a `DUCTER_` key, whatever its file names.

Measured (VERIFIED, 2026-12-28, made up, on an M-series Mac: 250,000 entries and 28 MB of files; to a folder): the first 122 MB in 8 s at a quarter of the time; a night with nothing new sends 7 KB and reads 5 MB
back in 0.1 s; 1,000 new entries 0.6 MB; one forgotten entry 2.6 MB in 0.9 s; after 37 days off, everything read back at once, 123 MB in 1.4 s; back in 102 s, nearly all of it search. Reading back costs a bucket about 150 MB and some 250 requests a month for such a
home. Before the reading back, on 251,000 entries and 52 MB of files, Ducter's own answers during a first backup took 0.3 ms in the middle and 21 ms at worst, no worse than without; not measured again, as it runs in the same process apart.

**Proof.** Two kinds, beside the ordinary tests.
- `packages/cli/test/backup-switch.test.ts`: a real process killed before each thing it asks of the place, while setting up, in a first night, in a night that forgets and clears, with a new passphrase, with a new key at a new place, and in a
  restore. After each kill every backup that is offered comes back whole, and the next try finishes. Also a running Ducter killed in its night, a disk pulled out, two Ducters setting up in one place at once,
  and a lost one started elsewhere from the command line.
- **Whole lives, at random from a seed** (`backup-life.ts`): sixty nights and more of words said and forgotten, files, new passphrases, places changed, moves, restores, a second Ducter, power cuts, older copies of the home, and a
  place that is killed, cut short, late, full, or changes what it holds. After every night six things must hold: every backup offered is that night's, minus what was forgotten; what can't come back is known in 30 days; nothing of anybody else's and no good
  backup is deleted; forgotten words are gone or it is said; every job ends in an outcome; the passphrase the person last wrote down opens the place. A failure prints its seed and the fewest steps that repeat it. The engine it was first run on had been reviewed twice, and it still found six
  ways to go wrong (each now a test of its own). Eight known bugs put back in, one at a time, are each found within a minute.
  A second outside review then found what these lives never did: a person who keeps the old passphrase, links, a listing that lacks older backups for days, two folders of one passphrase, a copy already let in. They do now, and four of
  those bugs put back are found by seeds 1 to 12. Extended so, they found one more: forgetting, while older backups are out of sight, could leave one of them without a stretch.

**The Mac app** says the web's words (`i18n/backup.go`, held equal by `words.test.ts`) on its own controls, with three differences. *Another folder* opens the system's folder panel when Ducter runs on this
very Mac, so a folder's trouble stands over the places, not under a typed path; for any other computer the path is typed, and this Mac's folders are never offered. On a new Mac, *I have a backup* starts its
Ducter first, which then says which places there are. Walked end to end against real homes on scratch folders (`TestBackupLive`, `TestBackupLiveFlaws`), as the web was: a folder, a night, a new
passphrase, a file that can't be read, a piece and a file gone for good, a newest backup that can't be read, and back on a new home.

**Not tried:** a real bucket (R2, B2, Aliyun, Tencent), a real drive's folder and its evictions, a real NAS, the Mac's own question, Windows, a disk that is really full (its error is made up in the tests), a real sleep, a real home.

## One system, not two

- **存一份 / Save a copy is this**, with a folder. `box.md`'s weekly full file is dropped.
- **The one-file bundle stays for what it is good at**: what a move sends, and a file to carry by hand (`ducter move --bundle`).
- One list of what goes along, one check, one arrival. The engine gets its files from the bundle's own collecting.

## Phases

1. **The engine and both stores, nightly**, the row and its page (Mac, web, phone), the passphrase, from a backup on the arrival page, the one word
   after 7 days, `ducter backup` (now, status) for a server. Forgetting reaches the backups. Clearing is on. Proof: two real processes killed at every step, as D1210;
   Windows and Linux; then the author's own R2 bucket and one real restore, before anyone is told to rely on it.
2. The passphrase kept in the phone's own keychain or 1Password. The partner's offer.
3. **WebDAV**, by our own client; then Dropbox when somebody asks.
4. **On request:** unsaved work in working copies.

Not planned: continuous copying. A night is the most that can be lost, and what an agent did is mostly in GitHub too.

## Agreed 2026-12-28 (each default)

1. **A folder and a bucket both in the first version?** One engine, so the second is small. *Default: both, the folder first on screen.*
2. **Every night, keeping 7 days, 4 weeks, 6 months?** *Default: yes, no setting for it.*
3. **"All data": is what a move carries enough?** Code and unsaved work in working copies stay out. *Default: yes, said on screen; unsaved work later.*
4. **A passphrase made by Ducter, shown once, and a new one any time while Ducter runs?** Lost with the computer, nothing opens it. *Default: yes.*
5. **Our own small S3 client now, OpenDAL when a store needs it?** *Default: yes.*
6. **Personal cloud drives** (Google Drive, Dropbox and the like), asked for by the author the same day. Phase 1: a drive whose app already keeps a
   folder on this computer is offered by its own name, as a folder. After it: WebDAV by our own client; Dropbox when somebody asks; no sign-in to Google Drive or
   OneDrive; OpenDAL stays out (research/336).
