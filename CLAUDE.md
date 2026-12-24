# CLAUDE.md

@AGENTS.md

Claude Code's notes for **Boardless**. The canonical, tool-neutral guide is [`AGENTS.md`](AGENTS.md), imported above;
each app's and package's guide loads when a session reads or edits a file there. Status:
[docs/status.md](docs/status.md). Releases: [docs/releasing.md](docs/releasing.md). Design:
[the analysis index](.tasks/analysis/README.md).

## Working in a session

- **A phase's prompt is one line:** `proceed with <phase> in <plan file>`. That is the whole instruction: branching,
  committing, pushing the session's own branch and opening its pull request need no more permission
  ([`AGENTS.md`, the standing grant](AGENTS.md#git-workflow)).
- **Start from the remote** (the grant's step 2). The session-start git snapshot is stale: live output wins.
- **End every turn with the live state and the next steps:** the branch, its commits ahead of `origin/main` and anything
  uncommitted, then what the person does next, as numbered steps, the last one the next prompt (the grant's step 6).
- **A block by the git guard is a reason to stop and ask**, never to spell the command another way. It errs toward
  blocking: a `git switch` and a commit in one command count as on `main`, so switch in one call and commit in the next.
- **`release vX.Y.Z`** (or `release vX.Y.Z-alpha.N`) →
  [docs/releasing.md](docs/releasing.md#the-procedure-release-vxyz): the file edits on `chore/release-vX.Y.Z`,
  committed, checked and opened as a pull request; the merge, the tag, the GitHub release and the deploy stay the
  owner's.
- **`/analysis`** (`.claude/skills/analysis/`) starts or updates an analysis folder and publishes its page. Personal
  notes go in `CLAUDE.local.md`, personal settings in `.claude/settings.local.json` (both git-ignored).

## The shell (Windows)

- **PowerShell 5.1** is the primary shell: `$env:VAR`, `$null`, `;` and `if ($?)` (no `&&`). Bash is for Git Bash and
  CI.
- **A commit message is a file:** write it with the Write tool, then `git commit -F <file>` — no heredoc, no
  here-string: the git guard reads a command's text, and each of their lines as a command of its own.
- **Git Bash's `sed -i` rewrites a file with LF endings:** never on a `.bat` (CRLF); write it whole
  (`printf '%s\r\n' …`) or in an editor.
- **Prefer the Edit tool to shell substitutions:** backslashes and escapes get eaten on the way. A long script with many
  quotes goes to a file in the scratchpad and runs from there.
- **`gh`** may not be on `PATH`: on the owner's PC the hand-over's command is
  `& "C:\Program Files\GitHub CLI\gh.exe" pr create …` in PowerShell.
