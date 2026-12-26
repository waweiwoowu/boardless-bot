## Summary

<!-- The change and the reason, in a paragraph, and what was decided on the way. Name the issue by its number, a file by
its plain path: a pull request's description doesn't resolve relative links. -->

## Commits

<!-- One line each, oldest first: the subject, and what it does when the subject doesn't say. -->

## Verification

<!-- What ran, and what did not and why. -->

- [ ] The gate: the last line of `land check` (on the owner's PC), or `pnpm build` · `pnpm typecheck` · `pnpm -r test` · `pnpm format:check` · `pnpm docs:check`
- [ ] Golden transcripts unchanged, or their diff read like code (`UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts`)
- [ ] On the test bot: what was played (or why it isn't needed)
- [ ] AI players: the arena's numbers before and after — on prod's model before a profile reaches prod — or why they don't apply

## What the deploy needs

<!-- A migration (the schema's PRAGMA user_version), an env key (against the *.example files), a new image — or
nothing. -->

## What is left

<!-- What this doesn't do, and what comes next. "Nothing" is an answer. -->

## Checklist

- [ ] One concern; the branch is up to date with `main`
- [ ] `CHANGELOG.md` `[Unreleased]`: one short entry
- [ ] The `AGENTS.md` that owns a rule I changed
- [ ] No secret: no token, no `.env`, no log line with a role, a word or an AI's reasoning
