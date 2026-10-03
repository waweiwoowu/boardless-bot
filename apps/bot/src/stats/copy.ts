import type {Lang} from '@boardless/engine';

const pick =
  (lang: Lang) =>
  (zh: string, en: string): string =>
    lang === 'en' ? en : zh;

/** "57%": a rate, rounded; 0% with nothing to divide by. */
export const percent = (part: number, whole: number): string =>
  `${whole > 0 ? Math.round((part / whole) * 100) : 0}%`;

const MEDALS = ['🥇', '🥈', '🥉'];

/** `/stats` and `/top` (08 §5): plain text, one fact per line, no monospace tables. */
export function statsCopy(lang: Lang) {
  const t = pick(lang);
  return {
    overviewTitle: (name: string) => t(`📊 ${name} 的戰績`, `📊 ${name}'s record`),
    cardTitle: (name: string, game: string) =>
      t(`📊 ${name} 的${game}戰績`, `📊 ${name}'s ${game} record`),
    gamesLine: (games: number, wins: number) =>
      t(
        `${games} 局　勝 ${wins}（${percent(wins, games)}）`,
        `${games} game${games === 1 ? '' : 's'} · ${wins} won (${percent(wins, games)})`,
      ),
    streak: (current: number, best: number) =>
      t(
        `連勝：目前 ${current} 局，最多 ${best} 局`,
        `Winning streak: ${current} now, ${best} at best`,
      ),
    mates: (mates: ReadonlyArray<{name: string; games: number}>) =>
      t('最常一起玩：', 'Played most with: ') +
      mates
        .map((m) => t(`${m.name}（${m.games} 局）`, `${m.name} (${m.games})`))
        .join(t('、', ', ')),
    more: (game: string) =>
      t(
        `/stats ${game}：詳細戰績｜/top ${game}：排行榜`,
        `/stats ${game} for the details · /top ${game} for the leaderboard`,
      ),
    noGames: () =>
      t(
        '📊 你還沒有玩完任何一局。用 /new 開一桌吧！',
        "📊 You haven't finished a game yet. Open a table with /new!",
      ),
    noGamesOf: (game: string) =>
      t(`📊 你還沒有玩完任何一局${game}。`, `📊 You haven't finished a game of ${game} yet.`),
    topTitle: (game: string) => t(`🏆 ${game}排行榜`, `🏆 ${game} leaderboard`),
    topRule: (min: number) =>
      t(
        `（和你一起玩過的人，至少 ${min} 局，依勝率排名）`,
        `(People you have played with, at least ${min} games, by win rate)`,
      ),
    topEmpty: (min: number) => t(`還沒有人玩滿 ${min} 局。`, `Nobody has ${min} games yet.`),
    topLine: (rank: number, who: string, games: number, wins: number) =>
      `${MEDALS[rank - 1] ?? `${rank}.`} ` +
      t(
        `${who}　${games} 局　勝率 ${percent(wins, games)}`,
        `${who} · ${games} games · ${percent(wins, games)}`,
      ),
    you: () => t('（你）', ' (you)'),
    notRanked: (mine: number, more: number) =>
      t(
        `你玩了 ${mine} 局，再 ${more} 局就能上榜。`,
        `You have ${mine}; ${more} more and you're on the board.`,
      ),
  };
}
