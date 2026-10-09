import {defineConfig} from 'vitest/config';

// The property tests play hundreds of random games each: the secrecy one takes ~7 s on a CI runner (twice what it
// takes here), past vitest's 5 s default. A stuck game still fails fast: playRandom throws when it can't end.
export default defineConfig({
  test: {testTimeout: 60_000},
});
