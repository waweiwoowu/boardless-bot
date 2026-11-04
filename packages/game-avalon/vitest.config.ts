import {defineConfig} from 'vitest/config';

// The property tests play hundreds of random games each, and since 0.2.0's N5 the test kit checks every viewer's view
// after every command: "every random game ends" took 8 s on a CI runner (2 s here), past vitest's 5 s default. A stuck
// game still fails fast: playRandom throws when it can't end. As in game-werewolf and game-spy.
export default defineConfig({
  test: {testTimeout: 60_000},
});
