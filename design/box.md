# Ducter in a container, and arriving there with everything (draft)

> 2026-12-28 · **Draft, not decided, nothing built.** From wey-gu/ducter#959 (a person with a NAS who
> runs Ducter on a MacBook) and the author's own word that moving is a gap. Joins `move.md` (D504, D621,
> D627), which stays the mechanism. Labels: **VERIFIED** (read or run this session), **INFERRED**.

## Who, what they feel, how it starts

- **The consumer with a NAS** (#959). They like the partner and want it awake all night. *Before:* the
  Linux line didn't work on their NAS; they fear losing the conversation. *After:* one file pasted into
  the NAS's own container screen, one code typed, and the same partner, who remembers.
- **The heavy developer** with a server who wants a throwaway, repeatable install, and a copy of
  everything they own somewhere safe.
- **The fresh user** who starts on the NAS. They see one page and one choice, and no word "Docker".

## Where it stands

- **A bundle can't be used yet.** `ducter move` makes, sends, receives and checks one encrypted file, but
  the received Ducter refuses to start (`core.ts`, `move-receiving.json`): the switch-over isn't built.
  So today there is neither a finished move nor a backup that can be restored. (VERIFIED)
- **Never tried between two real computers.** (VERIFIED, `todo.md`)
- **Today's Linux binary already runs in a plain container:** Debian 12, an ordinary user, a read-only
  system, only the data folder writable, no network. It starts, gives a code, stops in 1 s. Missing: git,
  an AI agent, Poppler; `doctor` suggests `sudo apt` and `ducter service install`, both wrong there; an
  update from the app would swap a file in the image. (VERIFIED on haswell, 0.1.319)
- **Why the reporter's install failed is unknown.** The installer relies on systemd for a service; many
  NAS systems have an unusual one or none. (INFERRED; ask for the NAS and the message)

## One arrival, two choices

An empty Ducter waits for its person, whatever it runs in. It prints one code, and its page asks for it:

1. **Start fresh.** The first device pairs, then an AI agent signs in from the page or the phone (a link and
   a code; no terminal).
2. **Bring my Ducter here.** From the old Ducter: Settings › Where it runs › Move to another computer, the
   address and the same code. Or a backup file and its passphrase.

The code is the only proof either way, works once, and an empty Ducter does nothing for anyone without it.
`ducter move --receive --listen` becomes what an empty Ducter does by itself, not a command to learn.

## The move, finished

One screen on the old Ducter: what goes, what to sign in to again, what stays; then one Go.

1. The new one is checked first: version, free space, reachable by the person's devices.
2. The old one holds still, sends, and the new one verifies every file and the Log's count and last entry.
3. The new one starts; the old one hands its devices the new address and becomes a computer that does
   tasks, so the Mac's folders, apps and browser keep working.
4. Sign-ins to redo are a short list on the new one, each with its link. Work that needs a missing sign-in
   waits and says so.
5. **Never two at once.** The new one starts only after the old one says it has let go. If the answer is
   lost, neither guesses: the old one stays held and offers both ways out in words.
6. The way back for 30 days: the same move in reverse.

**A backup is the same file.** Settings › Where it runs › Save a copy: encrypted, by hand or each week into a
folder. Restoring is "Bring my Ducter here" with a file, and asks one thing: is the old one gone? A
restored copy beside a living one would answer twice.

## The image

- `ghcr.io/wey-gu/ducter`, amd64 and arm64, built by the release from the same checked binaries. Holds
  Ducter, git, SSH, certificates, fonts, Poppler; an ordinary user. AI agents are installed into the data
  volume, by the page, so an image update doesn't remove them.
- One volume, `/data`: Ducter's folder, agents and their sign-ins, working copies. Everything outside it
  can be thrown away.
- **Updates.** Recommended: Ducter's own Update works there too. The new version goes to the volume, the
  container restarts, a small start script picks the newest and falls back to the last good one if it
  doesn't come up. Pulling a new image works as well. Alternative: only by image, simpler and purer, but
  every update is then a trip to the NAS's screen.
- **Reaching it.** The compose file listens on the home network; from outside, Tailscale or the Cloudflare
  tunnel, set up from the page. To check: which of the apps accept a plain home-network address.
- **What it can't do, said on the page:** Mac apps, the person's own Chrome and iMessage need the Mac, which
  is why the Mac stays on as a computer that does tasks. No Docker socket is mounted: it would hand a task the
  whole NAS.

## Order

1. **Finish the move and the restore** (command line first). Helps everyone, and the image is much less
   useful without it. Proof: scratch homes on a real Mac and a real Linux computer, killed at every step,
   never two running, nothing lost; then the author's own next move.
2. **The image**, with an update, a killed update and a restored volume tested in CI on both CPUs.
3. **The arrival page and the Mac's Move screen**, from a prototype the author has seen.
4. **Weekly copies**, then the user docs and an answer on #959.

## The author's call

- Publishing the image publicly under `ghcr.io/wey-gu/ducter`. Default: yes, marked preview.
- Updating from inside the app (default) or only by image.
