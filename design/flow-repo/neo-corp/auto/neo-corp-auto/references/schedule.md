# Set the schedule

Only for the owner, after the pull request is merged and the pin is saved. Two ways; say which in plain
words. If the owner's Ducter keeps the Auto, skip this page: Ducter wakes it, and its owner's yes in Ducter
is the check, so there is no pin to save and no gate to install.

## Gated (any Auto; required for expenses and payment-adjacent work)

**What only the owner does.** You never edit `neo-corp-gate`, install it, write or change a pin or
`allowed_signers`, put anything into their home (`~/.local/bin`, `~/.config`, …), or make a folder outside
this checkout, not even on "按你建议的来" or "do what you suggest". The pin is their yes to what they read
back; written by you, it is no yes at all. Give them the command, say "pinning is yours: run this one
command", and wait. A gate that fails or looks broken is reported to them, word for word, never patched.
The crontab line below is theirs to add the same way.

The gate is `gate/neo-corp-gate`, one shell script published beside this skill. The owner installs it
once from the same release or commit as this skill (`~/.local/bin/neo-corp-gate`), outside the repository. The pin goes in
`~/.config/neo-corp/pins` (one line per Auto, `chmod 600`); only if people record
decisions in the repository, their keys in `~/.config/neo-corp/allowed_signers` beside it (`<person> <public
key>`, one key per person); never ask for keys otherwise.

- **Their own computer** (it must be on at that time). One crontab line, in their zone; `run` is the only
  way to start a gated round (never `gate && agent`, never through a pipe):
  ```text
  CRON_TZ=Asia/Shanghai
  7 9 * * 1  cd <this repository's full path, from pwd>; git pull -q --ff-only; neo-corp-gate run auto/<name> -- claude -p "Run one round of auto/<name> with the neo-corp-auto skill."
  ```
  A file whose `when` has a `check` runs it first and the agent only when it printed something
  ([`check.md`](check.md)). For Codex, end with `-- codex exec "…"`. `run` checks, starts the agent in a fresh worktree of exactly
  the checked commit, and removes it afterwards, so the agent must push what it keeps.
- **An organization's managed hook,** set by its admin: `neo-corp-gate hook` as a `UserPromptSubmit`
  hook. It reads the prompt, checks any `auto/<name>` it names in the current checkout, and exits **2**,
  which blocks the prompt in Claude Code and in Codex (exit 1 does not block). It can't close the gap
  between the check and the agent's reads the way `run` does; prefer `run`.
- **A runtime that runs the same checks itself** before it starts the agent counts as gated.

A change to the Auto's own folder (its binding included), its policy, its people file, the skill, or any
`.claude/`, `.agents/`, `.codex/`, `.cursor/`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.mcp.json` or
`.gitattributes` stops that gated Auto until its owner re-pins; a change to the skill or those files stops
every gated Auto in the repository. Say so when you set one up.

## Model-checked (tier 1 only: read, draft, comment, push to their own branches, records)

Claude Code's cloud scheduled tasks run while the computer is off, but nothing runs before the model in
each session, so the check is yours (`round.md` step 0). Use `/schedule` (or the scheduled-task tool):
name, the file's `when` (at least an hour apart; `CRON_TZ=<zone>`, a few minutes past the hour), this
repository, only the connectors it needs, and the prompt `Run one round of auto/<name> with the
neo-corp-auto skill.` Save the pin in a variable of their **own** cloud environment (never a shared one):
`NEO_CORP_PINS=<the pin line>`. Never set this up for an expense Auto. If `neo-corp-gate` is installed in the
environment's setup script, run `neo-corp-gate check auto/<name>` as step 0; it is still the model
choosing to run it.

## Credentials and permission rules

The guard is what the credentials can do. A GitHub token with only contents and pull requests on the one
repository and no admin; branch protection so it can't merge; a read-only bank view; no deploy keys. Then
remove the tools it never needs. Command patterns come last: they catch the usual spelling, not every
spelling ("isn't a security boundary", Claude Code's own docs). Add them in the owner's settings, never
only in the repository's.

Claude Code (`~/.claude/settings.json`, or the repository's `.claude/settings.json` for a cloud run):
```json
{ "permissions": { "deny": [
  "Bash(gh pr merge *)", "Bash(gh api * /merge*)", "Bash(gh api *-X PUT*)", "Bash(gh release *)",
  "Bash(git push --force*)", "Bash(git push -f*)", "Bash(git push * --force*)", "Bash(git push * -f*)",
  "Bash(git push origin main*)", "Bash(git push origin HEAD:main*)", "Bash(git push origin master*)",
  "mcp__nowledge-mem__cloud_mailbox_send", "mcp__claude_ai_Gmail__*"
] } }
```
Codex (`~/.codex/rules/neo-corp.rules`):
```text
prefix_rule(pattern=["gh", "pr", "merge"], decision="forbidden", justification="an Auto never merges")
prefix_rule(pattern=["gh", "release"], decision="forbidden", justification="an Auto never releases")
prefix_rule(pattern=["git", "push", ["--force", "-f", "--force-with-lease"]], decision="forbidden", justification="never force-push")
```
Check them with `codex execpolicy check`; match the connector names to the ones their agent shows.
