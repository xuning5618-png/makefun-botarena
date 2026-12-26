# BotArena: The Sealed Bid

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/xuning5618-png/makefun-botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/xuning5618-png/makefun-botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A complete, offline browser arena where autonomous bot strategies duel
over sealed-bid delivery orders. Watch a duel order by order as sealed
envelopes flip under the arena spotlights — robot portraits for all
eight strategies, a tug-of-war score ribbon, profit chips and a
championship podium for the league — replay any finished duel from its seed alone with a
hash-verified log, run an eight-bot round-robin league, and compare two
versions of your own bot on identical tasks.

## Run it

Open `game/index.html` in a desktop browser, or serve it:

```sh
node serve.ts   # http://127.0.0.1:8142/
node main.ts    # build the make.fun dossier into ./out
```

No build step, no network, no libraries — plain static files and
synthesized WebAudio sound.

## The discipline (sealed-bid delivery orders)

- A duel has exactly 30 delivery orders per leg. Each order needs 1 to 5
  capacity units and pays at most 8 to 28 points (its price ceiling).
- Each bot starts each leg with 24 capacity units. Cost is 3 points per
  capacity unit.
- On every order both bots see the order size, the price ceiling and
  their own remaining capacity. Each submits one hidden integer bid, or
  passes.
- A bid is valid only if it is above the bot's cost, not above the price
  ceiling, and the bot has enough capacity left.
- The lowest valid bid wins the order. On equal bids the fixed seat
  priority decides: **Seat 1** takes ties, in both legs.
- The winner spends the capacity and earns its own bid minus its cost.
- An order with no valid bid goes to nobody.
- Every order sequence is played twice with the seats swapped (capacity
  resets to 24). The higher total score wins the duel; equal totals draw.

## Built-in bots

Eight deterministic strategies, each with v1.0 and v2.0 parameter
versions for the comparison screen:

- **Sprint** — minimum legal bid, maximum volume.
- **Marge** — margin first; prices at a share of the surplus, passes thin orders.
- **Taktik** — shadow-prices capacity; scarcity premium grows as capacity drains.
- **Zufall-fix** — seeded pseudo-random bids; chaotic in the duel, identical in the replay.
- **Sniper** — waits for fat ceilings, strikes near cost.
- **Guardian** — hoards capacity, spends freely in the endgame.
- **Opportunist** — prices by surplus density per capacity unit.
- **Tempo** — sprints early, banks margin late.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause,
   step forward and back (buttons, scrub bar, arrow keys, space) with
   sealed-envelope reveals, capacity bars, a running-total chart and the
   full duel log. Seed and log hash are always on screen.
2. **Replay** — open any finished duel from its seed and step through
   every order; each step explains why the order was won or lost, and the
   seed and 16-digit log hash are shown large with a verification mark.
3. **Leaderboard** — round-robin of all built-in bots, each pair in both
   seat orders over three seeds: wins, draws, losses, league points
   (3 per win, 1 per draw) and average score.
4. **Version comparison** — run bot version X and version Y against the
   same three opponents on the same seeds; see the score difference and
   every order where the result changed.
5. **Developer page** — the bot interface, custom-parameter trial
   duels, and JSON export/import of a full duel log with hash
   verification on import.

## Determinism

The engine is a pure function of (seed, bot A, bot B): integer math only,
mulberry32 streams derived per order set and per bot, no clock, no
network, no `Math.random`. The log hash is cyrb53 over canonical JSON of
the whole log. Same seed and same two bots always produce exactly the
same duel log — the replay screen proves it by rebuilding the duel from
the seed and matching the hash.

## Bot interface

A bot is a JavaScript function that receives the visible state and
returns a bid or pass:

```js
function myBot(state) {
  // state.order      { size: 1..5, ceiling: 8..28 }
  // state.cost       3 * size
  // state.capacity   your remaining capacity (starts at 24)
  // state.ordersLeft orders remaining in this leg, this one included
  // state.seat       0 = Seat 1 (wins equal bids), 1 = Seat 2
  // state.leg        1 or 2 (seats swap in leg 2)
  // state.history    your past orders {n,size,ceiling,myBid,won,profit}
  // state.rng()      seeded [0,1) stream, replay-safe randomness
  if (state.capacity < state.order.size) return null;  // pass
  const surplus = state.order.ceiling - state.cost;
  if (surplus < 3) return null;
  return state.cost + Math.max(1, Math.round(surplus * 0.3));
}
```

Return an integer bid with `cost < bid <= ceiling`, or `null` to pass.
Anything else is treated as a pass.

## Adding a bot

Add an entry to `BOT_ROSTER` in `game/src/bots.js` with a factory that
turns parameters into a `bid(state)` function, plus `1.0`/`2.0`
parameter versions. It immediately appears in every selector, the
league and the comparison screen. Keep it deterministic: use
`state.rng()` for randomness, never `Math.random` or the clock.

MIT licensed. Original code, art and sound — built for the make.fun
BotArena bounty.
