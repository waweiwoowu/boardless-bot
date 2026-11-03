# CLAUDE.md

Claude Code's notes for **Boardless**. **The canonical, tool-neutral guide is [`AGENTS.md`](AGENTS.md)**, imported
below: what the project is, where it is, the hard rules, the commands, the environments, the git workflow and the rules
that cross packages. Each app and package has a `CLAUDE.md` that imports its own `AGENTS.md`, so a package's rules load
when a session reads or edits a file there, not before. This file keeps only what is Claude Code's: the shell, the
end-of-turn rule and the release trigger. Operator docs are in [`docs/`](docs/README.md), the project's history in
[`docs/history.md`](docs/history.md).

@AGENTS.md

## Shared and personal

`.claude/settings.json` is shared: it allows the gate's commands and read-only git, and keeps `.env`,
`.env.production` and `.env.staging` unreadable. Personal notes go in `CLAUDE.local.md` and personal settings in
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

## Git flow (harness rules)

The conventions (branch names, Conventional Commits types and scopes, PRs) are in
[`AGENTS.md`](AGENTS.md#git-workflow). The bootstrap commit (`d73d22c`: `CLAUDE.md`, `.gitignore`, the analysis folder)
was the one commit made directly on `main`; everything since lands through a branch.

**When a turn modifies files, end the response with both:**

> **Check live git state first.** Run `git branch --show-current`, `git status` and `git log --oneline -n <enough>`
> before asserting what is or isn't committed. Don't trust the session-start snapshot; live output wins.

1. **A branch assessment.** On `main`, propose a branch instead of committing to `main`. On a feature branch, keep
   same-concern changes there; recommend a new branch off `main` for an unrelated concern so each PR stays
   single-purpose.
2. **A commit message** in a fenced code block, Conventional Commits, no emojis.

When to branch, commit, tag or push is `AGENTS.md`'s rule (only when asked; never force-push, skip hooks or rewrite
pushed history): otherwise state the recommendation.

## Releases

When the user types **`release vX.Y.Z`** (or `release vX.Y.Z-alpha.N`), follow
[`docs/releasing.md`](docs/releasing.md#the-procedure-release-vxyz). Typing it authorises the **file edits only** — not
the branch, commit, tag, push or GitHub release, unless the user asks — and the turn still ends with the branch
assessment and the commit message above.
