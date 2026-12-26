// BotArena duel engine: a pure function of (seed, botA, botB).
// Rules, exactly as briefed: 30 delivery orders (size 1-5, ceiling 8-28),
// each bot starts each leg with 24 capacity, cost is 3 points per unit,
// sealed integer bids or pass, a bid is valid only above cost, at or
// under the ceiling, with enough capacity; lowest valid bid wins, equal
// bids go to the fixed seat priority (Seat 1), the winner spends the
// capacity and earns bid - cost. The same order sequence is played twice
// with seats swapped; higher total wins, equal totals draw. An order with
// no valid bid goes to nobody. Same seed + same bots = same log, always.
(function () {
  'use strict';
  const ORDERS_PER_LEG = 30;
  const START_CAPACITY = 24;
  const COST_PER_UNIT = 3;
  const SEAT_PRIORITY = 0; // Seat 1 wins equal bids, in both legs.

  // mulberry32: small, fast, identical on every JS engine (integer math).
  function mulberry32(seedInt) {
    let a = seedInt >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Any seed text -> a stable 32-bit integer (FNV-1a).
  function seedToInt(seed) {
    const s = String(seed);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }
  function streamRng(seed, label) {
    return mulberry32(seedToInt(String(seed) + '|' + label));
  }

  // The 30 orders of a duel. Ceilings land in 8..28; most leave room
  // above cost, a few are "dead" (ceiling at or under cost) so no legal
  // bid exists and the order goes to nobody, as the rules describe.
  function generateOrders(seed) {
    const rng = streamRng(seed, 'orders');
    const orders = [];
    for (let i = 0; i < ORDERS_PER_LEG; i++) {
      const r = rng();
      const size = r < 0.24 ? 1 : r < 0.5 ? 2 : r < 0.74 ? 3 : r < 0.9 ? 4 : 5;
      const cost = size * COST_PER_UNIT;
      let ceiling;
      if (cost >= 9 && rng() < 0.1) {
        ceiling = 8 + Math.floor(rng() * (cost - 8 + 1)); // dead order
      } else {
        const lo = Math.max(8, cost + 1);
        const span = 28 - lo;
        ceiling = lo + Math.floor(Math.pow(rng(), 1.25) * (span + 1));
        if (ceiling > 28) ceiling = 28;
      }
      orders.push({ n: i + 1, size, ceiling, cost });
    }
    return orders;
  }

  function validBid(bid, bot, order) {
    return Number.isInteger(bid) && bid > order.cost &&
      bid <= order.ceiling && bot.capacity >= order.size;
  }

  // One leg: seats[0] sits in Seat 1 (tie priority), seats[1] in Seat 2.
  function playLeg(seed, leg, orders, seats) {
    const state = seats.map(bot => ({
      bot, capacity: START_CAPACITY, score: 0, wins: 0, history: [],
      rng: streamRng(seed, 'bot:' + bot.id + ':' + bot.version + ':leg' + leg),
    }));
    const events = [];
    orders.forEach((order, idx) => {
      const bids = state.map((s, seat) => {
        const view = {
          order: { size: order.size, ceiling: order.ceiling },
          cost: order.cost, capacity: s.capacity,
          ordersLeft: ORDERS_PER_LEG - idx, seat, leg,
          history: s.history.slice(), rng: s.rng,
        };
        let bid = null;
        try { bid = s.bot.bid(view); } catch (e) { bid = null; }
        return validBid(bid, s, order) ? bid : null;
      });
      let winner = -1;
      if (bids[0] !== null && bids[1] !== null) {
        winner = bids[0] <= bids[1] ? SEAT_PRIORITY : 1 - SEAT_PRIORITY;
        if (bids[0] !== bids[1]) winner = bids[0] < bids[1] ? 0 : 1;
      } else if (bids[0] !== null) winner = 0;
      else if (bids[1] !== null) winner = 1;
      let profit = 0;
      if (winner >= 0) {
        profit = bids[winner] - order.cost;
        state[winner].capacity -= order.size;
        state[winner].score += profit;
        state[winner].wins += 1;
      }
      state.forEach((s, seat) => s.history.push({
        n: order.n, size: order.size, ceiling: order.ceiling,
        myBid: bids[seat], won: seat === winner,
        profit: seat === winner ? profit : 0,
      }));
      events.push({
        leg, n: order.n, size: order.size, ceiling: order.ceiling,
        cost: order.cost, bids: bids.slice(), winner, profit,
        capacityAfter: state.map(s => s.capacity),
        scoreAfter: state.map(s => s.score),
        reason: explain(order, bids, winner, seats),
      });
    });
    return {
      leg, seats: seats.map(b => b.id),
      scores: state.map(s => s.score),
      wins: state.map(s => s.wins),
      capacityLeft: state.map(s => s.capacity),
      events,
    };
  }

  function explain(order, bids, winner, seats) {
    const name = i => seats[i].name;
    if (winner < 0) {
      if (order.ceiling <= order.cost) {
        return 'Dead order: ceiling ' + order.ceiling + ' is at or under cost ' +
          order.cost + ', so no legal bid exists. Nobody takes it.';
      }
      return 'Both bots passed (or could not bid legally), so the order goes to nobody.';
    }
    const loser = 1 - winner;
    if (bids[loser] === null) {
      return name(winner) + ' bid ' + bids[winner] + ' unopposed: ' + name(loser) +
        ' passed, so the only valid bid takes it for +' + (bids[winner] - order.cost) + '.';
    }
    if (bids[0] === bids[1]) {
      return 'Equal bids at ' + bids[0] + ': fixed seat priority (Seat 1) gives it to ' +
        name(winner) + ' for +' + (bids[winner] - order.cost) + '.';
    }
    return name(winner) + ' undercut ' + bids[loser] + ' with ' + bids[winner] +
      ' and banks +' + (bids[winner] - order.cost) + ' (bid minus cost ' + order.cost + ').';
  }

  // runDuel(seed, botA, botB) -> the full, hashable duel log.
  // Leg 1: A in Seat 1, B in Seat 2. Leg 2: seats swapped, same orders,
  // capacity reset to 24. Totals decide; equal totals draw.
  function runDuel(seed, botA, botB) {
    const orders = generateOrders(seed);
    const leg1 = playLeg(seed, 1, orders, [botA, botB]);
    const leg2 = playLeg(seed, 2, orders, [botB, botA]);
    const totalA = leg1.scores[0] + leg2.scores[1];
    const totalB = leg1.scores[1] + leg2.scores[0];
    const log = {
      app: 'BotArena', logVersion: 1, seed: String(seed),
      bots: [
        { id: botA.id, name: botA.name, version: botA.version },
        { id: botB.id, name: botB.name, version: botB.version },
      ],
      rules: { ordersPerLeg: ORDERS_PER_LEG, startCapacity: START_CAPACITY,
               costPerUnit: COST_PER_UNIT, seatPriority: 'Seat 1' },
      orders, legs: [leg1, leg2],
      totals: [totalA, totalB],
      winner: totalA === totalB ? -1 : (totalA > totalB ? 0 : 1),
    };
    log.hash = hashDuelLog(log);
    return log;
  }

  // Canonical JSON (sorted keys) so the hash never depends on key order.
  function canonical(value) {
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object') {
      return '{' + Object.keys(value).sort()
        .map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
    }
    return JSON.stringify(value);
  }
  // cyrb53, two lanes -> 16 hex digits. Integer-only, engine-stable.
  function hashText(text) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') +
           (h1 >>> 0).toString(16).padStart(8, '0');
  }
  function hashDuelLog(log) {
    const copy = Object.assign({}, log);
    delete copy.hash;
    return hashText(canonical(copy));
  }
  // Re-derive a log from its seed and bots and compare hashes: the
  // replay integrity check the Developer page runs on imported logs.
  function verifyDuelLog(log, makeBot) {
    if (!log || !log.bots || log.bots.length !== 2) return { ok: false, why: 'not a duel log' };
    const rerun = runDuel(log.seed,
      makeBot(log.bots[0].id, log.bots[0].version),
      makeBot(log.bots[1].id, log.bots[1].version));
    return {
      ok: rerun.hash === log.hash && hashDuelLog(log) === log.hash,
      expected: rerun.hash, found: log.hash,
      why: rerun.hash === log.hash ? 'seed replays to the same hash'
                                   : 'seed replays to a different hash',
    };
  }

  window.BotArena = window.BotArena || {};
  Object.assign(window.BotArena, {
    ORDERS_PER_LEG, START_CAPACITY, COST_PER_UNIT,
    generateOrders, runDuel, hashDuelLog, hashText, verifyDuelLog,
  });
})();
