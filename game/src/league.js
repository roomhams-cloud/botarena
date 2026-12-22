// BotArena league and version comparison — pure logic over the duel engine.
// The leaderboard is a round-robin of all built-in bots: every pair plays
// twice, once in each seat order, on fixed seeds. League points: 3 per win,
// 1 per draw. Version comparison runs one bot's version X and version Y
// against the same opponents on the same seeds and lists the orders where
// the result changed.

import { playDuel } from './engine.js';
import { BOT_NAMES, makeBot } from './bots.js';

/** All unordered pairs of the built-in bots, in a fixed order. */
export function allPairs(names = BOT_NAMES) {
  const pairs = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) pairs.push([names[i], names[j]]);
  }
  return pairs;
}

/**
 * Play the full round-robin. `seedBase` seeds every duel deterministically:
 * duel number n uses seed `${seedBase}-duel-${n}`.
 * Returns { duels, table } where table is one row per bot, sorted by league
 * points, then wins, then average score.
 */
export function roundRobin(seedBase = 'league-1') {
  const table = new Map(BOT_NAMES.map((name) => [name, {
    name, wins: 0, draws: 0, losses: 0, points: 0, totalScore: 0, duels: 0, avgScore: 0,
  }]));
  const duels = [];
  let n = 0;
  for (const [a, b] of allPairs()) {
    // Both seat orders: A first, then B first.
    for (const [first, second] of [[a, b], [b, a]]) {
      const seed = `${seedBase}-duel-${n}`;
      const log = playDuel(makeBot(first), makeBot(second), seed);
      duels.push({ seed, first, second, log });
      n++;
      const rowA = table.get(a);
      const rowB = table.get(b);
      rowA.duels++;
      rowB.duels++;
      // In this duel botA is `first` and botB is `second`.
      table.get(first).totalScore += log.totals[0];
      table.get(second).totalScore += log.totals[1];
      if (log.winner === null) {
        rowA.draws++;
        rowB.draws++;
        rowA.points += 1;
        rowB.points += 1;
      } else if (log.winner === a) {
        rowA.wins++;
        rowB.losses++;
        rowA.points += 3;
      } else {
        rowB.wins++;
        rowA.losses++;
        rowB.points += 3;
      }
    }
  }
  for (const row of table.values()) {
    row.avgScore = row.duels === 0 ? 0 : row.totalScore / row.duels;
  }
  const sorted = [...table.values()].sort(
    (x, y) => y.points - x.points || y.wins - x.wins || y.avgScore - x.avgScore || x.name.localeCompare(y.name),
  );
  sorted.forEach((row, i) => { row.place = i + 1; });
  return { duels, table: sorted };
}

/**
 * Compare two versions of one bot against the same opponents on the same
 * seeds. `opponents` defaults to the other three built-in bots; `seeds`
 * defaults to three fixed seeds. Returns a summary plus every order whose
 * result changed between version X and version Y.
 */
export function compareVersions(botName, versionX, versionY, opponents, seeds) {
  const others = (opponents && opponents.length > 0 ? opponents : BOT_NAMES.filter((n) => n !== botName));
  const useSeeds = (seeds && seeds.length > 0 ? seeds : ['compare-11', 'compare-22', 'compare-33']);
  const botX = makeBot(botName, versionX);
  const botY = makeBot(botName, versionY);
  const rows = [];
  const changedOrders = [];
  let scoreX = 0;
  let scoreY = 0;
  let winsX = 0;
  let winsY = 0;
  let drawsX = 0;
  let drawsY = 0;

  for (const opponent of others) {
    for (const seed of useSeeds) {
      const logX = playDuel(botX, makeBot(opponent), seed);
      const logY = playDuel(botY, makeBot(opponent), seed);
      // Totals are arrays by role: [0] is the versioned bot, [1] the opponent.
      const totalX = logX.totals[0];
      const totalY = logY.totals[0];
      const oppX = logX.totals[1];
      const oppY = logY.totals[1];
      scoreX += totalX;
      scoreY += totalY;
      let outcome = 'draw';
      if (totalX > oppX) { winsX++; outcome = `${versionX} wins`; }
      else if (totalX < oppX) { outcome = `${opponent} wins`; }
      else { drawsX++; }
      if (totalY > oppY) { winsY++; }
      else if (totalY === oppY) { drawsY++; }
      rows.push({
        opponent, seed,
        scoreX: totalX, scoreY: totalY,
        oppScoreX: oppX, oppScoreY: oppY,
        outcomeX: logX.result, outcomeY: logY.result,
        hashX: logX.hash, hashY: logY.hash,
      });

      // Same opponent, same seed, same leg and order: did the order's
      // result change between the two versions?
      for (let leg = 0; leg < 2; leg++) {
        for (let i = 0; i < logX.legs[leg].plays.length; i++) {
          const px = logX.legs[leg].plays[i];
          const py = logY.legs[leg].plays[i];
          if (px.winnerName !== py.winnerName || px.profit !== py.profit) {
            changedOrders.push({
              opponent, seed, leg, index: i,
              size: px.size, ceiling: px.ceiling,
              before: { bids: px.bids, winner: px.winnerName, profit: px.profit, why: px.why },
              after: { bids: py.bids, winner: py.winnerName, profit: py.profit, why: py.why },
            });
          }
        }
      }
    }
  }

  return {
    bot: botName, versionX, versionY,
    opponents: others, seeds: useSeeds,
    rows,
    changedOrders,
    changedCount: changedOrders.length,
    totalScoreX: scoreX, totalScoreY: scoreY,
    scoreDiff: scoreY - scoreX,
    winsX, winsY, drawsX, drawsY,
    verdict: scoreY > scoreX
      ? `${versionY} scores ${scoreY - scoreX} more points than ${versionX}`
      : scoreX > scoreY
        ? `${versionX} scores ${scoreX - scoreY} more points than ${versionY}`
        : 'no difference in total score',
  };
}
