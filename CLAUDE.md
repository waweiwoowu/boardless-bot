# CLAUDE.md

Claude Code's notes for **Boardless**. **The canonical, tool-neutral guide is [`AGENTS.md`](AGENTS.md)**, imported
below: what the project is, where it is, the hard rules, the commands, the environments, the git workflow and the rules
that cross packages. Each app and package has a `CLAUDE.md` that imports its own `AGENTS.md`, so a package's rules load
when a session reads or edits a file there, not before. This file keeps only what is Claude Code's: the shell, how a
session works and the release trigger. Operator docs are in [`docs/`](docs/README.md), the project's history in
[`docs/history.md`](docs/history.md).

@AGENTS.md

## Shared and personal

`.claude/settings.json` is shared: it allows the gate's commands and read-only git, keeps `.env`, `.env.production` and
`.env.staging` unreadable, denies the usual spellings of the grant's never-list and registers the git guard
(`.claude/hooks/git-guard.mjs`). Personal notes go in `CLAUDE.local.md` and personal settings in
`.claude/settings.local.json`, both git-ignored. **`/analysis`** (`.claude/skills/analysis/`) starts or updates an
analysis folder and publishes its page. A package's guide shows up as `Loaded packages\…\AGENTS.md` in a terminal
session's transcript when it loads; `/memory` lists only the root's and the user's files.

## The shell (Windows)

- **Windows + PowerShell 5.1** is the primary shell: `$env:VAR`, `$null`, `;` / `if ($?)` (no `&&`). Bash scripts are
  for Git Bash and CI only.
- **Git Bash's `sed -i` rewrites a file with LF line endings** — never use it on a `.bat` (CRLF): write the file whole
  (`printf '%s\r\n' …`) or edit it in an editor.
- **Prefer the Edit tool over shell substitutions** for Markdown and code: backslashes and escapes get eaten on the way
  (a `\b` once landed in a doc as a control character, and again in a Python replacement string in N1's record). A
  long inline script with many quotes is safer written to the scratchpad and run from there.
- **A commit message is a file:** write it with the Write tool, then `git commit -F <file>` — no heredoc, no
  here-string: the git guard reads a command's text, and each of their lines as a command of its own.
- **`gh`** may not be on `PATH`: on the owner's PC it is `C:\Program Files\GitHub CLI\gh.exe`, so the hand-over's
  command is `& "C:\Program Files\GitHub CLI\gh.exe" pr create …` in PowerShell.

## Working in a session

The conventions (branch names, Conventional Commits types and scopes, PRs) and **the standing grant** — what a session
does with git without asking, and what it never does — are in [`AGENTS.md`](AGENTS.md#git-workflow). The bootstrap
commit (`d73d22c`: `CLAUDE.md`, `.gitignore`, the analysis folder) was the one commit made directly on `main`;
everything since lands through a branch.

- **A phase's prompt is one line:** `proceed with <phase> in <plan file>`. That is the whole instruction: branching,
  committing and pushing the session's own branch need no more permission.
- **Start from the remote** (the grant's step 2). The session-start git snapshot is stale: live output wins.
- **A block by the git guard is a reason to stop and ask**, never to spell the command another way. It errs toward
  blocking: a `git switch` and a commit in one command count as on `main`, so switch in one call and commit in the next.
- **End every turn with the live state and the next steps:** the branch, its commits ahead of `origin/main` and anything
  uncommitted, then what the person does next, as numbered steps, the last one the next prompt (the grant's step 6).

## Releases

When the user types **`release vX.Y.Z`** (or `release vX.Y.Z-alpha.N`), follow
[`docs/releasing.md`](docs/releasing.md#the-procedure-release-vxyz): the session makes the file edits on
`chore/release-vX.Y.Z`, commits them and pushes that branch, under the standing grant. The merge, the tag, the GitHub
release and the deploy stay the owner's.
