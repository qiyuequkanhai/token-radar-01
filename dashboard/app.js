// Launch Radar dashboard. Static page, no network: everything renders
// from window.RADAR, written by main.ts from the sealed snapshot.
// Views live in the hash so each is linkable and screenshot-able:
//   #/                  the board
//   #/?cat=Lending&tier=A&watch=1&q=veda&sort=tvl   a filtered board
//   #/detail/<slug>     one protocol, its valuation and farm plan

const DATA = window.RADAR;
const app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

function money(n) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'k';
  return '$' + n;
}
const pct = (x) => (x === null ? '—' : (x > 0 ? '+' : '') + x.toFixed(1) + '%');
const ageText = (d) => (d === null ? 'age unknown' : d >= 365 ? (d / 365).toFixed(1) + ' yrs tracked' : d + ' days tracked');

// Log-scaled bar: implied values span three orders of magnitude, a
// linear bar would make everything below rank 5 invisible.
const LOG_MIN = Math.log10(Math.min(...DATA.rows.map((r) => r.implied_value_usd)));
const LOG_MAX = Math.log10(Math.max(...DATA.rows.map((r) => r.implied_value_usd)));
const barWidth = (v) => Math.max(4, Math.round(((Math.log10(v) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * 100));

function radarSvg() {
  const rings = [78, 58, 38, 18].map((r) =>
    `<circle cx="90" cy="90" r="${r}" fill="none" stroke="#1d2a3f" stroke-width="1"/>`).join('');
  const blips = DATA.rows.slice(0, 14).map((r, i) => {
    const angle = (i / 14) * Math.PI * 2 + 0.6;
    const dist = 84 - barWidth(r.implied_value_usd) * 0.72;
    const x = (90 + Math.cos(angle) * dist).toFixed(1);
    const y = (90 + Math.sin(angle) * dist).toFixed(1);
    const fill = r.tier === 'S' ? '#b6f09c' : r.tier === 'A' ? '#5eead4' : '#7dd3fc';
    return `<circle cx="${x}" cy="${y}" r="${r.tier === 'S' ? 4 : 3}" fill="${fill}"><title>${esc(r.name)}</title></circle>`;
  }).join('');
  return `<svg class="radar" width="148" height="148" viewBox="0 0 180 180" aria-hidden="true">
    ${rings}
    <line x1="90" y1="6" x2="90" y2="174" stroke="#16233a"/><line x1="6" y1="90" x2="174" y2="90" stroke="#16233a"/>
    <path d="M90 90 L90 10 A80 80 0 0 1 146 34 Z" fill="rgba(94,234,212,.10)"/>
    <line x1="90" y1="90" x2="146" y2="34" stroke="#5eead4" stroke-width="1.5"/>
    ${blips}<circle cx="90" cy="90" r="3.5" fill="#e8eef7"/></svg>`;
}

function header() {
  const top = DATA.rows[0];
  return `<header class="hero"><div>
    <div class="eyebrow">Launch Radar · snapshot ${esc(DATA.as_of)}</div>
    <h1>Tokens that don't exist yet,<br><span class="thin">priced like they do.</span></h1>
    <p class="lede"><b>${DATA.rows.length} pre-token protocols</b> ranked by risk-adjusted implied value —
    every watchlist protocol plus ${DATA.early_count} more the watchlist rule leaves out.
    Each row carries a farm plan with capital, weekly minutes and the exit rule.
    Protocols whose token already trades are never ranked; they are the measuring stick.</p>
  </div>${radarSvg()}</header>
  <section class="stats">
    <div class="stat"><div class="n">${DATA.protocol_count}</div><div class="l">protocols in snapshot</div></div>
    <div class="stat"><div class="n"><em>${DATA.watchlist_count}</em> + ${DATA.early_count}</div><div class="l">watchlist + early finds ranked</div></div>
    <div class="stat"><div class="n">${DATA.global_multiple.toFixed(2)}x</div><div class="l">median mcap/TVL, ${DATA.traded_count} traded protocols</div></div>
    <div class="stat"><div class="n">${money(top.implied_value_usd)}</div><div class="l">top implied value · ${esc(top.name)}</div></div>
    <div class="stat"><div class="n">${money(DATA.rows.reduce((s, r) => s + r.implied_value_usd, 0))}</div><div class="l">combined implied value, all rows</div></div>
  </section>`;
}

// The model, stated on the page: a reader can recompute any row from
// the snapshot fields shown in its detail view.
function methodStrip() {
  return `<section class="method">
    <div class="formula">implied = TVL × category comp multiple × growth × maturity × breadth × accrual × size</div>
    <p><b>Comp multiple</b> is calibrated from this snapshot: the median market-cap/TVL of traded protocols
    in the same category (winsorised, shrunk toward the ${DATA.global_multiple.toFixed(2)}x global median when peers are few).
    <b>Growth</b> damps 7-day TVL change through tanh so one hot week cannot double a valuation.
    <b>Maturity</b> rewards surviving without a token, saturating near two years.
    <b>Accrual</b> is the judgement call: a DEX can route fees to a token (1.00), a risk curator is a service
    business (0.45), an RWA issuer faces securities law (0.55). No protocol is named in the model;
    the same function scores every row. Implied value is a claim about worth <i>if</i> a token launches —
    never a prediction that one will.</p>
  </section>`;
}

const SORTS = {
  rank: { label: 'Rank', get: (r) => r.rank, dir: 1 },
  value: { label: 'Implied value', get: (r) => r.implied_value_usd, dir: -1 },
  tvl: { label: 'TVL', get: (r) => r.tvl_usd, dir: -1 },
  growth: { label: '7d growth', get: (r) => r.change_7d ?? -999, dir: -1 },
  age: { label: 'Age', get: (r) => r.age_days ?? -1, dir: -1 },
  farm: { label: 'Farmability', get: (r) => r.farmability, dir: -1 },
  conf: { label: 'Confidence', get: (r) => r.confidence, dir: -1 },
};

function parseState() {
  const hash = location.hash.replace(/^#\/?/, '');
  if (hash.startsWith('detail/')) return { view: 'detail', slug: decodeURIComponent(hash.slice(7)) };
  const params = new URLSearchParams(hash.startsWith('?') ? hash.slice(1) : '');
  return {
    view: 'board',
    q: params.get('q') ?? '',
    cat: params.get('cat') ?? '',
    chain: params.get('chain') ?? '',
    tier: params.get('tier') ?? '',
    watch: params.get('watch') === '1',
    sort: SORTS[params.get('sort')] ? params.get('sort') : 'rank',
  };
}

function boardHash(state) {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.cat) p.set('cat', state.cat);
  if (state.chain) p.set('chain', state.chain);
  if (state.tier) p.set('tier', state.tier);
  if (state.watch) p.set('watch', '1');
  if (state.sort !== 'rank') p.set('sort', state.sort);
  const s = p.toString();
  return '#/' + (s ? '?' + s : '');
}

function filteredRows(state) {
  const q = state.q.trim().toLowerCase();
  const rows = DATA.rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!state.cat || r.category === state.cat) &&
    (!state.chain || r.chains.includes(state.chain)) &&
    (!state.tier || r.tier === state.tier) &&
    (!state.watch || r.watchlist));
  const sort = SORTS[state.sort];
  return rows.sort((a, b) => sort.dir * (sort.get(a) - sort.get(b)) || a.rank - b.rank);
}

function controls(state, shown) {
  const cats = DATA.categories.map((c) =>
    `<option value="${esc(c.name)}" ${state.cat === c.name ? 'selected' : ''}>${esc(c.name)} (${c.rows})</option>`).join('');
  const chains = [...new Set(DATA.rows.flatMap((r) => r.chains))].sort().map((c) =>
    `<option value="${esc(c)}" ${state.chain === c ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const tiers = ['', 'S', 'A', 'B', 'C'].map((t) =>
    `<button class="pill ${state.tier === t ? 'on' : ''}" data-tier="${t}">${t === '' ? 'All tiers' : 'Tier ' + t}</button>`).join('');
  return `<div class="controls">
    <input type="search" id="q" placeholder="Search protocol…" value="${esc(state.q)}" aria-label="Search protocol">
    <select id="cat" aria-label="Category"><option value="">All categories</option>${cats}</select>
    <select id="chain" aria-label="Chain"><option value="">All chains</option>${chains}</select>
    <div class="pills">${tiers}</div>
    <label class="toggle"><input type="checkbox" id="watch" ${state.watch ? 'checked' : ''}> Watchlist only</label>
    <span class="count">showing ${shown} of ${DATA.rows.length} · sorted by ${SORTS[state.sort].label.toLowerCase()}</span>
  </div>`;
}

function rowHtml(r) {
  const growthClass = r.change_7d === null || r.change_7d === 0 ? 'flat' : r.change_7d > 0 ? 'up' : 'down';
  return `<tr data-slug="${esc(r.slug)}" tabindex="0" title="Open ${esc(r.name)}">
    <td class="rank">${r.rank}</td>
    <td class="tier"><span class="${r.tier}">${r.tier}</span></td>
    <td class="proto"><div class="name">${esc(r.name)}</div>
      <div class="meta">${r.watchlist ? '<span class="tag watch">watchlist</span>' : '<span class="tag early">early find</span>'}
      <span class="tag">${esc(r.category)}</span>${esc(r.chains.slice(0, 3).join(' · '))}${r.chains.length > 3 ? ' +' + (r.chains.length - 3) : ''}</div></td>
    <td><div class="value">${money(r.implied_value_usd)}</div>
      <div class="bar"><i style="width:${barWidth(r.implied_value_usd)}%"></i></div></td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num ${growthClass}">${pct(r.change_7d)}</td>
    <td class="num hide-sm">${r.comp_multiple.toFixed(2)}x <span class="flat">(${r.comp_peers})</span></td>
    <td class="hide-sm"><div class="meter"><span class="num">${r.farmability}</span>
      <span class="track"><i style="width:${r.farmability}%"></i></span></div></td>
    <td class="farm hide-sm"><b>$${r.capital_usd}</b> · ${r.weekly_minutes} min/wk</td>
  </tr>`;
}

function boardTable(state, rows) {
  const head = (key, label, cls = '') =>
    `<th class="${cls}"><button data-sort="${key}">${label}${state.sort === key ? ' ↓' : ''}</button></th>`;
  if (rows.length === 0) return '<div class="board empty">No protocol matches those filters. Clear the search or pick another category.</div>';
  return `<div class="board"><table><thead><tr>
    ${head('rank', '#')}<th>Tier</th><th>Protocol</th>${head('value', 'Implied value')}
    ${head('tvl', 'TVL')}${head('growth', '7d')}${head('conf', 'Comp × peers', 'hide-sm')}
    ${head('farm', 'Farmability', 'hide-sm')}<th class="hide-sm">Farm plan</th>
  </tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div>`;
}

// Already-trading protocols, kept off the board on purpose: they price
// the categories above, and mixing them in would rank tokens that
// exist against tokens that might.
function liveStrip() {
  const cards = DATA.live.map((p) => `<div class="live-card">
    <div class="n">${esc(p.name)} <span class="flat">${esc(p.symbol ?? '')}</span></div>
    <div class="m">${esc(p.category)} · mcap ${money(p.mcap_usd)} · TVL ${money(p.tvl_usd)}</div>
    <div class="r">${p.ratio.toFixed(2)}x mcap/TVL</div></div>`).join('');
  return `<section class="live"><h3>Already trading — the comps, not the board</h3>
    <div class="live-row">${cards}</div></section>`;
}

function footer() {
  return `<footer>Source: ${esc(DATA.source)}. A protocol here <i>records</i> no token in that snapshot —
  that is not proof it has none, and nothing here predicts a launch, a date or an airdrop.
  Farming steps are a research checklist, not financial advice: every deposit can lose money,
  and the capital figures are sized for learning, not for rent. Verify contracts from official
  channels before signing anything.</footer>`;
}

function renderBoard(state) {
  const rows = filteredRows(state);
  app.innerHTML = `<div class="wrap">${header()}${methodStrip()}${controls(state, rows.length)}
    ${boardTable(state, rows)}${liveStrip()}${footer()}</div>`;
  app.setAttribute('aria-busy', 'false');
  const go = (patch) => { location.hash = boardHash({ ...state, ...patch }); };
  document.getElementById('q').addEventListener('input', (e) => {
    const value = e.target.value;
    clearTimeout(window.__qTimer);
    window.__qTimer = setTimeout(() => go({ q: value }), 250);
  });
  document.getElementById('cat').addEventListener('change', (e) => go({ cat: e.target.value }));
  document.getElementById('chain').addEventListener('change', (e) => go({ chain: e.target.value }));
  document.getElementById('watch').addEventListener('change', (e) => go({ watch: e.target.checked }));
  app.querySelectorAll('[data-tier]').forEach((b) => b.addEventListener('click', () => go({ tier: b.dataset.tier })));
  app.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => go({ sort: b.dataset.sort })));
  app.querySelectorAll('tr[data-slug]').forEach((tr) => {
    const open = () => { location.hash = '#/detail/' + encodeURIComponent(tr.dataset.slug); };
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  });
}

function factorRows(r) {
  const f = r.factors;
  const lines = [
    ['TVL (snapshot)', money(r.tvl_usd)],
    [`Category comp multiple (${r.comp_peers} traded peer${r.comp_peers === 1 ? '' : 's'})`, r.comp_multiple.toFixed(3) + 'x'],
    ['Gross comp value', money(r.gross_value_usd)],
    [`Growth factor (7d ${pct(r.change_7d)}, tanh-damped)`, '× ' + f.growth.toFixed(3)],
    [`Maturity factor (${ageText(r.age_days)})`, '× ' + f.maturity.toFixed(3)],
    [`Breadth factor (${r.chains.length} chain${r.chains.length === 1 ? '' : 's'})`, '× ' + f.breadth.toFixed(3)],
    [`Accrual factor (${r.category})`, '× ' + f.accrual.toFixed(3)],
    ['Size compression', '× ' + f.size.toFixed(3)],
    ['Risk-adjusted implied value', money(r.implied_value_usd)],
  ];
  return lines.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
}

function renderDetail(slug) {
  const r = DATA.rows.find((row) => row.slug === slug);
  if (!r) { location.hash = '#/'; return; }
  const neighbours = DATA.rows.filter((row) => Math.abs(row.rank - r.rank) <= 2 && row.slug !== r.slug);
  app.innerHTML = `<div class="wrap">
    <a class="back" href="#/">← Back to the board</a>
    <div class="detail-head"><div>
      <div class="eyebrow">Rank #${r.rank} · Tier ${r.tier} · ${r.watchlist ? 'Watchlist' : 'Early find'}</div>
      <h2>${esc(r.name)}</h2>
      <div>${r.watchlist ? '<span class="tag watch">watchlist</span>' : '<span class="tag early">early find</span>'}
      <span class="tag">${esc(r.category)}</span>${r.chains.map((c) => `<span class="tag">${esc(c)}</span>`).join('')}</div>
    </div><div class="big-value"><div class="v">${money(r.implied_value_usd)}</div>
      <div class="l">implied value if a token launches</div></div></div>
    <div class="grid">
      <section class="card"><h3>Farm plan — $${r.capital_usd} core, ${r.weekly_minutes} min a week</h3>
        <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></section>
      <div>
        <section class="card"><h3>How the number is built</h3>
          <table class="factors">${factorRows(r)}</table>
          <p style="margin-top:12px">${esc(r.rationale)}</p></section>
        <section class="card" style="margin-top:16px"><h3>Signal quality</h3>
          <div class="kv">
            <div><div class="n">${r.confidence}/100</div><div class="l">model confidence (peers, age, data completeness)</div></div>
            <div><div class="n">${r.farmability}/100</div><div class="l">farmability (cost, access, KYC friction)</div></div>
            <div><div class="n">${pct(r.change_7d)}</div><div class="l">TVL change, 7 days</div></div>
            <div><div class="n">${ageText(r.age_days)}</div><div class="l">with no token recorded</div></div>
          </div>
          <p style="margin-top:12px">Neighbours on the board:
          ${neighbours.map((n) => `<a href="#/detail/${encodeURIComponent(n.slug)}">#${n.rank} ${esc(n.name)}</a>`).join(' · ')}</p>
        </section>
      </div>
    </div>${footer()}</div>`;
  app.setAttribute('aria-busy', 'false');
  window.scrollTo(0, 0);
}

function render() {
  const state = parseState();
  if (state.view === 'detail') renderDetail(state.slug);
  else renderBoard(state);
}
window.addEventListener('hashchange', render);
render();
