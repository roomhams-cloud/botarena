// BotArena built-in bots — deterministic, no DOM, no network.
//
// Bot interface (see the Developer screen and README.md):
//   bid(state, random) -> integer bid, or null to pass
// `state` is the visible state for one order:
//   { orderIndex, leg, seat, size, ceiling, cost, ownCapacity, ordersLeft }
// `random` is a function returning a float in [0, 1) from the duel's seeded
// stream. A bot that never calls it is deterministic by construction; a bot
// that does call it is still deterministic, because the stream is seeded
// from the duel seed and the bot's name.
//
// Every bot below is a plain function of that state. Each bot ships in two
// versions (v1 and v2) so the Version Comparison screen can run one bot's
// old behaviour against its new behaviour on the same seeds.

function clampBid(bid, state) {
  if (!Number.isInteger(bid)) return null;
  if (bid <= state.cost || bid > state.ceiling) return null;
  if (state.size > state.ownCapacity) return null;
  return bid;
}

/** Lowest valid bid: cost + 1. The cheapest way to win an order. */
function lowestBid(state) {
  return clampBid(state.cost + 1, state);
}

/** A bid part-way between cost and ceiling: `share` of the spread above cost. */
function spreadBid(state, share) {
  const spread = state.ceiling - state.cost;
  if (spread < 2) return null;
  return clampBid(state.cost + Math.max(1, Math.round(spread * share)), state);
}

// ---------------------------------------------------------------------------
// Sprint — bids low to win volume
// ---------------------------------------------------------------------------

function sprintV1(state) {
  // Always take the order when any valid bid exists: cheapest bid wins most.
  return lowestBid(state);
}

function sprintV2(state) {
  // Same low bid, but save capacity when the order pays almost nothing and
  // many orders are still to come: a 1-point win is not worth the capacity.
  const profit = 1;
  const ordersLeftAfter = state.ordersLeft - 1;
  if (profit <= 1 && state.ownCapacity <= ordersLeftAfter && state.size >= 4) return null;
  return lowestBid(state);
}

// ---------------------------------------------------------------------------
// Marge — bids for margin
// ---------------------------------------------------------------------------

function margeV1(state) {
  // Take a large slice of the spread; skip orders where the margin is thin.
  if (state.ceiling - state.cost < 4) return null;
  return spreadBid(state, 0.6);
}

function margeV2(state) {
  // A little keener than v1: a smaller slice, so it wins more orders while
  // still keeping a real margin. Still skips the thinnest orders.
  if (state.ceiling - state.cost < 3) return null;
  return spreadBid(state, 0.45);
}

// ---------------------------------------------------------------------------
// Taktik — adapts to remaining capacity and orders left
// ---------------------------------------------------------------------------

function taktikV1(state) {
  const ordersLeftAfter = state.ordersLeft - 1;
  // Capacity per order still to come: above 1.5 we can afford to chase
  // volume; below 1 we must protect margin on the few wins left.
  const ratio = state.ownCapacity / Math.max(1, state.ordersLeft);
  if (ratio >= 1.5) return lowestBid(state);
  if (ratio < 1) {
    if (state.ceiling - state.cost < 5) return null;
    return spreadBid(state, 0.7);
  }
  return spreadBid(state, 0.35);
}

function taktikV2(state) {
  // v2 is bolder when capacity is tight: it still bids on thin orders but
  // at the ceiling, taking the margin that is there instead of passing.
  const ratio = state.ownCapacity / Math.max(1, state.ordersLeft);
  if (ratio >= 1.5) return lowestBid(state);
  if (ratio < 1) return clampBid(state.ceiling, state);
  return spreadBid(state, 0.3);
}

// ---------------------------------------------------------------------------
// Zufall-fix — seeded pseudo-random
// ---------------------------------------------------------------------------

function zufallV1(state, random) {
  // Pass a quarter of the time; otherwise bid anywhere in the valid range.
  if (random() < 0.25) return null;
  const spread = state.ceiling - state.cost;
  if (spread < 1) return null;
  const bid = state.cost + 1 + Math.floor(random() * spread);
  return clampBid(bid, state);
}

function zufallV2(state, random) {
  // Passes less often and leans low: half the time the cheapest bid, else a
  // random valid bid. Same seed still gives the same duel.
  if (random() < 0.12) return null;
  const spread = state.ceiling - state.cost;
  if (spread < 1) return null;
  if (random() < 0.5) return lowestBid(state);
  const bid = state.cost + 1 + Math.floor(random() * spread);
  return clampBid(bid, state);
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

/**
 * The four built-in bots. Each entry: display name, short description of
 * what it does, and its two versions (v1, v2) as bid functions.
 */
export const BOTS = [
  {
    name: 'Sprint',
    tagline: 'Bids low to win volume',
    describe: 'Always bids the cheapest valid price (cost + 1) to win as many orders as possible.',
    versions: { v1: sprintV1, v2: sprintV2 },
  },
  {
    name: 'Marge',
    tagline: 'Bids for margin',
    describe: 'Bids well above cost for a fat margin on every win, and passes on orders where the margin is thin.',
    versions: { v1: margeV1, v2: margeV2 },
  },
  {
    name: 'Taktik',
    tagline: 'Adapts to capacity and orders left',
    describe: 'Bids low while capacity is plentiful, protects margin when capacity runs short, and skips thin orders when it can only afford a few more wins.',
    versions: { v1: taktikV1, v2: taktikV2 },
  },
  {
    name: 'Zufall-fix',
    tagline: 'Seeded pseudo-random',
    describe: 'Rolls dice from the duel seed: sometimes passes, otherwise bids anywhere in the valid range. Same seed, same dice.',
    versions: { v1: zufallV1, v2: zufallV2 },
  },
];

/** Look a bot up by name. Throws on an unknown name. */
export function getBot(name) {
  const bot = BOTS.find((b) => b.name === name);
  if (!bot) throw new Error(`unknown bot: ${name}`);
  return bot;
}

/**
 * Build a bot object the engine can play: { name, bid }.
 * `version` is 'v1' or 'v2'. The name carries the version so duel logs and
 * the leaderboard can tell versions apart.
 */
export function makeBot(name, version = 'v1') {
  const def = getBot(name);
  const fn = def.versions[version];
  if (!fn) throw new Error(`unknown version ${version} for bot ${name}`);
  return { name: version === 'v1' ? def.name : `${def.name} ${version}`, bid: fn, base: def.name, version };
}

/** The four built-in bot names, in leaderboard order. */
export const BOT_NAMES = BOTS.map((b) => b.name);
