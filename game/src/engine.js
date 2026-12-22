// BotArena duel engine — pure, deterministic, no DOM, no network.
// A duel is a sealed-bid delivery-order contest between two bots:
//
//   * A duel has exactly 30 delivery orders. Each order needs 1-5 capacity
//     units and pays at most 8-28 points (its price ceiling).
//   * Each bot starts every leg with 24 capacity units.
//   * On every order both bots see the order size, the price ceiling and
//     their own remaining capacity. Each bot submits one hidden integer bid
//     or passes.
//   * A bid is valid only when it is above the bot's cost (3 points per
//     capacity unit), not above the price ceiling, and the bot still has
//     enough capacity left for the order.
//   * The lowest valid bid wins the order. On equal bids the fixed seat
//     priority decides: seat 0 (the first seat) always wins a tie.
//   * The winner spends the order's capacity and earns its own bid minus
//     its cost. An order with no valid bid goes to nobody.
//   * Every order sequence is played twice with the seats swapped (two
//     legs). Higher total score wins the duel; equal totals are a draw.
//
// Same seed + same two bots always produce exactly the same duel log:
// every random draw comes from a seeded generator, and the log carries a
// short hash so a replay can be checked against it.

export const ORDER_COUNT = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const MIN_ORDER_SIZE = 1;
export const MAX_ORDER_SIZE = 5;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;

// ---------------------------------------------------------------------------
// Small deterministic helpers
// ---------------------------------------------------------------------------

/** mulberry32: a tiny seeded PRNG. `random()` returns a float in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** cyrb53: a fast deterministic 53-bit string hash, returned as two uint32s. */
export function cyrb53(text, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return [h2 >>> 0, h1 >>> 0];
}

/** Turn any seed (string or number) into one uint32 for the generators. */
export function seedToUint32(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
  return cyrb53(String(seed))[0];
}

/** Canonical JSON: object keys sorted, so the same log always hashes alike. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

/** Short hash of a duel log: 16 hex characters from cyrb53 of its canonical JSON. */
export function hashDuelLog(logWithoutHash) {
  const [h1, h2] = cyrb53(canonicalJson(logWithoutHash));
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

/** Build the 30 orders for a seed. Size 1-5, ceiling 8-28, drawn independently. */
export function generateOrders(seed) {
  const random = mulberry32(seedToUint32(seed));
  const orders = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    const size = MIN_ORDER_SIZE + Math.floor(random() * (MAX_ORDER_SIZE - MIN_ORDER_SIZE + 1));
    const ceiling = MIN_CEILING + Math.floor(random() * (MAX_CEILING - MIN_CEILING + 1));
    orders.push({ index: i, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

// ---------------------------------------------------------------------------
// Bids
// ---------------------------------------------------------------------------

/**
 * Check one bid against the rules. Returns { valid, reason } where reason is
 * a short human-readable explanation used by the replay screen.
 */
export function validateBid(bid, order, ownCapacity) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'passed' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'bid is not an integer' };
  if (order.size > ownCapacity) {
    return { valid: false, reason: `needs ${order.size} capacity, only ${ownCapacity} left` };
  }
  if (bid <= order.cost) {
    return { valid: false, reason: `bid ${bid} is not above cost ${order.cost}` };
  }
  if (bid > order.ceiling) {
    return { valid: false, reason: `bid ${bid} is above ceiling ${order.ceiling}` };
  }
  return { valid: true, reason: 'valid bid' };
}

/** What a bot sees on one order. Nothing else is visible to it. */
export function visibleState({ order, leg, seat, ownCapacity, ordersLeft }) {
  return {
    orderIndex: order.index,
    leg,
    seat,
    size: order.size,
    ceiling: order.ceiling,
    cost: order.cost,
    ownCapacity,
    ordersLeft,
  };
}

// ---------------------------------------------------------------------------
// The duel
// ---------------------------------------------------------------------------

/**
 * Play one leg (one pass over the 30 orders) with fixed seats.
 * `seatBots[0]` and `seatBots[1]` are { name, bid } bot objects.
 * Returns the leg record: every order's bids, winner and running totals.
 */
export function playLeg(seatBots, orders, leg, seed) {
  const capacity = [START_CAPACITY, START_CAPACITY];
  const score = [0, 0];
  // Each bot gets its own seeded random stream, so a bot that rolls dice is
  // still deterministic for a given duel seed.
  const randoms = seatBots.map((bot) => mulberry32(seedToUint32(`${seed}::${bot.name}::leg${leg}`)));
  const plays = [];

  for (let i = 0; i < orders.length; i++) {
    const order = orders[i];
    const ordersLeft = orders.length - i;
    const rawBids = [];
    const checks = [];
    for (let s = 0; s < 2; s++) {
      const state = visibleState({ order, leg, seat: s, ownCapacity: capacity[s], ordersLeft });
      let bid = null;
      try {
        bid = seatBots[s].bid(state, randoms[s]);
      } catch (err) {
        // A bot that throws forfeits the order: its bid counts as a pass.
        bid = null;
        checks.push({ valid: false, reason: `bot error: ${String(err && err.message ? err.message : err)}` });
        rawBids.push(bid);
        continue;
      }
      rawBids.push(bid);
      checks.push(validateBid(bid, order, capacity[s]));
    }

    let winner = null;
    let why = '';
    const valid = [checks[0].valid, checks[1].valid];
    if (valid[0] && valid[1]) {
      if (rawBids[0] < rawBids[1]) {
        winner = 0;
        why = `${seatBots[0].name} bid ${rawBids[0]}, lower than ${seatBots[1].name}'s ${rawBids[1]}`;
      } else if (rawBids[1] < rawBids[0]) {
        winner = 1;
        why = `${seatBots[1].name} bid ${rawBids[1]}, lower than ${seatBots[0].name}'s ${rawBids[0]}`;
      } else {
        winner = 0;
        why = `equal bids ${rawBids[0]} — seat priority: seat 0 (${seatBots[0].name}) wins the tie`;
      }
    } else if (valid[0]) {
      winner = 0;
      why = `${seatBots[0].name} bid ${rawBids[0]}; ${seatBots[1].name} had no valid bid (${checks[1].reason})`;
    } else if (valid[1]) {
      winner = 1;
      why = `${seatBots[1].name} bid ${rawBids[1]}; ${seatBots[0].name} had no valid bid (${checks[0].reason})`;
    } else {
      winner = null;
      why = `no valid bid — ${seatBots[0].name}: ${checks[0].reason}; ${seatBots[1].name}: ${checks[1].reason}`;
    }

    let profit = 0;
    if (winner !== null) {
      profit = rawBids[winner] - order.cost;
      capacity[winner] -= order.size;
      score[winner] += profit;
    }

    plays.push({
      leg,
      index: i,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bids: [rawBids[0], rawBids[1]],
      valid: [valid[0], valid[1]],
      reasons: [checks[0].reason, checks[1].reason],
      winner,
      winnerName: winner === null ? null : seatBots[winner].name,
      profit,
      capacityAfter: [capacity[0], capacity[1]],
      scoreAfter: [score[0], score[1]],
      why,
    });
  }

  return { leg, seats: [seatBots[0].name, seatBots[1].name], plays, score, capacity };
}

/**
 * Play a full duel: the same 30 orders twice, seats swapped for leg 2.
 * `botA` and `botB` are { name, bid } bot objects. Returns the duel log.
 */
export function playDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const leg0 = playLeg([botA, botB], orders, 0, seed);
  const leg1 = playLeg([botB, botA], orders, 1, seed);

  // Totals are counted per bot, across both legs. They are stored as
  // arrays indexed by bot role ([botA, botB]), not by name, so a duel of
  // a bot against itself still keeps the two totals apart.
  const totalA = leg0.score[0] + leg1.score[1];
  const totalB = leg0.score[1] + leg1.score[0];
  // Count wins by seat, not by name, for the same reason: in leg 0 seat 0
  // is botA and seat 1 is botB; in leg 1 the seats are swapped.
  const winsA = leg0.plays.filter((p) => p.winner === 0).length
    + leg1.plays.filter((p) => p.winner === 1).length;
  const winsB = leg0.plays.filter((p) => p.winner === 1).length
    + leg1.plays.filter((p) => p.winner === 0).length;

  const log = {
    game: 'BotArena',
    version: 1,
    seed: String(seed),
    botA: botA.name,
    botB: botB.name,
    seatPriority: 'seat 0 wins ties',
    rules: {
      orders: ORDER_COUNT,
      startCapacity: START_CAPACITY,
      costPerUnit: COST_PER_UNIT,
      orderSize: [MIN_ORDER_SIZE, MAX_ORDER_SIZE],
      ceiling: [MIN_CEILING, MAX_CEILING],
      legs: 2,
    },
    orders: orders.map((o) => ({ size: o.size, ceiling: o.ceiling, cost: o.cost })),
    legs: [leg0, leg1],
    totals: [totalA, totalB],
    ordersWon: [winsA, winsB],
    winner: totalA > totalB ? botA.name : totalB > totalA ? botB.name : null,
    result: totalA > totalB ? `${botA.name} wins` : totalB > totalA ? `${botB.name} wins` : 'draw',
  };
  log.hash = hashDuelLog(log);
  return log;
}

/** Recompute and check a duel log's hash. True when the log is intact. */
export function verifyDuelLog(log) {
  if (!log || typeof log !== 'object' || typeof log.hash !== 'string') return false;
  const { hash, ...rest } = log;
  return hashDuelLog(rest) === hash;
}

/** Flatten a duel log's two legs into one ordered list of 60 plays. */
export function allPlays(log) {
  return [...log.legs[0].plays, ...log.legs[1].plays];
}
