## What and why

<!-- The change and the reason, in a paragraph. Link the issue or the analysis folder. -->

## How it was checked

- [ ] `pnpm build` · `pnpm typecheck` · `pnpm -r test` · `pnpm format:check`
- [ ] Golden transcripts unchanged, or their diff read like code (`UPDATE_GOLDEN=1 pnpm --filter bot exec vitest run test/transcripts.test.ts`)
- [ ] On the test bot: what was played (or why it isn't needed)
- [ ] AI players: the arena's numbers before and after — on prod's model before a profile reaches prod (Q82) — or why they don't apply

## Checklist

- [ ] One concern; the branch is up to date with `main`
- [ ] `CHANGELOG.md` `[Unreleased]`: one short entry
- [ ] The `AGENTS.md` that owns a rule I changed
- [ ] No secret: no token, no `.env`, no log line with a role, a word or an AI's reasoning
