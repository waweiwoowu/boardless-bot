import {writeFileSync} from 'node:fs';
import {deriveRng} from '@boardless/engine';
import {buildLlm, llmConfig, llmLine, type LlmConfig, type LlmProvider} from '@boardless/llm';
import {ARENA_ENV_FILE, loadEnvFile} from '../env.js';
import {log} from '../log.js';
import {parseArenaArgs, USAGE} from './args.js';
import {ARENA_GAMES, arenaEntries} from './players.js';
import {report, reportText} from './report.js';
import {arenaPlayers, runArena, seatMix} from './run.js';

/**
 * The arena's command line (0.2.0's 04 §12): `pnpm --filter ai arena -- --game werewolf --mix steady:5,baseline:4
 * --games 100 --llm openai`. An entry point, like `index.ts`: it alone builds the LLM's clients here, from staging's
 * `AI_LLM_*` (`.env.ai.staging`; local only, as the service), and only for `--llm openai`. It prints the report;
 * `--out` writes it as JSON with the arguments, so a run can be repeated.
 */
async function main(): Promise<void> {
  let args;
  try {
    args = parseArenaArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${(err as Error).message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  let llm: LlmProvider | undefined;
  if (args.llm !== 'none') {
    let config: LlmConfig | undefined = {provider: 'mock', prefix: 'AI_LLM'};
    if (args.llm === 'openai') {
      const {file, lookedFor} = loadEnvFile({file: ARENA_ENV_FILE});
      log(`[arena] env file: ${file ?? `none (looked for ${lookedFor})`}`);
      config = llmConfig(process.env, 'AI_LLM', 'dev');
      if (config?.provider !== 'openai') {
        throw new Error(
          `--llm openai reads AI_LLM_* from ${ARENA_ENV_FILE}: set AI_LLM_PROVIDER=openai`,
        );
      }
    }
    llm = buildLlm(config, {
      label: 'arena',
      now: Date.now,
      log,
      mock: {seed: deriveRng(args.seed, 'mock').uint32()},
    });
    log(`[arena] llm: ${llmLine(config)}`);
  }
  const {def} = ARENA_GAMES[args.game]!;
  const players = arenaPlayers(arenaEntries({think: args.think}), {
    ...(llm ? {llm} : {}),
    ...(args.verbose ? {log} : {}),
  });
  const seats = seatMix(args.mix, players.profiles);
  log(
    `[arena] ${args.game}, ${args.players} seats (${args.mix.map((m) => `${m.player}:${m.count}`).join(', ')}), ${args.games} games from seed ${args.seed}`,
  );
  const started = Date.now();
  let finished = 0;
  const {records, failed} = await runArena({
    def,
    seats,
    games: args.games,
    seed: args.seed,
    players,
    settings: args.settings,
    lang: args.lang,
    answerMs: args.answerMs,
    parallel: args.parallel,
    onGame: (n, done) => {
      finished += 1;
      if (done instanceof Error) log(`[arena] game ${n} failed: ${done.message}`);
      else if (finished % 10 === 0 || finished === args.games) {
        log(`[arena] ${finished}/${args.games} games`);
      }
    },
  });
  const numbers = report(records);
  console.log(
    `\n${reportText(
      numbers,
      failed.map((f) => f.seed),
    )}\n\n${Math.round((Date.now() - started) / 1000)} s`,
  );
  if (args.out) {
    writeFileSync(args.out, `${JSON.stringify({args, report: numbers, failed}, null, 2)}\n`);
    log(`[arena] written to ${args.out}`);
  }
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
