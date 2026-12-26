// BotArena app: five screens over one deterministic engine.
// Arena and Replay share a duel player (step 0..60 across both legs);
// Leaderboard, Compare and Developer call the same runDuel the Arena uses.
(function () {
  'use strict';
  const BA = window.BotArena;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- sound (synthesized, no assets) ----------
  let audio = null, soundOn = true;
  function tone(freq, dur, type, gain) {
    if (!soundOn) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(gain || 0.06, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g).connect(audio.destination);
      o.start(); o.stop(audio.currentTime + dur);
    } catch (e) { /* audio is decoration */ }
  }
  const sfx = {
    reveal: () => { tone(660, 0.12, 'triangle'); setTimeout(() => tone(880, 0.14, 'triangle'), 70); },
    win: () => tone(1175, 0.2, 'sine', 0.07),
    dead: () => tone(196, 0.25, 'sawtooth', 0.03),
    click: () => tone(440, 0.05, 'square', 0.02),
  };
  $('soundBtn').onclick = () => {
    soundOn = !soundOn;
    $('soundBtn').textContent = soundOn ? 'Sound on' : 'Sound off';
  };

  // ---------- selectors ----------
  function fillBotSelect(sel, selected) {
    sel.innerHTML = BA.BOT_ROSTER.map(b =>
      '<option value="' + b.id + '"' + (b.id === selected ? ' selected' : '') + '>' +
      esc(b.name) + ' — ' + esc(b.tagline) + '</option>').join('');
  }
  fillBotSelect($('botA'), 'taktik'); fillBotSelect($('botB'), 'sprint');
  fillBotSelect($('repBotA'), 'taktik'); fillBotSelect($('repBotB'), 'sprint');
  fillBotSelect($('cmpBot'), 'taktik');
  fillBotSelect($('devBot'), 'taktik'); fillBotSelect($('devOpp'), 'marge');

  // ---------- duel player (shared by Arena + Replay) ----------
  // A position is 0..60: events revealed so far across leg 1 then leg 2.
  function flatEvents(log) {
    const out = [];
    log.legs.forEach(leg => leg.events.forEach(ev => out.push({ leg, ev })));
    return out;
  }
  function totalsAt(log, pos) {
    // totals[0] is bot A's running total, totals[1] bot B's.
    let a = 0, b = 0;
    flatEvents(log).slice(0, pos).forEach(({ leg, ev }) => {
      if (ev.winner < 0) return;
      const winnerIsA = (leg.leg === 1 && ev.winner === 0) ||
                        (leg.leg === 2 && ev.winner === 1);
      if (winnerIsA) a += ev.profit; else b += ev.profit;
    });
    return [a, b];
  }
  function botCardHtml(botDef, seatLabel, priority, bid, revealed, isWinner,
                       score, capacity, wins) {
    const bidHtml = !revealed
      ? '<div class="envelope" title="Sealed bid">&#9993;</div><div class="bid-label">sealed bid</div>'
      : bid === null
        ? '<div class="envelope revealed pass">PASS</div><div class="bid-label">no bid</div>'
        : '<div class="envelope revealed">' + bid + '</div><div class="bid-label">bid</div>';
    return '<div class="bot-glyph" style="background:' + botDef.color + '">' + botDef.glyph + '</div>' +
      '<div class="bot-name">' + esc(botDef.name) + '</div>' +
      '<div class="bot-tag">' + esc(botDef.tagline) + '</div>' +
      '<span class="seat-tag' + (priority ? ' priority' : '') + '">' + seatLabel +
        (priority ? ' &middot; tie priority' : '') + '</span>' + bidHtml +
      '<div class="score-line"><span>score <b>' + score + '</b></span>' +
      '<span>orders won <b>' + wins + '</b></span></div>' +
      '<div class="cap-bar"><div class="cap-fill" style="width:' +
        Math.round(capacity / BA.START_CAPACITY * 100) + '%;background:' + botDef.color + '"></div></div>' +
      '<div class="cap-text">capacity ' + capacity + ' / ' + BA.START_CAPACITY + '</div>';
  }
  function orderCardHtml(order, label) {
    if (!order) {
      return '<div class="order-title">Next order</div><div class="order-size">?</div>' +
        '<div class="crates"></div><div class="order-nums"><div>ceiling<b>—</b></div>' +
        '<div>cost<b>—</b></div></div>';
    }
    return '<div class="order-title">' + label + '</div>' +
      '<div class="order-size">' + order.size + '<small> capacity</small></div>' +
      '<div class="crates">' + '▦'.repeat(order.size) + '</div>' +
      '<div class="order-nums"><div>ceiling<b>' + order.ceiling + '</b></div>' +
      '<div>cost<b>' + order.cost + '</b></div>' +
      '<div>surplus<b>' + (order.ceiling - order.cost) + '</b></div></div>';
  }

  function makePlayer(prefix) {
    return { prefix, log: null, pos: 0, timer: null,
             els: prefix === 'arena'
               ? { cardA: $('cardA'), cardB: $('cardB'), order: $('orderCard'),
                   verdict: $('verdict'), leg: $('legBadge'), ord: $('orderBadge'),
                   scrub: $('scrub'), log: $('logList'), play: $('playBtn') }
               : { cardA: $('repCardA'), cardB: $('repCardB'), order: $('repOrderCard'),
                   verdict: $('repWhy'), leg: $('repLegBadge'), ord: $('repOrderBadge'),
                   scrub: $('repScrub'), log: $('repLogList'), play: $('repPlayBtn') } };
  }
  const arena = makePlayer('arena');
  const replay = makePlayer('replay');

  function renderPlayer(p) {
    const log = p.log; if (!log) return;
    const flat = flatEvents(log);
    const pos = Math.max(0, Math.min(60, p.pos));
    const cur = pos > 0 ? flat[pos - 1] : null;
    const next = pos < 60 ? flat[pos] : null;
    const shown = cur || next;
    const legNo = shown ? shown.leg.leg : 2;
    // Seat occupants this leg: leg1 A/B, leg2 B/A.
    const seatBots = legNo === 1 ? [log.bots[0], log.bots[1]] : [log.bots[1], log.bots[0]];
    const totals = totalsAt(log, pos);
    const totalOf = bot => bot.id === log.bots[0].id ? totals[0] : totals[1];
    // capacity + wins within the current leg, up to pos
    const legEvents = flat.slice(0, pos).filter(f => f.leg.leg === legNo);
    const cap = [BA.START_CAPACITY, BA.START_CAPACITY], wins = [0, 0];
    legEvents.forEach(({ ev }) => {
      if (ev.winner >= 0) { cap[ev.winner] -= ev.size; wins[ev.winner] += 1; }
    });
    const ev = cur && cur.leg.leg === legNo ? cur.ev : null;
    [0, 1].forEach(seat => {
      const def = BA.botById(seatBots[seat].id);
      const el = seat === 0 ? p.els.cardA : p.els.cardB;
      el.innerHTML = botCardHtml(def, 'Seat ' + (seat + 1), seat === 0,
        ev ? ev.bids[seat] : null, !!ev, ev && ev.winner === seat,
        totalOf(seatBots[seat]), cap[seat], wins[seat]);
      el.classList.toggle('winner', !!(ev && ev.winner === seat));
    });
    const orderShown = ev || (next && next.leg.leg === legNo ? next.ev : null);
    p.els.order.innerHTML = orderCardHtml(orderShown,
      ev ? 'Order ' + ev.n + ' of 30' : 'Up next');
    p.els.leg.textContent = 'Leg ' + legNo + ' of 2' +
      (legNo === 2 ? ' · seats swapped' : '');
    p.els.ord.textContent = pos === 60 ? 'Duel complete'
      : 'Order ' + Math.min(30, (pos % 30) + (pos % 30 === 0 && pos > 0 ? 0 : 0)) +
        ' revealed · ' + pos + ' / 60';
    if (pos === 0) {
      p.els.verdict.textContent = log.bots[0].name + ' vs ' + log.bots[1].name +
        ' on seed "' + log.seed + '". Press Play — bids stay sealed until both are in.';
    } else if (pos === 60) {
      p.els.verdict.innerHTML = log.winner < 0
        ? '<b>Draw ' + log.totals[0] + ' – ' + log.totals[1] + '.</b> Identical totals after both legs.'
        : '<b>' + esc(log.bots[log.winner].name) + ' wins the duel ' +
          log.totals[log.winner] + ' – ' + log.totals[1 - log.winner] + '.</b> ' +
          'Leg 1: ' + log.legs[0].scores.join(' – ') + ' · Leg 2 (swapped): ' +
          log.legs[1].scores.join(' – ') + '.';
    } else if (ev) {
      p.els.verdict.textContent = 'Leg ' + ev.leg + ', order ' + ev.n + ': ' + ev.reason;
    }
    p.els.scrub.value = pos;
    // log rows
    p.els.log.innerHTML = flat.map(({ leg, ev: e }, i) => {
      const aSeat = leg.leg === 1 ? 0 : 1;
      const cls = e.winner < 0 ? '' : (e.winner === aSeat ? 'win-a' : 'win-b');
      const who = e.winner < 0 ? 'nobody'
        : esc(log.bots[e.winner === aSeat ? 0 : 1].name) + ' +' + e.profit;
      return '<button class="log-row' + (i === pos - 1 ? ' now' : '') +
        '" data-pos="' + (i + 1) + '"><b>L' + leg.leg + ' #' + e.n + '</b> ' +
        'size ' + e.size + ' ceil ' + e.ceiling + ' · bids ' +
        (e.bids[0] === null ? 'pass' : e.bids[0]) + ' / ' +
        (e.bids[1] === null ? 'pass' : e.bids[1]) +
        ' → <span class="' + cls + '">' + who + '</span></button>';
    }).join('');
    p.els.log.querySelectorAll('.log-row').forEach(row => {
      row.onclick = () => { stopPlayer(p); p.pos = +row.dataset.pos; renderPlayer(p); };
    });
    const nowRow = p.els.log.querySelector('.log-row.now');
    if (nowRow) p.els.log.scrollTop = nowRow.offsetTop - p.els.log.clientHeight / 2;
    if (p === arena) { renderChart(); renderStrip(); }
  }
  function stopPlayer(p) {
    if (p.timer) { clearInterval(p.timer); p.timer = null; }
    p.els.play.innerHTML = '&#9654; Play';
  }
  function stepPlayer(p, delta, silent) {
    const before = p.pos;
    p.pos = Math.max(0, Math.min(60, p.pos + delta));
    if (p.pos !== before && !silent) {
      const flat = flatEvents(p.log);
      const ev = delta > 0 ? flat[p.pos - 1].ev : null;
      if (ev) { sfx.reveal(); if (ev.winner < 0) sfx.dead(); else sfx.win(); }
      else sfx.click();
    }
    renderPlayer(p);
  }
  function togglePlay(p, intervalMs) {
    if (p.timer) { stopPlayer(p); return; }
    if (p.pos >= 60) p.pos = 0;
    p.els.play.innerHTML = '&#10073;&#10073; Pause';
    p.timer = setInterval(() => {
      stepPlayer(p, 1);
      if (p.pos >= 60) stopPlayer(p);
    }, intervalMs);
  }

  // ---------- arena wiring ----------
  function newArenaDuel() {
    stopPlayer(arena);
    const seed = $('seedInput').value.trim() || 'arena-7';
    arena.log = BA.runDuel(seed, BA.makeBot($('botA').value), BA.makeBot($('botB').value));
    arena.pos = 0;
    $('arenaSeed').textContent = seed;
    $('arenaHash').textContent = arena.log.hash;
    renderPlayer(arena);
  }
  $('newDuelBtn').onclick = newArenaDuel;
  $('botA').onchange = newArenaDuel; $('botB').onchange = newArenaDuel;
  $('seedInput').onchange = newArenaDuel;
  $('diceBtn').onclick = () => {
    $('seedInput').value = 'seed-' + Math.floor(Math.random() * 100000);
    newArenaDuel();
  };
  $('playBtn').onclick = () => togglePlay(arena, +$('speedSel').value);
  $('stepBtn').onclick = () => { stopPlayer(arena); stepPlayer(arena, 1); };
  $('stepBackBtn').onclick = () => { stopPlayer(arena); stepPlayer(arena, -1); };
  $('scrub').oninput = e => { stopPlayer(arena); arena.pos = +e.target.value; renderPlayer(arena); };
  $('speedSel').onchange = () => { if (arena.timer) { stopPlayer(arena); togglePlay(arena, +$('speedSel').value); } };
  $('openReplayBtn').onclick = () => {
    $('repBotA').value = arena.log.bots[0].id;
    $('repBotB').value = arena.log.bots[1].id;
    $('repSeed').value = arena.log.seed;
    loadReplay();
    switchScreen('replay');
  };
  $('exportBtn').onclick = () => {
    $('logJson').value = BA.exportDuelLog(arena.log);
    switchScreen('developer');
    $('importResult').textContent = 'Exported the current duel (' + arena.log.hash +
      '). Import it back to watch the hash verify.';
  };

  function renderStrip() {
    const log = arena.log; if (!log) return;
    const legNo = arena.pos > 30 ? 2 : 1;
    const leg = log.legs[legNo - 1];
    $('orderStrip').innerHTML = leg.events.map((ev, i) => {
      const idx = (legNo - 1) * 30 + i;
      const done = idx < arena.pos;
      const aSeat = legNo === 1 ? 0 : 1;
      const cls = !done ? '' : ev.winner < 0 ? 'dead'
        : (ev.winner === aSeat ? 'done-a' : 'done-b');
      return '<button class="' + cls + (idx === arena.pos - 1 ? ' now' : '') +
        '" data-pos="' + (idx + 1) + '" title="Order ' + ev.n + ': size ' + ev.size +
        ', ceiling ' + ev.ceiling + '">' + ev.n + '</button>';
    }).join('');
    $('orderStrip').querySelectorAll('button').forEach(b => {
      b.onclick = () => { stopPlayer(arena); arena.pos = +b.dataset.pos; renderPlayer(arena); };
    });
  }
  function renderChart() {
    const log = arena.log; if (!log) return;
    const cv = $('scoreChart'), ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height, pad = 26;
    ctx.clearRect(0, 0, W, H);
    const series = [[], []];
    for (let pos = 0; pos <= 60; pos++) {
      const t = totalsAt(log, pos);
      series[0].push(t[0]); series[1].push(t[1]);
    }
    const maxY = Math.max(20, ...series[0], ...series[1]) * 1.12;
    ctx.strokeStyle = 'rgba(154,167,212,.35)'; ctx.lineWidth = 1;
    [0, 0.5, 1].forEach(f => {
      const y = H - pad - f * (H - pad * 1.4);
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - 10, y); ctx.stroke();
      ctx.fillStyle = '#9aa7d4'; ctx.font = '12px sans-serif';
      ctx.fillText(String(Math.round(maxY * f)), 2, y + 4);
    });
    const x = i => pad + i / 60 * (W - pad - 14);
    const y = v => H - pad - v / maxY * (H - pad * 1.4);
    // leg divider
    ctx.strokeStyle = 'rgba(255,201,94,.5)'; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(x(30), 8); ctx.lineTo(x(30), H - pad); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffc95e'; ctx.fillText('seats swap', x(30) + 6, 18);
    series.forEach((s, k) => {
      const color = BA.botById(log.bots[k].id).color;
      ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath();
      s.slice(0, arena.pos + 1).forEach((v, i) => i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v)));
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x(arena.pos), y(s[arena.pos]), 5, 0, 7); ctx.fill();
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText(log.bots[k].name + ' ' + s[arena.pos], x(arena.pos) + 10, y(s[arena.pos]) - 8);
    });
    $('chartLegend').textContent = '— ' + log.bots[0].name + ' vs ' + log.bots[1].name +
      ' · final ' + log.totals[0] + '–' + log.totals[1];
  }

  // ---------- replay wiring ----------
  function loadReplay() {
    stopPlayer(replay);
    const seed = $('repSeed').value.trim() || 'arena-7';
    replay.log = BA.runDuel(seed, BA.makeBot($('repBotA').value), BA.makeBot($('repBotB').value));
    replay.pos = 0;
    $('repSeedBig').textContent = seed;
    $('repHashBig').textContent = replay.log.hash;
    const check = BA.verifyDuelLog(replay.log, BA.makeBot);
    $('repVerify').textContent = check.ok
      ? '✓ hash verified: this seed replays to exactly this log'
      : '✗ ' + check.why;
    renderPlayer(replay);
  }
  $('repLoadBtn').onclick = loadReplay;
  $('repPlayBtn').onclick = () => togglePlay(replay, 750);
  $('repStepBtn').onclick = () => { stopPlayer(replay); stepPlayer(replay, 1); };
  $('repBackBtn').onclick = () => { stopPlayer(replay); stepPlayer(replay, -1); };
  $('repScrub').oninput = e => { stopPlayer(replay); replay.pos = +e.target.value; renderPlayer(replay); };

  // ---------- leaderboard ----------
  function runLeague() {
    const seed = $('leagueSeed').value.trim() || 'league-2026';
    const league = BA.runLeaderboard(seed, 3);
    const maxPts = Math.max(...league.standings.map(r => r.points), 1);
    $('leagueMeta').textContent = 'Seed "' + seed + '" · ' + league.duels.length +
      ' duels (each pair, both seat orders, 3 seeds) · 3 points per win, 1 per draw.';
    $('leagueTable').innerHTML =
      '<table class="league"><tr><th>#</th><th>Bot</th><th>Points</th><th></th>' +
      '<th>W</th><th>D</th><th>L</th><th>Avg score</th><th>Orders won</th></tr>' +
      league.standings.map((r, i) =>
        '<tr><td><span class="rank-badge">' + (i + 1) + '</span></td>' +
        '<td><div class="bot-cell"><span class="bot-chip" style="background:' + r.color + '">' +
          r.glyph + '</span>' + esc(r.name) + '</div></td>' +
        '<td><b>' + r.points + '</b></td>' +
        '<td><div class="pts-bar"><div class="pts-fill" style="width:' +
          Math.round(r.points / maxPts * 100) + '%;background:' + r.color + '"></div></div></td>' +
        '<td>' + r.wins + '</td><td>' + r.draws + '</td><td>' + r.losses + '</td>' +
        '<td>' + r.avgScore.toFixed(1) + '</td><td>' + r.ordersWon + '</td></tr>').join('') +
      '</table>';
    return league;
  }
  $('leagueBtn').onclick = runLeague;

  // ---------- compare ----------
  function runCompare() {
    const botId = $('cmpBot').value;
    const opponents = BA.BOT_ROSTER.filter(b => b.id !== botId).slice(0, 3).map(b => b.id);
    // Prefer the three named reference opponents when possible.
    const preferred = ['sprint', 'marge', 'taktik'].filter(id => id !== botId);
    const opps = [...new Set(preferred.concat(opponents))].slice(0, 3);
    const seeds = ['cmp-1', 'cmp-2', 'cmp-3'];
    const r = BA.compareVersions(botId, $('cmpVerX').value, $('cmpVerY').value, opps, seeds);
    const name = BA.botById(botId).name;
    const card = (ver, total, wins, draws, better) =>
      '<div class="cmp-card' + (better ? ' better' : '') + '"><h3>' + esc(name) +
      ' v' + ver + '</h3><div class="big">' + total + '</div>' +
      '<p>total points over ' + r.duels + ' duels · ' + wins + ' wins, ' + draws +
      ' draws, ' + (r.duels - wins - draws) + ' losses</p></div>';
    const delta = r.totalY - r.totalX;
    $('cmpSummary').innerHTML =
      card(r.versionX, r.totalX, r.winsX, r.drawsX, delta < 0) +
      card(r.versionY, r.totalY, r.winsY, r.drawsY, delta > 0) +
      '<div class="cmp-card"><h3>Difference</h3><div class="big">' +
      (delta > 0 ? '+' : '') + delta + '</div><p>v' + r.versionY + ' vs v' + r.versionX +
      ' on identical orders · ' + r.changed.length + ' orders changed outcome</p></div>';
    $('cmpTable').innerHTML =
      '<table class="cmp"><tr><th>Opponent</th><th>Seed</th><th>v' + r.versionX +
      ' score</th><th>v' + r.versionY + ' score</th><th>Delta</th></tr>' +
      r.rows.map(row => '<tr><td>' + esc(row.opponent) + '</td><td>' + esc(row.seed) +
        '</td><td>' + row.scoreX + ' – ' + row.oppX + '</td><td>' + row.scoreY +
        ' – ' + row.oppY + '</td><td><b>' +
        (row.scoreY - row.scoreX > 0 ? '+' : '') + (row.scoreY - row.scoreX) +
        '</b></td></tr>').join('') + '</table>';
    $('cmpChanged').innerHTML = r.changed.length ? r.changed.map(c =>
      '<div class="changed-row"><b>vs ' + esc(c.opponent) + '</b> seed ' + esc(c.seed) +
      ' · leg ' + c.leg + ' order ' + c.n + ' (size ' + c.size + ', ceiling ' + c.ceiling +
      ', opponent bid ' + (c.oppBid === null ? 'pass' : c.oppBid) + '): v' + r.versionX +
      ' bid ' + (c.bidX === null ? 'pass' : c.bidX) + ' → +' + c.profitX + '; v' +
      r.versionY + ' bid ' + (c.bidY === null ? 'pass' : c.bidY) + ' → +' + c.profitY +
      ' <span class="' + (c.profitY > c.profitX ? 'up' : c.profitY < c.profitX ? 'down' : '') +
      '">' + esc(c.note) + '</span></div>').join('')
      : '<div class="changed-row">No order changed outcome — the two versions played identically on these seeds.</div>';
    return r;
  }
  $('cmpBtn').onclick = runCompare;

  // ---------- developer ----------
  $('ifaceCode').textContent =
`// A BotArena bot: one function, sealed information only.
function myBot(state) {
  // state.order      { size: 1..5, ceiling: 8..28 }
  // state.cost       3 * size
  // state.capacity   your remaining capacity (starts at 24)
  // state.ordersLeft orders remaining in this leg, this one included
  // state.seat       0 = Seat 1 (wins equal bids), 1 = Seat 2
  // state.leg        1 or 2 (seats swap in leg 2)
  // state.history    your past orders: {n,size,ceiling,myBid,won,profit}
  // state.rng()      seeded [0,1) stream, replay-safe randomness
  if (state.capacity < state.order.size) return null;  // pass
  const surplus = state.order.ceiling - state.cost;
  if (surplus < 3) return null;                        // too thin
  return state.cost + Math.max(1, Math.round(surplus * 0.3));
}
// Return an integer bid with cost < bid <= ceiling, or null to pass.
// Anything else is treated as a pass by the engine.`;
  let devParams = {};
  function renderDevParams() {
    const def = BA.botById($('devBot').value);
    devParams = Object.assign({}, def.versions['2.0']);
    $('devParams').innerHTML = Object.keys(devParams).map(key => {
      const v = devParams[key];
      const max = Math.max(3, Math.ceil(v * 2.5 * 10) / 10);
      const step = v < 1 ? 0.01 : 0.1;
      return '<div class="param-row"><span>' + esc(key) + '</span>' +
        '<input type="range" min="0" max="' + max + '" step="' + step +
        '" value="' + v + '" data-key="' + esc(key) + '">' +
        '<output>' + v + '</output></div>';
    }).join('');
    $('devParams').querySelectorAll('input').forEach(inp => {
      inp.oninput = () => {
        devParams[inp.dataset.key] = +inp.value;
        inp.nextElementSibling.textContent = inp.value;
      };
    });
  }
  $('devBot').onchange = renderDevParams;
  $('devRunBtn').onclick = () => {
    const custom = BA.makeBot($('devBot').value, '2.0', devParams);
    const base = BA.makeBot($('devBot').value, '2.0');
    const opp = BA.makeBot($('devOpp').value);
    const seed = $('devSeed').value.trim() || 'dev-1';
    const trial = BA.runDuel(seed, custom, opp);
    const reference = BA.runDuel(seed, base, opp);
    $('devResult').innerHTML = '<b>' + esc(custom.name) + ' (custom)</b> ' +
      trial.totals[0] + ' – ' + trial.totals[1] + ' vs ' + esc(opp.name) +
      ' on seed "' + esc(seed) + '" · stock v2.0 scored ' + reference.totals[0] +
      ' on the same orders · log hash ' + trial.hash;
    sfx.win();
  };
  $('devExportBtn').onclick = () => {
    $('logJson').value = BA.exportDuelLog(arena.log);
    $('importResult').textContent = 'Exported ' + arena.log.bots[0].name + ' vs ' +
      arena.log.bots[1].name + ', seed "' + arena.log.seed + '", hash ' + arena.log.hash + '.';
  };
  $('devImportBtn').onclick = () => {
    const r = BA.importDuelLog($('logJson').value);
    if (!r.log) { $('importResult').textContent = 'Import failed: ' + r.why; sfx.dead(); return; }
    $('importResult').innerHTML = (r.ok ? '✓ <b>Verified.</b> ' : '✗ <b>Hash mismatch.</b> ') +
      esc(r.log.bots[0].name) + ' vs ' + esc(r.log.bots[1].name) + ', seed "' +
      esc(r.log.seed) + '", totals ' + r.log.totals.join(' – ') + ' — ' + esc(r.why) + '.';
    if (r.ok) {
      $('repBotA').value = r.log.bots[0].id; $('repBotB').value = r.log.bots[1].id;
      $('repSeed').value = r.log.seed; loadReplay();
    }
  };
  $('devDownloadBtn').onclick = () => {
    const blob = new Blob([$('logJson').value || BA.exportDuelLog(arena.log)],
      { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'botarena-duel-' + arena.log.seed + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // ---------- tabs, keys, tutorial ----------
  function switchScreen(name) {
    document.querySelectorAll('#tabs button').forEach(b =>
      b.classList.toggle('on', b.dataset.screen === name));
    document.querySelectorAll('.screen').forEach(s =>
      s.classList.toggle('on', s.id === 'screen-' + name));
    if (name === 'leaderboard' && !$('leagueTable').innerHTML) runLeague();
    if (name === 'compare' && !$('cmpTable').innerHTML) runCompare();
  }
  document.querySelectorAll('#tabs button').forEach(b =>
    b.onclick = () => { sfx.click(); switchScreen(b.dataset.screen); });
  document.addEventListener('keydown', e => {
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const active = document.querySelector('.screen.on').id;
    const p = active === 'screen-replay' ? replay : arena;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(p, p === arena ? +$('speedSel').value : 750); }
    if (e.key === 'ArrowRight') { stopPlayer(p); stepPlayer(p, 1); }
    if (e.key === 'ArrowLeft') { stopPlayer(p); stepPlayer(p, -1); }
  });
  const params = new URLSearchParams(location.search);
  if (!params.has('shot')) {
    try {
      if (!localStorage.getItem('botarena-seen')) $('tutorial').classList.remove('hidden');
    } catch (e) { $('tutorial').classList.remove('hidden'); }
  }
  $('tutorialBtn').onclick = () => {
    $('tutorial').classList.add('hidden');
    try { localStorage.setItem('botarena-seen', '1'); } catch (e) {}
    togglePlay(arena, +$('speedSel').value);
  };

  // ---------- boot + test hooks ----------
  newArenaDuel();
  loadReplay();
  renderDevParams();
  window.__arena = { BA, arena, replay, newArenaDuel, loadReplay,
                     runLeague, runCompare, switchScreen, stepPlayer, stopPlayer };
})();
