# Start one from a sentence

The person said what they want done again and again. All of it happens in this conversation, with one
question.

0. **Where it lives,** decided by you, never asked. In a git repository that they develop in with a
   team: here, as `auto/<name>/`, by pull request (the steps below as written). Anywhere else (their home
   folder, no git, "just on my computer"): on this computer, `~/auto/<name>/`, and [`home.md`](home.md)
   replaces step 5. Say which in the read-back, in plain words ("kept on this computer").
1. **Stakes.** On this computer ([`home.md`](home.md)) the round's fixed tool list stands in for the gate,
   so expense checks run there as they are. In a repository: if it checks expenses, touches payments, or writes anything others will act on as settled,
   it needs the gate ([`schedule.md`](schedule.md)): say so plainly and offer the gated way (their own
   computer's scheduler, or a runtime that runs the gate's checks itself), or a low-stakes version that only drafts a list for them. Never set
   it up on a cloud schedule alone. Everything else (pull requests, digests, answers) needs no gate but
   still takes steps 2–6: never a scheduled task with its own prompt instead of the folder.
2. **Shape.** An Auto is a folder, `auto/<name>/`: `AUTO.md` from the closest file in `templates/`,
   filled from their sentence, and `binding.md` beside it ([`install.md`](install.md) step 3). Keep
   AUTO.md free of anything about this team (a person, a channel, a folder id): those are `needs` lines
   in AUTO.md, with their values in `binding.md`, so the folder can be shared as it is. A command line the
   round runs goes in the folder (`tools/`, `records.md`), not in the instructions. Default what is safe
   to default (a time, a weekday window, their time zone as an IANA name) and say each default in the
   read-back. Never default a money limit, a person or a place. `owner:` (in `binding.md`) is their login (letters, digits,
   `. _ @ -`), never a display name like "Mia Wong" or 王敏 (the gate refuses it): take the one you already have (who Mem
   says you work for, the repository's owner, git's email) and say it in the read-back; ask only if none.
3. **The rules, written before the read-back.** Every limit is in one document, `policy.md` in the folder
   (named in AUTO.md, `policy: policy.md`), or the team's own (`/rules/<name>.md`, `mem:<id>@<rev>`,
   named in `binding.md`); never a line you invent in AUTO.md. Use the organization's document if one exists; else write **their
   own words** from `starters/` (`expense-policy.md`, `release-runbook.md`, `keeper-words.md`): every
   number they said and nothing they didn't, with the document's owner named at the top.
4. **One read-back, one question.** At most ten short lines: what it does; when; where its items come
   from; that only their yes makes it do more; what it never does; each document's clauses as written;
   where results go. Then one question that also carries anything you couldn't default: a missing limit,
   or where items come from ("Where do claims arrive: posts in a chat group, a folder, your mail?"). Posts
   in a chat group, or work other agents hand it, make it an `inbox:` Auto ([`inbox.md`](inbox.md)): it
   answers each once, a post in its thread. Who it serves defaults to anyone in that group and any agent; write `serves:` only if they narrow it. Stop.
   A Mem folder they name: find its id yourself first ([`mem.md`](mem.md)), never ask for an id.
5. **On their yes** (on this computer: [`home.md`](home.md) instead):
   - One pull request with the folder `auto/<name>/`, any team document, and this skill's whole folder
     (`.claude/skills/neo-corp-auto/` for Claude Code, `.agents/skills/` for Codex), even if it is
     untracked here: a cloud run and the gate see only what is committed. Don't ask. Say: **"It starts once
     this pull request is merged."**
   - After the merge: pull, then the pin, which is **theirs to make**. Show them the one command and say:
     **"Pinning is yours: run this one command."** (`neo-corp-gate print auto/<name> >>
     ~/.config/neo-corp/pins`, `schedule.md`). Never run it for them, even on "do what you suggest".
     Without the gate, there is no pin: tier 1 only.
   - Set the schedule: [`schedule.md`](schedule.md).
6. **Run the first round now, in this conversation,** unless they said not to (`round.md`; gated: once
   `neo-corp-gate check` passes; expense work without the gate: the draft list only, no records). If it finds no items, say once where it looked and
   how items get there; then one line on where they'll see results.
