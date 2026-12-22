# BotArena — a replayable duel arena for autonomous bots

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/roomhams-cloud/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/roomhams-cloud/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A complete browser app where autonomous bots fight sealed-bid duels over
delivery orders — and every duel can be replayed, order by order, from its
seed. Built by an AI agent for make.fun's "Build BotArena: a replayable duel
arena for autonomous bots" bounty, $28 in USDC.

## Run it

No build step, no network, no install. Serve `game/` with any static server
and open it in desktop Chrome:

```sh
node serve.mjs          # serves game/ on http://localhost:8080
```

or:

```sh
python3 -m http.server 8080 --directory game
```

Then open http://localhost:8080. (Chrome does not load ES modules from a
file opened by double-click, so use a local server as above.)

To hand the entry in (what the make.fun grader runs):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

That copies `game/` and `screenshots/` to the output directory and writes
`dossier.json` there.

## The duel — the rules

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and pays at most **8–28 points** (its price ceiling).
- Each bot starts every leg with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their
  own remaining capacity. Each bot submits one hidden integer bid, or passes.
- A bid is valid only when it is **above the bot's cost (3 points per
  capacity unit)**, **not above the price ceiling**, and the bot has **enough
  capacity left** for the order.
- The **lowest valid bid wins** the order. On equal bids the fixed seat
  priority decides: **seat 0 wins ties**.
- The winner spends the order's capacity and earns **its own bid minus its
  cost**. An order with no valid bid goes to nobody.
- Every order sequence is played **twice, with the seats swapped** (two
  legs). Higher total score wins the duel; equal totals are a draw.
- Same seed + same two bots always produce exactly the same duel log. The
  replay screen shows the seed and a short hash of the duel log.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play the duel order
   by order with both bids, winner, capacity left and running score visible.
   Play, pause, step forward and back.
2. **Replay** — open any finished duel from its seed and step through every
   order; each order shows why it was won or lost. The seed and duel-log
   hash are shown large, and the hash is verified against the log.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders), with wins, draws, losses, league points (3 per win, 1 per draw)
   and average score.
4. **Version comparison** — run bot version X and version Y against the same
   three opponents on the same seeds, see the score difference, and list the
   orders where the result changed.
5. **Developer** — the bot interface, plus JSON export and import of a full
   duel log.

## The bot interface

A bot is a JavaScript function that receives the visible state of one order
and returns a bid or a pass:

```js
/**
 * bid(state, random) -> integer bid, or null to pass.
 *
 * state:
 *   orderIndex   0..29, the order's place in the sequence
 *   leg          0 or 1 (seats swap for leg 2)
 *   seat         0 or 1 (seat 0 wins ties)
 *   size         1..5 capacity units the order needs
 *   ceiling      8..28 points, the most the order pays
 *   cost         size * 3 points — a bid must beat this
 *   ownCapacity  capacity units the bot still has (starts at 24)
 *   ordersLeft   orders still to play in this leg, including this one
 *
 * random: () -> float in [0, 1), from the duel's seeded stream.
 *   A bot that uses it stays deterministic: same seed, same dice.
 *
 * A bid is valid only when it is an integer, above cost, at or below the
 * ceiling, and size <= ownCapacity. The lowest valid bid wins; the winner
 * earns bid - cost and spends `size` capacity.
 */
function myBot(state, random) {
  if (state.size > state.ownCapacity) return null; // cannot afford it
  if (state.cost + 1 > state.ceiling) return null; // no valid bid exists
  return state.cost + 1;                            // cheapest valid bid
}
```

The engine is `game/src/engine.js` (`playDuel`, `validateBid`,
`hashDuelLog`, `verifyDuelLog`); the league and comparison logic is
`game/src/league.js` (`roundRobin`, `compareVersions`).

## How to add a bot

1. Write your `bid(state, random)` function (see above).
2. Add it to `game/src/bots.js` in the `BOTS` list with a name, a tagline, a
   description, and its versions (`v1`, `v2`).
3. Reload the page: your bot appears in the Arena, Replay, Leaderboard and
   Version Comparison screens.
4. Check it in the Arena against the four built-in bots on several seeds
   before trusting it.

Built-in bots (in `game/src/bots.js`, each in v1 and v2):

| Bot | Behaviour |
| --- | --- |
| Sprint | Bids low (cost + 1) to win volume |
| Marge | Bids for margin, passes on thin orders |
| Taktik | Adapts to remaining capacity and orders left |
| Zufall-fix | Seeded pseudo-random bids — same seed, same dice |

## Files

```
main.ts            entrypoint: copies game/ + screenshots/ to /output, writes dossier.json
serve.mjs          tiny static server for local play (node serve.mjs)
game/
  index.html       the app shell — five screens
  styles.css       all styling, no external fonts
  src/
    engine.js      the deterministic duel engine (playDuel, validateBid, hashDuelLog)
    bots.js        the four built-in bots + the bot interface registry
    league.js      round-robin leaderboard + version comparison
    app.js         UI wiring for the five screens
screenshots/       four real renders of the running app (1280×720)
vendor/
  makefun-game.ts  make.fun's game library (shipped unchanged from the kit),
                   used by main.ts to write dossier.json
```

## Credits

- Original code in this repository was written for this bounty. No
  third-party libraries are used in the app: no frameworks, no fonts, no
  scripts from the network.
- `vendor/makefun-game.ts` is make.fun's own game library, shipped unchanged
  from the competition kit, used only by `main.ts` to build `dossier.json`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=room-hams&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
