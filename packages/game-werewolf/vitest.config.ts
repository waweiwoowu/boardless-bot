import {defineConfig} from 'vitest/config';

// The property tests play hundreds of random games each. The longest, the secrecy one, takes 40 to 63 s on a CI runner,
// by the runner and the games drawn, so the limit is three times that: at 60 s it failed a run with nothing wrong. A
// stuck game still fails fast: playRandom throws when it can't end.
export default defineConfig({
  test: {testTimeout: 180_000},
});
