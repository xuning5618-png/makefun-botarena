// BotArena league + version comparison, both driven by the real engine.
// Leaderboard: round-robin of every built-in bot, each pair in both seat
// orders over several seeds; league points 3 per duel win, 1 per draw.
// Version comparison: bot version X and Y face the same three opponents
// on the same seeds; every order whose outcome changed is listed.
(function () {
  'use strict';
  const BA = window.BotArena;

  function runLeaderboard(baseSeed, seedsPerPair) {
    const roster = BA.BOT_ROSTER;
    const table = {};
    roster.forEach(b => {
      table[b.id] = { id: b.id, name: b.name, color: b.color, glyph: b.glyph,
        played: 0, wins: 0, draws: 0, losses: 0, points: 0,
        scoreFor: 0, ordersWon: 0 };
    });
    const duels = [];
    for (let i = 0; i < roster.length; i++) {
      for (let j = i + 1; j < roster.length; j++) {
        for (let s = 0; s < seedsPerPair; s++) {
          const seed = baseSeed + '-' + roster[i].id + '-v-' + roster[j].id + '-' + (s + 1);
          // Both seat orders: A-vs-B and B-vs-A (each duel already swaps
          // seats between its two legs, so this also flips who holds
          // Seat 1 priority first).
          [[roster[i], roster[j]], [roster[j], roster[i]]].forEach(pair => {
            const log = BA.runDuel(seed, BA.makeBot(pair[0].id), BA.makeBot(pair[1].id));
            duels.push({ seed, a: pair[0].id, b: pair[1].id,
                         totals: log.totals, winner: log.winner, hash: log.hash });
            const rows = [table[pair[0].id], table[pair[1].id]];
            rows.forEach((row, k) => {
              row.played += 1;
              row.scoreFor += log.totals[k];
              row.ordersWon += log.legs[0].wins[k === 0 ? 0 : 1] +
                               log.legs[1].wins[k === 0 ? 1 : 0];
            });
            if (log.winner < 0) {
              rows.forEach(r => { r.draws += 1; r.points += 1; });
            } else {
              rows[log.winner].wins += 1; rows[log.winner].points += 3;
              rows[1 - log.winner].losses += 1;
            }
          });
        }
      }
    }
    const standings = Object.values(table).map(r => Object.assign({}, r, {
      avgScore: r.played ? r.scoreFor / r.played : 0,
    })).sort((x, y) => y.points - x.points || y.avgScore - x.avgScore ||
                        y.ordersWon - x.ordersWon || x.name.localeCompare(y.name));
    return { baseSeed, seedsPerPair, standings, duels };
  }

  // Flatten a duel log into per-order outcomes from one bot's viewpoint,
  // so two versions can be diffed order by order.
  function outcomesFor(log, side) {
    const out = [];
    log.legs.forEach(leg => {
      const seat = leg.seats[0] === log.bots[side].id &&
                   (side === 0 ? leg.leg === 1 : leg.leg === 2) ? 0 : 1;
      leg.events.forEach(ev => {
        out.push({
          leg: leg.leg, n: ev.n, size: ev.size, ceiling: ev.ceiling,
          myBid: ev.bids[seat], oppBid: ev.bids[1 - seat],
          won: ev.winner === seat, profit: ev.winner === seat ? ev.profit : 0,
          winnerName: ev.winner < 0 ? 'nobody'
            : log.bots[ev.winner === seat ? side : 1 - side].name,
        });
      });
    });
    return out;
  }

  function compareVersions(botId, versionX, versionY, opponentIds, seeds) {
    const rows = [];
    const changed = [];
    let totalX = 0, totalY = 0, winsX = 0, winsY = 0, drawsX = 0, drawsY = 0;
    opponentIds.forEach(oppId => {
      seeds.forEach(seed => {
        const logX = BA.runDuel(seed, BA.makeBot(botId, versionX), BA.makeBot(oppId));
        const logY = BA.runDuel(seed, BA.makeBot(botId, versionY), BA.makeBot(oppId));
        totalX += logX.totals[0]; totalY += logY.totals[0];
        if (logX.winner === 0) winsX++; else if (logX.winner < 0) drawsX++;
        if (logY.winner === 0) winsY++; else if (logY.winner < 0) drawsY++;
        rows.push({ opponent: BA.botById(oppId).name, opponentId: oppId, seed,
          scoreX: logX.totals[0], oppX: logX.totals[1],
          scoreY: logY.totals[0], oppY: logY.totals[1],
          hashX: logX.hash, hashY: logY.hash });
        const ox = outcomesFor(logX, 0), oy = outcomesFor(logY, 0);
        ox.forEach((a, k) => {
          const b = oy[k];
          if (a.won !== b.won || a.profit !== b.profit || a.myBid !== b.myBid) {
            changed.push({ opponent: BA.botById(oppId).name, seed,
              leg: a.leg, n: a.n, size: a.size, ceiling: a.ceiling,
              bidX: a.myBid, bidY: b.myBid, oppBid: a.oppBid,
              profitX: a.profit, profitY: b.profit,
              note: a.won && !b.won ? 'won in X, lost in Y'
                  : !a.won && b.won ? 'lost in X, won in Y'
                  : 'same winner, different price' });
          }
        });
      });
    });
    return { botId, versionX, versionY, rows, changed,
             totalX, totalY, winsX, winsY, drawsX, drawsY,
             duels: rows.length };
  }

  // Duel log export / import (Developer page). Export is the full log as
  // JSON; import parses, replays from the seed and checks the hash.
  function exportDuelLog(log) { return JSON.stringify(log, null, 2); }
  function importDuelLog(text) {
    let log;
    try { log = JSON.parse(text); }
    catch (e) { return { ok: false, why: 'not valid JSON: ' + e.message }; }
    if (!log || log.app !== 'BotArena' || !Array.isArray(log.legs)) {
      return { ok: false, why: 'JSON parsed, but it is not a BotArena duel log' };
    }
    const check = BA.verifyDuelLog(log, BA.makeBot);
    return { ok: check.ok, why: check.why, log, expected: check.expected };
  }

  Object.assign(BA, { runLeaderboard, compareVersions, outcomesFor,
                      exportDuelLog, importDuelLog });
})();
