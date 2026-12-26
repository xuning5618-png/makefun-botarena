// BotArena bot roster: eight deterministic bidding strategies.
// A bot is a plain function: bid(state) -> integer bid, or null to pass.
// state = { order:{size,ceiling}, cost, capacity, ordersLeft, seat, leg,
//           history:[{size,ceiling,myBid,won,profit}], rng:()=>[0,1) }
// The engine only ever shows a bot its own capacity and its own history:
// the opponent's bid stays sealed until both are in.
(function () {
  'use strict';

  function clampBid(state, bid) {
    if (bid === null || bid === undefined) return null;
    bid = Math.round(bid);
    if (state.capacity < state.order.size) return null;
    if (bid <= state.cost || bid > state.order.ceiling) return null;
    return bid;
  }
  // surplus = how much room the ceiling leaves above cost
  function surplus(state) { return state.order.ceiling - state.cost; }
  // scarcity rises when capacity is precious relative to orders remaining
  function scarcity(state) {
    const perOrder = state.capacity / Math.max(1, state.ordersLeft);
    return Math.max(0, Math.min(1, 1.15 - perOrder / 2.4));
  }

  // Sprint: bids the minimum legal price to win volume, eases off only
  // when capacity runs thin late in the leg.
  function sprintBid(p) {
    return function (state) {
      if (surplus(state) < 1) return null;
      const thin = state.capacity <= 6 && state.ordersLeft > 6;
      return clampBid(state, state.cost + p.edge + (thin ? 2 : 0));
    };
  }
  // Marge: protects margin; passes on thin orders, prices at a fixed
  // share of the surplus.
  function margeBid(p) {
    return function (state) {
      const s = surplus(state);
      if (s < p.minSurplus) return null;
      return clampBid(state, state.cost + Math.max(2, Math.round(s * p.share)));
    };
  }
  // Taktik: shadow-prices capacity. Every unit spent now is a unit that
  // cannot win later, so the bid carries a scarcity premium that grows
  // as capacity drains faster than the order stream.
  function taktikBid(p) {
    return function (state) {
      const s = surplus(state);
      if (s < 1) return null;
      const shadow = scarcity(state) * p.shadowWeight * state.order.size;
      const target = state.cost + 1 + shadow + s * p.share;
      if (target > state.order.ceiling - p.walkAway) return null;
      return clampBid(state, target);
    };
  }
  // Zufall-fix: seeded pseudo-random bids; the rng stream is derived
  // from the duel seed, so its "randomness" replays exactly.
  function zufallBid(p) {
    return function (state) {
      const s = surplus(state);
      if (s < 1 || state.rng() < p.passRate) return null;
      return clampBid(state, state.cost + 1 + Math.floor(state.rng() * s));
    };
  }
  // Sniper: ignores ordinary orders, strikes near cost only when the
  // ceiling leaves a fat surplus per capacity unit.
  function sniperBid(p) {
    return function (state) {
      const perUnit = surplus(state) / state.order.size;
      if (perUnit < p.minPerUnit) return null;
      return clampBid(state, state.cost + p.edge);
    };
  }
  // Guardian: hoards capacity for late bargains; bids high or passes,
  // loosens only in the final orders when capacity would expire unused.
  function guardianBid(p) {
    return function (state) {
      const s = surplus(state);
      if (s < 1) return null;
      const endgame = state.ordersLeft <= p.endgameOrders;
      if (!endgame && state.order.size >= 4 && s < p.bigOrderSurplus) return null;
      const share = endgame ? p.endgameShare : p.share;
      return clampBid(state, state.cost + Math.max(2, Math.round(s * share)));
    };
  }
  // Opportunist: prices by surplus density; cheap on rich orders,
  // expensive (or out) on poor ones.
  function opportunistBid(p) {
    return function (state) {
      const s = surplus(state);
      if (s < 1) return null;
      const density = s / state.order.size;
      if (density < p.minDensity && state.ordersLeft > 5) return null;
      const share = Math.max(p.floorShare, p.baseShare - density * p.densitySlope);
      return clampBid(state, state.cost + Math.max(1, Math.round(s * share)));
    };
  }
  // Tempo: front-loads aggression to bank capacity wins early, then
  // switches to margin mode once half the leg is gone.
  function tempoBid(p) {
    return function (state) {
      const s = surplus(state);
      if (s < 1) return null;
      const early = state.ordersLeft > p.switchAt;
      const share = early ? p.earlyShare : p.lateShare;
      if (!early && s < p.lateMinSurplus) return null;
      return clampBid(state, state.cost + Math.max(1, Math.round(s * share)));
    };
  }

  const FACTORIES = {
    sprint: sprintBid, marge: margeBid, taktik: taktikBid,
    zufall: zufallBid, sniper: sniperBid, guardian: guardianBid,
    opportunist: opportunistBid, tempo: tempoBid,
  };

  // Each bot ships two parameter versions so the Compare screen can run
  // "my bot last week vs my bot today" on identical seeds.
  const BOT_ROSTER = [
    { id: 'sprint', name: 'Sprint', glyph: 'SP', color: '#ffb454',
      tagline: 'Minimum legal bid, maximum volume',
      blurb: 'Bids cost+1 to sweep orders before rivals wake up. Starves late if the order stream turns rich.',
      versions: { '1.0': { edge: 1 }, '2.0': { edge: 2 } } },
    { id: 'marge', name: 'Marge', glyph: 'MA', color: '#ff7a9e',
      tagline: 'Margin first, volume second',
      blurb: 'Prices at a fixed share of the surplus and walks away from thin orders. Rarely wins cheap, never wins poor.',
      versions: { '1.0': { share: 0.55, minSurplus: 4 }, '2.0': { share: 0.42, minSurplus: 3 } } },
    { id: 'taktik', name: 'Taktik', glyph: 'TA', color: '#4dd0e1',
      tagline: 'Shadow-prices every capacity unit',
      blurb: 'Adds a scarcity premium that grows as capacity drains faster than orders arrive. The economist of the arena.',
      versions: { '1.0': { shadowWeight: 1.6, share: 0.18, walkAway: 0 },
                  '2.0': { shadowWeight: 2.3, share: 0.12, walkAway: 1 } } },
    { id: 'zufall', name: 'Zufall-fix', glyph: 'ZU', color: '#b39dff',
      tagline: 'Seeded chaos, perfectly replayable',
      blurb: 'Uniform random bids from a stream derived from the duel seed. Unpredictable in the duel, identical in the replay.',
      versions: { '1.0': { passRate: 0.15 }, '2.0': { passRate: 0.05 } } },
    { id: 'sniper', name: 'Sniper', glyph: 'SN', color: '#8be28b',
      tagline: 'Waits for fat ceilings, strikes at cost',
      blurb: 'Passes everything ordinary; when surplus per unit is rich it bids near cost and takes the whole margin.',
      versions: { '1.0': { minPerUnit: 2.2, edge: 1 }, '2.0': { minPerUnit: 1.7, edge: 2 } } },
    { id: 'guardian', name: 'Guardian', glyph: 'GU', color: '#f2e38a',
      tagline: 'Hoards capacity for the endgame',
      blurb: 'Bids high, refuses bulky thin orders, then spends freely in the last orders before capacity expires.',
      versions: { '1.0': { share: 0.62, endgameShare: 0.25, endgameOrders: 6, bigOrderSurplus: 9 },
                  '2.0': { share: 0.5, endgameShare: 0.15, endgameOrders: 8, bigOrderSurplus: 7 } } },
    { id: 'opportunist', name: 'Opportunist', glyph: 'OP', color: '#ff9d6c',
      tagline: 'Cheap on rich orders, gone on poor ones',
      blurb: 'Reads surplus density per capacity unit and shades its price accordingly.',
      versions: { '1.0': { minDensity: 0.8, baseShare: 0.6, densitySlope: 0.16, floorShare: 0.12 },
                  '2.0': { minDensity: 0.6, baseShare: 0.5, densitySlope: 0.2, floorShare: 0.08 } } },
    { id: 'tempo', name: 'Tempo', glyph: 'TE', color: '#6cb8ff',
      tagline: 'Sprints early, banks margin late',
      blurb: 'Aggressive for the first half of each leg, then flips to Marge-like discipline.',
      versions: { '1.0': { switchAt: 15, earlyShare: 0.1, lateShare: 0.5, lateMinSurplus: 3 },
                  '2.0': { switchAt: 18, earlyShare: 0.16, lateShare: 0.42, lateMinSurplus: 2 } } },
  ];

  function botById(id) {
    return BOT_ROSTER.find(b => b.id === id) || BOT_ROSTER[0];
  }
  // makeBot(id, version, customParams) -> {id,name,version,bid(state)}
  function makeBot(id, version, customParams) {
    const def = botById(id);
    const ver = version && def.versions[version] ? version : '2.0';
    const params = Object.assign({}, def.versions[ver], customParams || {});
    return {
      id: def.id, name: def.name, glyph: def.glyph, color: def.color,
      version: customParams ? 'custom' : ver, params,
      bid: FACTORIES[def.id](params),
    };
  }

  window.BotArena = window.BotArena || {};
  window.BotArena.BOT_ROSTER = BOT_ROSTER;
  window.BotArena.makeBot = makeBot;
  window.BotArena.botById = botById;
})();
