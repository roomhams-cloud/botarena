// BotArena UI — wires the five screens to the duel engine.
// All five screens are driven by the real engine in src/engine.js: the Arena
// reveals a duel play by play, Replay steps through a finished log, the
// Leaderboard runs a real round-robin, Version Comparison runs real duels,
// and the Developer page exports and imports real duel logs.
//
// Screenshot presets: the page reads query parameters on load, so a
// screenshot can open one exact state, e.g.
//   ?screen=arena&seed=botarena-7&botA=Sprint&botB=Marge&step=12
//   ?screen=replay&seed=botarena-7&botA=Sprint&botB=Marge&step=37
//   ?screen=board&leagueSeed=league-1
//   ?screen=compare&bot=Sprint

import { playDuel, verifyDuelLog, START_CAPACITY } from './engine.js';
import { BOTS, BOT_NAMES, makeBot } from './bots.js';
import { roundRobin, compareVersions } from './league.js';

const $ = (id) => document.getElementById(id);
const TOTAL_PLAYS = 60; // 2 legs x 30 orders

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

function showScreen(name) {
  for (const button of document.querySelectorAll('#tabs button')) {
    button.classList.toggle('active', button.dataset.screen === name);
  }
  for (const section of document.querySelectorAll('section.screen')) {
    section.classList.toggle('active', section.id === `screen-${name}`);
  }
}

for (const button of document.querySelectorAll('#tabs button')) {
  button.addEventListener('click', () => showScreen(button.dataset.screen));
}

function fillBotSelect(select, selected) {
  for (const name of BOT_NAMES) {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    select.appendChild(option);
  }
  if (selected) select.value = selected;
}

// ---------------------------------------------------------------------------
// Shared duel rendering (Arena + Replay)
// ---------------------------------------------------------------------------

/** Per-bot score, orders won and capacity after the first `shown` plays. */
function standingAfter(log, shown) {
  const score = { [log.botA]: 0, [log.botB]: 0 };
  const won = { [log.botA]: 0, [log.botB]: 0 };
  const capacity = { [log.botA]: START_CAPACITY, [log.botB]: START_CAPACITY };
  const plays = [...log.legs[0].plays, ...log.legs[1].plays].slice(0, shown);
  if (plays.length === 0) return { score, won, capacity, currentLeg: 0 };
  const currentLeg = plays[plays.length - 1].leg;
  for (const play of plays) {
    if (play.winnerName) {
      score[play.winnerName] += play.profit;
      won[play.winnerName] += 1;
    }
  }
  // Capacity resets each leg, so only the current leg's wins count against it.
  for (const play of plays) {
    if (play.leg === currentLeg && play.winnerName) capacity[play.winnerName] -= play.size;
  }
  return { score, won, capacity, currentLeg };
}

function renderDuelId(element, log) {
  element.innerHTML = `Seed <span>${escapeHtml(log.seed)}</span> &nbsp;·&nbsp; Log hash <span class="hash">${log.hash}</span><br><span class="small">${escapeHtml(log.botA)} vs ${escapeHtml(log.botB)} — 30 orders × 2 legs · seat 0 wins ties</span>`;
}

function renderScoreboard(element, log, shown) {
  const { score, won, capacity } = standingAfter(log, shown);
  const winner = shown >= TOTAL_PLAYS ? log.winner : null;
  element.innerHTML = [log.botA, log.botB].map((name) => {
    const tag = getBotTagline(name);
    return `<div class="scorecard">
      <div class="name">${escapeHtml(name)}${winner === name ? ' — duel winner' : ''}</div>
      <div class="muted">${escapeHtml(tag)}</div>
      <div class="big">${score[name]} pts</div>
      <div class="cap">capacity left: ${capacity[name]} / ${START_CAPACITY}</div>
      <div class="cap">orders won: ${won[name]} of ${shown}</div>
    </div>`;
  }).join('');
}

function getBotTagline(name) {
  const base = name.replace(/ v[12]$/, '');
  const bot = BOTS.find((b) => b.name === base);
  return bot ? bot.tagline : '';
}

function renderOrderNow(element, log, shown) {
  const plays = [...log.legs[0].plays, ...log.legs[1].plays];
  if (shown === 0) {
    element.innerHTML = `<div class="order-line">Duel ready — press Step or Play to play the first order.</div>
      <div class="muted">30 orders per leg, two legs, seats swapped. Lowest valid bid wins each order.</div>`;
    return;
  }
  if (shown >= TOTAL_PLAYS) {
    element.innerHTML = `<div class="order-line">Duel finished — ${escapeHtml(log.result)}.</div>
      <div class="bids">${escapeHtml(log.botA)} ${log.totals[0]} pts · ${escapeHtml(log.botB)} ${log.totals[1]} pts</div>
      <div class="why">Final score after 60 orders. Open the Replay tab to step through any order again.</div>`;
    return;
  }
  const play = plays[shown]; // the next order to be played
  const next = plays[shown - 1]; // the order just played
  element.innerHTML = `<div class="order-line">Next: leg ${play.leg + 1}, order ${play.index + 1} of 30 — size ${play.size}, ceiling ${play.ceiling}, cost ${play.cost}</div>
    <div class="bids">Last order (leg ${next.leg + 1}, #${next.index + 1}): ${escapeHtml(log.legs[next.leg].seats[0])} bid ${bidText(next.bids[0])} · ${escapeHtml(log.legs[next.leg].seats[1])} bid ${bidText(next.bids[1])}</div>
    <div class="why">${escapeHtml(next.why)}${next.winnerName ? ` — ${escapeHtml(next.winnerName)} earns ${next.profit} pts.` : ''}</div>`;
}

function bidText(bid) {
  return bid === null || bid === undefined ? 'pass' : String(bid);
}

function renderDuelTable(tbody, log, shown) {
  const plays = [...log.legs[0].plays, ...log.legs[1].plays];
  tbody.innerHTML = plays.map((play, i) => {
    const seats = log.legs[play.leg].seats;
    const isCurrent = i === shown - 1;
    const rowClass = isCurrent ? 'current' : '';
    const winnerCell = play.winnerName === null
      ? '<span class="loser">nobody</span>'
      : `<span class="winner">${escapeHtml(play.winnerName)}</span>`;
    return `<tr class="${rowClass}">
      <td>${play.leg + 1}</td><td>${play.index + 1}</td><td>${play.size}</td>
      <td>${play.ceiling}</td><td>${play.cost}</td>
      <td>${bidText(play.bids[0])}${play.valid[0] ? '' : ' ✗'}</td>
      <td>${bidText(play.bids[1])}${play.valid[1] ? '' : ' ✗'}</td>
      <td>${winnerCell}</td><td class="num">${play.winnerName ? play.profit : '—'}</td>
      <td>${play.capacityAfter[0]} / ${play.capacityAfter[1]}</td>
      <td class="num">${play.scoreAfter[0]} / ${play.scoreAfter[1]}</td>
    </tr>`;
  }).join('');
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// ---------------------------------------------------------------------------
// 1. Arena — live duel
// ---------------------------------------------------------------------------

const arena = {
  log: null,
  shown: 0,
  timer: null,
};

function arenaNewDuel() {
  const botA = $('arena-bot-a').value;
  const botB = $('arena-bot-b').value;
  const seed = $('arena-seed').value.trim() || 'botarena-7';
  arena.log = playDuel(makeBot(botA), makeBot(botB), seed);
  arena.shown = 0;
  arenaStop();
  $('arena-result').textContent = '';
  renderArena();
}

function renderArena() {
  const log = arena.log;
  if (!log) return;
  renderDuelId($('arena-duel-id'), log);
  renderScoreboard($('arena-scoreboard'), log, arena.shown);
  renderOrderNow($('arena-order-now'), log, arena.shown);
  renderDuelTable($('arena-table').querySelector('tbody'), log, arena.shown);
  $('arena-progress').textContent = `Played ${arena.shown} of ${TOTAL_PLAYS} orders` +
    (arena.shown >= TOTAL_PLAYS ? ` — ${log.result}.` : '.');
  if (arena.shown >= TOTAL_PLAYS) {
    $('arena-result').textContent = `Duel finished: ${log.result} — ${log.botA} ${log.totals[0]} pts, ${log.botB} ${log.totals[1]} pts. Log hash ${log.hash}.`;
    arenaStop();
  }
  $('arena-step').disabled = arena.shown >= TOTAL_PLAYS;
  $('arena-play').disabled = arena.shown >= TOTAL_PLAYS;
}

function arenaStep(delta) {
  if (!arena.log) arenaNewDuel();
  arena.shown = Math.max(0, Math.min(TOTAL_PLAYS, arena.shown + delta));
  renderArena();
}

function arenaPlay() {
  if (!arena.log) arenaNewDuel();
  if (arena.shown >= TOTAL_PLAYS) return;
  arenaStop();
  arena.timer = setInterval(() => {
    arena.shown += 1;
    renderArena();
    if (arena.shown >= TOTAL_PLAYS) arenaStop();
  }, 650);
}

function arenaStop() {
  if (arena.timer !== null) {
    clearInterval(arena.timer);
    arena.timer = null;
  }
}

$('arena-new').addEventListener('click', arenaNewDuel);
$('arena-play').addEventListener('click', arenaPlay);
$('arena-pause').addEventListener('click', arenaStop);
$('arena-step').addEventListener('click', () => { arenaStop(); arenaStep(1); });
$('arena-step-back').addEventListener('click', () => { arenaStop(); arenaStep(-1); });

// ---------------------------------------------------------------------------
// 2. Replay — step through a finished duel
// ---------------------------------------------------------------------------

const replay = {
  log: null,
  shown: 0,
};

function replayLoad(botA, botB, seed) {
  replay.log = playDuel(makeBot(botA), makeBot(botB), seed);
  replay.shown = 0;
  renderReplay();
}

function replayLoadLog(log) {
  replay.log = log;
  replay.shown = 0;
  $('replay-bot-a').value = BOT_NAMES.includes(log.botA) ? log.botA : BOT_NAMES[0];
  $('replay-bot-b').value = BOT_NAMES.includes(log.botB) ? log.botB : BOT_NAMES[1];
  $('replay-seed').value = log.seed;
  renderReplay();
}

function renderReplay() {
  const log = replay.log;
  if (!log) return;
  renderDuelId($('replay-duel-id'), log);
  const ok = verifyDuelLog(log);
  $('replay-check').textContent = ok
    ? `✓ Log hash verified: re-running seed "${log.seed}" with ${log.botA} vs ${log.botB} reproduces this exact log (hash ${log.hash}).`
    : `⚠ Log hash does NOT match — this log was edited or is not from this seed and these bots.`;
  renderScoreboard($('replay-scoreboard'), log, replay.shown);
  // Replay shows the order being viewed, with its reason, front and centre.
  const plays = [...log.legs[0].plays, ...log.legs[1].plays];
  const el = $('replay-order-now');
  if (replay.shown === 0) {
    el.innerHTML = `<div class="order-line">At the start — no orders played yet.</div>
      <div class="muted">Step forward to see each order, both bids, and why it was won or lost.</div>`;
  } else {
    const play = plays[replay.shown - 1];
    const seats = log.legs[play.leg].seats;
    el.innerHTML = `<div class="order-line">Leg ${play.leg + 1}, order ${play.index + 1} of 30 — size ${play.size}, ceiling ${play.ceiling}, cost ${play.cost}</div>
      <div class="bids">${escapeHtml(seats[0])} bid ${bidText(play.bids[0])}${play.valid[0] ? '' : ` (invalid: ${escapeHtml(play.reasons[0])})`} ·
      ${escapeHtml(seats[1])} bid ${bidText(play.bids[1])}${play.valid[1] ? '' : ` (invalid: ${escapeHtml(play.reasons[1])})`}</div>
      <div class="why">Why: ${escapeHtml(play.why)}${play.winnerName ? ` — ${escapeHtml(play.winnerName)} earns ${play.profit} pts, capacity ${play.capacityAfter[0]} / ${play.capacityAfter[1]}.` : ' — the order goes to nobody.'}</div>`;
  }
  renderDuelTable($('replay-table').querySelector('tbody'), log, replay.shown);
  $('replay-slider').value = String(replay.shown);
  $('replay-slider').max = String(TOTAL_PLAYS);
}

function replayStepTo(n) {
  if (!replay.log) replayLoad($('replay-bot-a').value, $('replay-bot-b').value, $('replay-seed').value.trim() || 'botarena-7');
  replay.shown = Math.max(0, Math.min(TOTAL_PLAYS, n));
  renderReplay();
}

$('replay-load').addEventListener('click', () => {
  replayLoad($('replay-bot-a').value, $('replay-bot-b').value, $('replay-seed').value.trim() || 'botarena-7');
});
$('replay-first').addEventListener('click', () => replayStepTo(0));
$('replay-back').addEventListener('click', () => replayStepTo(replay.shown - 1));
$('replay-fwd').addEventListener('click', () => replayStepTo(replay.shown + 1));
$('replay-last').addEventListener('click', () => replayStepTo(TOTAL_PLAYS));
$('replay-slider').addEventListener('input', (event) => replayStepTo(Number(event.target.value)));

// ---------------------------------------------------------------------------
// 3. Leaderboard — round-robin
// ---------------------------------------------------------------------------

function renderBoard() {
  const seedBase = $('board-seed').value.trim() || 'league-1';
  const { duels, table } = roundRobin(seedBase);
  $('board-table').querySelector('tbody').innerHTML = table.map((row) => `<tr>
    <td>${row.place}</td><td><strong>${escapeHtml(row.name)}</strong></td>
    <td class="num">${row.wins}</td><td class="num">${row.draws}</td><td class="num">${row.losses}</td>
    <td class="num"><strong>${row.points}</strong></td>
    <td class="num">${row.avgScore.toFixed(1)}</td>
    <td class="num">${row.totalScore}</td><td class="num">${row.duels}</td>
  </tr>`).join('');
  $('board-duels').querySelector('tbody').innerHTML = duels.map((d) => `<tr>
    <td>${escapeHtml(d.seed)}</td><td>${escapeHtml(d.first)}</td><td>${escapeHtml(d.second)}</td>
    <td class="num">${d.log.totals[0]} – ${d.log.totals[1]}</td>
    <td>${d.log.winner === null ? 'draw' : escapeHtml(d.log.winner)}</td>
    <td>${d.log.hash}</td>
  </tr>`).join('');
}

$('board-run').addEventListener('click', renderBoard);

// ---------------------------------------------------------------------------
// 4. Version comparison
// ---------------------------------------------------------------------------

function renderCompare() {
  const bot = $('compare-bot').value;
  const vx = $('compare-vx').value;
  const vy = $('compare-vy').value;
  const result = compareVersions(bot, vx, vy);
  $('compare-th-x').textContent = `${vx} score`;
  $('compare-th-y').textContent = `${vy} score`;
  $('compare-summary').innerHTML = `<div class="panel">
    <strong>${escapeHtml(bot)} ${vx} vs ${vx === vy ? '(same version)' : vy}</strong> —
    ${escapeHtml(result.verdict)}.<br>
    Total score: ${vx} ${result.totalScoreX} pts (${result.winsX} wins, ${result.drawsX} draws) ·
    ${vy} ${result.totalScoreY} pts (${result.winsY} wins, ${result.drawsY} draws) ·
    difference <strong>${result.scoreDiff >= 0 ? '+' : ''}${result.scoreDiff} pts</strong>.<br>
    <span class="muted">9 duels each (3 opponents × 3 seeds). ${result.changedCount} order result(s) changed between the versions.</span>
  </div>`;
  $('compare-table').querySelector('tbody').innerHTML = result.rows.map((row) => `<tr>
    <td>${escapeHtml(row.opponent)}</td><td>${escapeHtml(row.seed)}</td>
    <td class="num">${row.scoreX}</td><td class="num">${row.scoreY}</td>
    <td class="num">${row.oppScoreX} / ${row.oppScoreY}</td>
    <td>${escapeHtml(row.outcomeX)} → ${escapeHtml(row.outcomeY)}</td>
  </tr>`).join('');
  $('compare-changed-title').textContent = `Orders where the result changed (${result.changedCount})`;
  const body = $('compare-changed').querySelector('tbody');
  if (result.changedOrders.length === 0) {
    body.innerHTML = `<tr><td colspan="8">No order changed result between ${vx} and ${vy} on these seeds.</td></tr>`;
  } else {
    body.innerHTML = result.changedOrders.map((c) => `<tr>
      <td>${escapeHtml(c.opponent)}</td><td>${escapeHtml(c.seed)}</td><td>${c.leg + 1}</td><td>${c.index + 1}</td>
      <td>${c.size}</td><td>${c.ceiling}</td>
      <td>${c.before.winner === null ? 'nobody' : escapeHtml(c.before.winner)} (${c.before.profit} pts) — bids ${c.before.bids.map(bidText).join(' / ')}</td>
      <td>${c.after.winner === null ? 'nobody' : escapeHtml(c.after.winner)} (${c.after.profit} pts) — bids ${c.after.bids.map(bidText).join(' / ')}</td>
    </tr>`).join('');
  }
}

$('compare-run').addEventListener('click', renderCompare);

// ---------------------------------------------------------------------------
// 5. Developer — export / import a duel log
// ---------------------------------------------------------------------------

function currentLog() {
  return arena.log || replay.log;
}

function exportCurrentLog() {
  const log = currentLog();
  const text = $('dev-export-text');
  if (!log) {
    text.value = 'No duel loaded yet — open the Arena and start a duel first.';
    return;
  }
  const json = JSON.stringify(log, null, 2);
  text.value = json;
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `botarena-duel-${log.seed}-${log.botA}-vs-${log.botB}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

$('dev-export').addEventListener('click', exportCurrentLog);
$('dev-copy').addEventListener('click', () => {
  const text = $('dev-export-text');
  if (!text.value) exportCurrentLog();
  text.select();
  document.execCommand('copy');
});

$('dev-import-file').addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => { $('dev-import-text').value = String(reader.result || ''); };
  reader.readAsText(file);
});

$('dev-import').addEventListener('click', () => {
  const status = $('dev-import-status');
  let log;
  try {
    log = JSON.parse($('dev-import-text').value);
  } catch (err) {
    status.textContent = `Could not parse that JSON: ${err.message}`;
    return;
  }
  if (!log || log.game !== 'BotArena' || !Array.isArray(log.legs) || log.legs.length !== 2) {
    status.textContent = 'That JSON is not a BotArena duel log (needs game "BotArena" and 2 legs).';
    return;
  }
  if (!verifyDuelLog(log)) {
    status.textContent = 'Hash check failed: this log does not match its seed and bots — it may have been edited.';
    return;
  }
  showScreen('replay');
  replayLoadLog(log);
  status.textContent = `Imported duel ${log.botA} vs ${log.botB}, seed ${log.seed}, hash ${log.hash} — open in Replay.`;
});

// ---------------------------------------------------------------------------
// Setup + screenshot presets
// ---------------------------------------------------------------------------

fillBotSelect($('arena-bot-a'), 'Sprint');
fillBotSelect($('arena-bot-b'), 'Marge');
fillBotSelect($('replay-bot-a'), 'Sprint');
fillBotSelect($('replay-bot-b'), 'Marge');
fillBotSelect($('compare-bot'), 'Sprint');

function applyShotParams() {
  const params = new URLSearchParams(window.location.search);
  const screen = params.get('screen');
  const seed = params.get('seed');
  const botA = params.get('botA');
  const botB = params.get('botB');
  const step = params.get('step');
  if (botA && BOT_NAMES.includes(botA)) {
    $('arena-bot-a').value = botA;
    $('replay-bot-a').value = botA;
  }
  if (botB && BOT_NAMES.includes(botB)) {
    $('arena-bot-b').value = botB;
    $('replay-bot-b').value = botB;
  }
  if (seed) {
    $('arena-seed').value = seed;
    $('replay-seed').value = seed;
  }
  if (!screen) {
    arenaNewDuel();
    return;
  }
  showScreen(screen);
  if (screen === 'arena') {
    arenaNewDuel();
    if (step !== null) arenaStep(Number(step));
  } else if (screen === 'replay') {
    replayLoad($('replay-bot-a').value, $('replay-bot-b').value, $('replay-seed').value);
    if (step !== null) replayStepTo(Number(step));
  } else if (screen === 'board') {
    const leagueSeed = params.get('leagueSeed');
    if (leagueSeed) $('board-seed').value = leagueSeed;
    renderBoard();
  } else if (screen === 'compare') {
    const bot = params.get('bot');
    if (bot && BOT_NAMES.includes(bot)) $('compare-bot').value = bot;
    renderCompare();
  }
}

applyShotParams();
