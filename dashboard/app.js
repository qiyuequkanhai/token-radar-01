// Token Launch Radar dashboard. Data arrives as window.RADAR from ../data.js, written by main.ts
// from the same scored board as board.json — what the page shows is what the gate checked.
// No network, no framework: filter, sort, search and the detail view are plain DOM work below.

'use strict';

const R = window.RADAR;
const rows = R.rows;
const bySlug = new Map(rows.map((r) => [r.slug, r]));
const params = new URLSearchParams(location.search);

const state = {
  q: params.get('q') || '',
  cat: params.get('cat') || 'all',
  chain: params.get('chain') || 'all',
  tier: params.get('tier') || 'all',
  sort: params.get('sort') || 'rank',
  watch: params.get('watch') === '1',
  early: params.get('early') === '1',
  core: params.get('core') === '1',
  selected: params.get('slug') || rows[0].slug,
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function usd(n) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
  if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
  return '$' + n;
}
function delta(change) {
  if (change === null) return '<span class="flat">—</span>';
  const cls = change > 0.05 ? 'up' : change < -0.05 ? 'down' : 'flat';
  const arrow = change > 0.05 ? '▲' : change < -0.05 ? '▼' : '•';
  return `<span class="${cls}">${arrow} ${Math.abs(change).toFixed(1)}%</span>`;
}
function ageText(days) {
  if (days === null) return 'untracked age';
  if (days < 90) return days + 'd tracked';
  if (days < 730) return Math.round(days / 30.4) + 'mo tracked';
  return (days / 365).toFixed(1) + 'y tracked';
}
function badges(r) {
  return `<span class="badge b-tier">${r.tier}</span>` +
    (r.watchlist ? '<span class="badge b-watch">WATCHLIST</span>' : '') +
    (r.lane === 'adjacent' ? '<span class="badge b-adj">ADJACENT</span>' : '');
}

/* ---------- header stats ---------- */
function renderStats() {
  const m = R.meta;
  $('asof').innerHTML = `snapshot <strong>${esc(m.as_of)}</strong><br>${esc(m.source.split(',')[0])}`;
  const cells = [
    [`${m.scanned}`, 'protocols scanned'],
    [`<em>${m.board_rows}</em>`, 'pre-token board'],
    [`${m.watchlist_covered}/${m.watchlist_total}`, 'watchlist covered'],
    [`${m.core_rows} + ${m.adjacent_rows}`, 'core + adjacent lanes'],
    [`${m.live_set_aside}`, 'token live, set aside'],
    [usd(m.combined_implied_usd), 'combined implied value'],
  ];
  $('stats').innerHTML = cells.map(([v, k]) =>
    `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('');
}

/* ---------- early-signal spotlight ---------- */
function renderSpotlight() {
  const gems = [...rows]
    .filter((r) => r.tvl_usd < 200_000_000)
    .sort((a, b) => b.early_score - a.early_score || a.rank - b.rank)
    .slice(0, 4);
  $('spotlight').innerHTML = gems.map((r) => `
    <button class="spot" data-slug="${esc(r.slug)}">
      <div class="nm"><span>${esc(r.name)}</span><span class="score">${r.early_score}</span></div>
      <div class="meta">${esc(r.category)} · ${esc(r.chains.slice(0, 3).join(', '))} · ${ageText(r.age_days)}</div>
      <div class="why">${esc(r.thesis)}</div>
      <div class="foot"><span>implied <b>${usd(r.implied_value_usd)}</b></span><span>TVL <b>${usd(r.tvl_usd)}</b></span><span>${delta(r.change_7d)}</span></div>
    </button>`).join('');
}

/* ---------- controls ---------- */
function fillSelect(id, values, allLabel) {
  const sel = $(id);
  sel.innerHTML = `<option value="all">${allLabel}</option>` +
    values.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
}
function renderControls() {
  const cats = [...new Set(rows.map((r) => r.category))].sort();
  const chainCount = new Map();
  for (const r of rows) for (const c of r.chains) chainCount.set(c, (chainCount.get(c) || 0) + 1);
  const chains = [...chainCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([c]) => c);
  fillSelect('cat', cats, 'All categories');
  fillSelect('chain', chains, 'All chains');
  $('q').value = state.q;
  $('cat').value = state.cat;
  $('chain').value = state.chain;
  $('sort').value = state.sort;
  $('f-watch').setAttribute('aria-pressed', String(state.watch));
  $('f-early').setAttribute('aria-pressed', String(state.early));
  $('f-core').setAttribute('aria-pressed', String(state.core));
  $('tiers').innerHTML = '<span class="lbl">Tier</span>' + ['all', 'S', 'A', 'B', 'C'].map((t) =>
    `<button class="tier-btn" data-tier="${t}" aria-pressed="${state.tier === t}">${t === 'all' ? 'All' : t}</button>`).join('');
}

/* ---------- board ---------- */
function visibleRows() {
  const q = state.q.trim().toLowerCase();
  let out = rows.filter((r) => {
    if (state.watch && !r.watchlist) return false;
    if (state.core && r.lane !== 'core') return false;
    if (state.early && !(r.early_score >= 68 && r.tvl_usd < 250_000_000)) return false;
    if (state.cat !== 'all' && r.category !== state.cat) return false;
    if (state.chain !== 'all' && !r.chains.includes(state.chain)) return false;
    if (state.tier !== 'all' && r.tier !== state.tier) return false;
    if (q && !`${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const by = {
    rank: (a, b) => a.rank - b.rank,
    early: (a, b) => b.early_score - a.early_score || a.rank - b.rank,
    growth: (a, b) => (b.change_7d ?? -999) - (a.change_7d ?? -999),
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
  };
  return out.sort(by[state.sort] || by.rank);
}

function renderBoard() {
  const list = visibleRows();
  const maxVal = rows[0].implied_value_usd;
  const shown = list.slice(0, 140);
  $('rows').innerHTML = shown.map((r) => `
    <button class="row${r.slug === state.selected ? ' sel' : ''}" data-slug="${esc(r.slug)}">
      <span class="rank${r.rank <= 3 ? ' top' : ''}">#${r.rank}</span>
      <span class="proto">
        <span class="nm">${esc(r.name)}${badges(r)}</span>
        <span class="sub">${esc(r.category)} · ${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''} · ${ageText(r.age_days)} · conf ${r.confidence}</span>
      </span>
      <span class="val"><span class="amt">${usd(r.implied_value_usd)}</span>
        <span class="bar"><i style="width:${Math.max(2, Math.round(100 * Math.log10(r.implied_value_usd) / Math.log10(maxVal)))}%"></i></span></span>
      <span class="tvl">${usd(r.tvl_usd)}</span>
      <span class="delta">${delta(r.change_7d)}</span>
      <span class="early"><span class="n">${r.early_score}</span>
        <span class="bar"><i style="width:${r.early_score}%"></i></span></span>
    </button>`).join('') ||
    '<p class="board-foot">No protocol matches this filter. Loosen one control and the radar refills.</p>';
  $('board-foot').textContent =
    `Showing ${shown.length} of ${list.length} matching protocols (${rows.length} on the board). ` +
    'Rank is by probability-weighted implied value; sort by early score to hunt below the floor.';
}

/* ---------- detail ---------- */
function renderDetail() {
  const r = bySlug.get(state.selected) || rows[0];
  const b = r.breakdown;
  const lines = [
    ['TVL (snapshot)', usd(r.tvl_usd)],
    [`Peer mcap/TVL multiple (${b.peer_count} live peers)`, '× ' + b.peer_multiple.toFixed(2)],
    ['Fully-diluted uplift', '× ' + b.fdv_uplift.toFixed(1)],
    [`Launch propensity (${r.category})`, '× ' + b.propensity.toFixed(2)],
    ['Momentum vs candidate median', '× ' + b.momentum.toFixed(2)],
    ['Maturity (time tokenless)', '× ' + b.maturity.toFixed(2)],
    [`Chain reach (${r.chains.length})`, '× ' + b.reach.toFixed(2)],
    ...(b.chain_overlap < 1 ? [['Chain-asset overlap discount', '× ' + b.chain_overlap.toFixed(2)]] : []),
  ];
  $('detail').innerHTML = `
    <div class="d-rank">RANK #${r.rank} · TIER ${r.tier} · CONFIDENCE ${r.confidence}</div>
    <h2>${esc(r.name)}</h2>
    <div class="d-sub">${esc(r.category)} · ${r.lane} lane · ${ageText(r.age_days)} · records no token</div>
    <div class="d-badges">${badges(r)}</div>
    <div class="d-value">
      <div><div class="amt">${usd(r.implied_value_usd)}</div><div class="lbl">Implied launch value</div></div>
      <div class="pool">illustrative community pool<br>at 8% allocation<br><b>${usd(r.pool_at_8pct_usd)}</b></div>
    </div>
    <div class="metric-grid">
      <div class="metric"><div class="v">${usd(r.tvl_usd)}</div><div class="k">TVL</div></div>
      <div class="metric"><div class="v">${r.change_7d === null ? '—' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%'}</div><div class="k">TVL 7d</div></div>
      <div class="metric"><div class="v">${r.early_score}/100</div><div class="k">Early score</div></div>
      <div class="metric"><div class="v">${r.chains.length}</div><div class="k">Chains</div></div>
      <div class="metric"><div class="v">${r.age_days === null ? '—' : r.age_days + 'd'}</div><div class="k">Tracked tokenless</div></div>
      <div class="metric"><div class="v">${usd(Math.round(r.implied_value_usd / Math.max(1, r.tvl_usd) * 1000))}</div><div class="k">Implied per $1K TVL</div></div>
    </div>
    <h3>Why it ranks here</h3>
    <p class="thesis">${esc(r.thesis)}</p>
    <h3 id="breakdown">Value breakdown</h3>
    <div class="breakdown">
      ${lines.map(([k, v]) => `<div class="line"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}
      <div class="line total"><span>Implied value</span><span>${usd(r.implied_value_usd)}</span></div>
    </div>
    <h3 id="farm">How to farm it</h3>
    <div class="plan-meta">
      <span>capital <b>${esc(r.capital_band)}</b></span>
      <span>time <b>~${r.weekly_minutes} min/week</b></span>
      <span>horizon <b>${esc(r.horizon_weeks)}</b></span>
    </div>
    <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <h3>Risks</h3>
    <ul class="risks">${r.risks.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
    <h3>Chains</h3>
    <div class="chains">${r.chains.map((c) => `<span>${esc(c)}</span>`).join('')}</div>`;
}

/* ---------- methodology footer ---------- */
function renderMethod() {
  $('formula').textContent = R.methodology.formula;
  $('multiples').innerHTML =
    `<span>global peer multiple <b>${R.methodology.global_peer_multiple}×</b></span>` +
    R.methodology.multiples.map((m) =>
      `<span>${esc(m.category)} <b>${m.multiple}×</b> (${m.peers} peers)</span>`).join('');
  const ex = R.live.examples.map((p) => `${p.name}${p.symbol ? ' (' + p.symbol + ')' : ''}`).join(', ');
  $('fineprint').textContent =
    `Token-live protocols set aside include ${ex}. Snapshot: ${R.meta.source}. ` +
    'Implied values are this radar\u2019s model output, not a promise that any token will launch. ' +
    'Farm only capital you can leave parked, and verify contract addresses from official channels.';
}

/* ---------- wiring ---------- */
function select(slug, scroll) {
  if (!bySlug.has(slug)) return;
  state.selected = slug;
  renderBoard();
  renderDetail();
  if (scroll) $('detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function refresh() { renderControls(); renderBoard(); renderDetail(); }

document.addEventListener('click', (e) => {
  const row = e.target.closest('[data-slug]');
  if (row) { select(row.dataset.slug, row.classList.contains('spot')); return; }
  const tier = e.target.closest('[data-tier]');
  if (tier) { state.tier = tier.dataset.tier; refresh(); }
});
$('q').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
$('cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
$('chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
for (const [id, key] of [['f-watch', 'watch'], ['f-early', 'early'], ['f-core', 'core']]) {
  $(id).addEventListener('click', () => { state[key] = !state[key]; refresh(); });
}

renderStats();
renderSpotlight();
renderMethod();
refresh();
// Deep links like #farm or #breakdown land inside the dynamically rendered detail view.
if (location.hash.length > 1) {
  const target = document.getElementById(location.hash.slice(1));
  if (target) window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - 14);
}
