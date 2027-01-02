# The link between computers (D1100)

A task's agent runs on one computer; the home that records it may be another. This note says how the two
stay one task through a cut, a restart or an update. The older mechanics (pairing, ways, liveness) are in
`system.md` "Workers". Evidence: `research/320`.

## Who it is for

- **The heavy developer** with a server and a laptop doing tasks. Before: each release, a train tunnel
  or a changed Wi-Fi could end a running turn or lose lines of it. After: the task says it is
  reconnecting, then carries on, in the same session, with nothing missing.
- **The consumer** with one Mac: updating Ducter doesn't interrupt what it is doing (phase 2).
- **The fresh user** never sees any of it. There is no setting and no word to learn.

## The rule

**A cut is an ordinary event.** It ends nothing, loses nothing and repeats nothing. Only three things
end a session: its agent ended, the person or the task ended it, or its computer stopped.

## Four parts

### 1. A session's output is a numbered journal

Every frame a session says gets the next number for that session (1, 2, 3 …) and is written to
`<dataDir>/link.db` (SQLite, 0600) on the computer the session runs on, before it is sent.

- The home asks for a session **from** a number; the computer sends everything after it, then goes on live.
- The home writes an event to the Log and moves the session's number on **in one transaction**, then
  acknowledges it. A crash between the two can't happen, so an event is in the Log exactly once.
- An acknowledged frame is deleted. Nothing is ever skipped: if a home stays away until the journal is
  over its limit (256 MB for a session), the session is closed and says so.

**Big frames go in parts (D1175, `protocol/src/frame-parts.ts`).** One 34 MB answer on a slow uplink kept the link
silent past the 45 s that both ends call dead, and cut it. Where both ends know how, a frame over 256 KB goes in parts,
at most four unacknowledged; the session's own frames keep their order, and pings, acknowledgements and short answers
pass between. A request waits on while its answer's parts arrive. An older end gets the frame whole.

### 2. A request with an effect has one id for life

- Every request carries an id no other request ever has. A request whose answer was lost is asked again
  with the **same** id: still running, it is waited for; done, its kept answer comes back; never
  arrived, it runs now.
- A request with an effect is written down before it runs. If its computer restarted in the middle,
  the answer is "interrupted, the result is unknown", never a second run.
- Requests that only read are on a list. They fail at once when the link goes and may be asked again.
  Anything not on that list counts as having an effect.
- The same ledger serves the other direction: an agent's call to one of Ducter's tools.

### 3. An agent reaches Ducter's tools through its own computer

The agent talks to a small address on its own computer (`127.0.0.1`), which passes calls to the home.
While the home is away it waits up to 45 s, then answers the call with a plain "Ducter can't be reached
right now; nothing was recorded". The agent's connection never breaks, so it never gives the tools up
(D1040). The computer's device key stays out of the agent's configuration.

An agent's hello and its question which tools there are never wait for the home (D1321). The home sends
its answer with the start (`SessionSpec.ownTools`), and the address answers from it, so a home that
stands still doesn't hold an agent's opening. Once the session is open, a new question for the list goes
to the home first, for 2 s. Only a call to a tool waits for the home. A session without a holder runs
in the home's own process and still asks it.

The home sends no list while it can't say all of it: until `main()` has registered every tool
(`allRegistered`), and while a tool's `visible` answers undefined (apps on a computer that hasn't said
yet whether they can be used). The agent then asks the home, as before.

### 4. The home attaches; it doesn't resume

The home keeps, beside the Log, which session each task has: its computer, its key, the number it got
to, and the little the runner must remember of the turn (who opened it, whether it reported). After a
restart it attaches to the session and carries on from that number. Resuming by the agent's own session
id, with a new turn, is the way back only when the session is really gone.

A home that has just started waits five minutes before it closes a session it doesn't know.

## How long a session waits for its home

- In the middle of a turn, or with background work: until it is done.
- Idle: 30 minutes to an hour, then it closes. The home resumes it by id when the task has something new.
- The task's card reads as before: reconnecting, then after the short grace waiting on that computer.

## Phases

1. **The link (parts 1 to 4), built** for sessions on another computer. A home restart and a cut of any length
   no longer touch them.
2. **The holder, built on Linux (D1103) and a Mac (D1204) for a home and a worker.** Sessions, their journal and the tools' address move to a process of their own, on
   every computer, the home included. It is started by a version of Ducter and stays with that version:
   a new Ducter starts its own holder for new sessions, and the old one leaves when its last session
   ends. On Linux it runs outside the service's control group; on a Mac outside the LaunchAgent's.
3. **Fewer operations.** The 35 operations a home may ask of a computer become a few general ones
   (files, commands, sessions) under what is left.

## The holder (phase 2)

**The cut is at the harness.** A session is opened, spoken to, stopped and taken up through one
interface (`HarnessPort`), and the link already carries that interface between computers. The holder
speaks the same link over a socket on its own computer. There is no second protocol.

| | Has | Leaves when |
|---|---|---|
| **Holder** | the agents' processes, each session's numbered journal, the ledger of session requests, the tools' address | its last session has ended and a newer Ducter runs, or nobody has come for it (below) |
| **Worker** | the socket to the home, places, git, files, browsers, updates | any time; it passes session requests and numbered frames through without keeping them |
| **Home** | the Log, the tasks, the tools | any time; it reaches its own sessions through its own holder, as it reaches a worker's |

- **Starting.** A Ducter that has no holder of its version starts one the first time a session is opened.
  Holders of earlier versions keep what they have and are never given a new session.
- **Outliving the service.** Linux: `systemd-run --user --scope`, so a restart of the service doesn't
  reach it, with the memory limit the service has (D524). A Mac: a session of its own (`setsid`). Windows: a
  process that breaks away from the task's job. Where that isn't possible, the holder ends with the
  service and phase 1 is what the person has; `ducter doctor` says so.
- **Its own copy of the program.** An update replaces the binary under a running holder, and the holder
  starts children from it. On Linux and Windows it runs from a hard link it keeps until it leaves. On a Mac
  it runs from the app, whose permissions it needs; what it starts again must accept an older caller.
- **Who may speak to it.** The socket is in a folder only this user can open, and the first frame carries a
  key from a file only this user can read. A key a task needs is read by the holder itself (D539), never
  written in the journal.
- **Stopping means stopping.** Ctrl-C in its terminal, `ducter service uninstall` and `ducter uninstall`
  tell the holder to close its sessions. An update, a crash or a restart of the service doesn't. With nobody there, the rules above hold: a
  session at work goes on, an idle one closes, and an empty holder leaves.

- **When it dies itself.** Its journal stays on disk. Ducter begins a holder on that folder, which says each
  session's last words and that it ended; the home then resumes them by id. The same happens after the
  computer restarts.
- **Where it can't be had,** a session opens in the worker's own process, as before.
- **Turning it off:** `DUCTER_HOLDER=off`. On for Linux and a Mac (D1204); Windows has none yet.

The home reaches its own sessions as it reaches a worker's (`home-sessions.ts`): the same frames, numbers
and requests, with no network between. After a restart it takes them up where the Log stopped. Only Ducter's
own tools go through the door there; the person's Mem and their own servers on that computer stay where they
are. A browser task's session stays in the home's process, since the browser beside it ends with the home.
So does the partner's own session: it is resumed by its id, as before.

`packages/runner/src/holder.ts` is the process, `holders.ts` Ducter's side of it, `packages/cli/src/hold.ts`
how it is begun.

Tried on 2026-12-23 with throwaway units (VERIFIED):

- The built program as a home under systemd (haswell): its file replaced and the service restarted in the middle
  of a task's turn. The holder was in its own scope with the memory limit, the same session went on, and each of
  150 steps is in the Log once.
- Linux (haswell, `systemd-run --user --scope` from inside a user service): the scope stayed active after
  the service was stopped.
- macOS 27.2 (a LaunchAgent that starts two children): `launchctl kickstart -k` and `bootout` ended the
  child in the job's own process group and left the one in a session of its own running.

- macOS 27.2.1, copies of the signed app: a program whose app was moved aside stays valid; macOS knows it by
  its path. So a session in Desktop, Documents, Downloads, a cloud drive or another volume stays in Ducter's
  own process (`allowedByPath`, D1110).

- A real Mac, the author's, 2026-12-28 (VERIFIED): the app replaced itself (0.1.315 to 0.1.319) at 09:07 while a
  Claude Code task worked. Its holder and the agent's process (begun 08:48) went on, and the home took the same
  session up.

Still to find out: whether a session older than the app's update still reaches the local network (no task there
has used it; the next session it opens does, as before);
whether the scope lives on where lingering is off and the person signs out; and the same on Windows.

## Old and new together

`hello` and `welcome` carry `link: 2`. When either side doesn't, both do exactly what they did before.

## What is tested

Run by hand on 2026-12-23 (one Mac, real processes, the scripted model): the link cut for 10 minutes in the
middle of a turn. The same session went on, each step is in the Log once, and the report was there about 13
seconds after the link came back. CI runs the same test with a 4-second cut.

With real processes and a proxy that cuts and stalls (`packages/cli/test/link-faults.test.ts`), or the
real socket: the home restarts in the middle of a turn; the link is
cut for 10 minutes; the socket is half open and frames are written into it; a request's answer is lost; a
computer restarts in the middle of an operation; a tool call while the home is away. In the cuts, the Log must
hold every event once, in order, and the agent must have been started once.
