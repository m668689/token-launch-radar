// The dashboard's behaviour: renders window.RADAR (written by main.ts as data.js beside this
// folder), filters and sorts it, and shows one protocol's record, the model's working —
// every multiplier, with the sample the multiple was measured from — its signal tags and
// the farm plan exactly as the program wrote it into the board. No fetch, no network:
// everything the page shows was computed by the entry's own program.
//
// The view is shareable: the hash carries it (#slug=…, #cat=…, #risk=…, #tag=…, #sort=…),
// which is also how the entry's screenshots were taken.

const R = window.RADAR;
const watch = new Set(R.watchlist || []);
const $ = (id) => document.getElementById(id);

function money(n) {
  if (n === null || n === undefined) return '—';
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + n;
}
function pct(n) {
  if (n === null || n === undefined) return '—';
  const s = n > 0 ? '+' : '';
  return `<span class="${n >= 0 ? 'pos' : 'neg'}">${s}${n.toFixed(1)}%</span>`;
}
function chips(tags) {
  return tags.map((t) => `<span class="chip">${t}</span>`).join(' ');
}

const SORTERS = {
  rank: (a, b) => b.rank_value_usd - a.rank_value_usd || a.rank - b.rank,
  value: (a, b) => b.implied_value_usd - a.implied_value_usd || a.rank - b.rank,
  score: (a, b) => b.score.composite - a.score.composite || a.rank - b.rank,
  credibility: (a, b) => b.score.credibility - a.score.credibility || a.rank - b.rank,
  tvl: (a, b) => b.tvl_usd - a.tvl_usd || a.rank - b.rank,
  growth: (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity) || a.rank - b.rank,
  age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1) || a.rank - b.rank,
  standing: (a, b) => b.category_pct - a.category_pct || a.rank - b.rank,
  footprint: (a, b) => b.chain_footprint - a.chain_footprint || a.rank - b.rank,
};

const EVIDENCE_NOTES = {
  confirmed: 'the house watchlist’s own rule and all three token fields agree — still a statement about this record, not proof',
  likely: 'a long, categorised record with no token recorded — probable, not proven',
  unverified: 'a thin or young record: treat the unlaunched status as unproven',
};

function bar(label, v) {
  return `<div class="bar"><span class="bar-label">${label}</span><div class="track"><div class="fill" style="width:${v}%"></div></div><span class="bar-val">${v}</span></div>`;
}

function showDetail(r) {
  document.querySelectorAll('tbody tr').forEach((tr) => tr.classList.toggle('selected', tr.dataset.slug === r.slug));
  const d = $('detail');
  const multipleNote =
    R.calibration.size_adopted
      ? r.multiple_samples > 0
        ? `measured: read off the size-conditional line (log market cap = category intercept + ${R.calibration.size_b} × log TVL) fitted on the ${r.multiple_samples} trading ${r.category || ''} protocol${r.multiple_samples === 1 ? '' : 's'} in this snapshot, at this row's TVL — an observed relationship, not a prediction`
        : `read off the size-conditional line's global intercept (slope ${R.calibration.size_b}), fitted on ${R.calibration.sample_size} trading protocols — no trading sample in this category`
      : r.multiple_samples > 0
        ? `measured: the observed median market cap ÷ TVL of ${r.multiple_samples} trading ${r.category || ''} protocol${r.multiple_samples === 1 ? '' : 's'} in this snapshot — an observed relationship, not a prediction`
        : `the global observed median of ${R.calibration.sample_size} trading protocols — no trading sample in this category`;
  d.innerHTML = `
    <h2>${r.name}${watch.has(r.slug) ? '<span class="badge">watchlist</span>' : ''}</h2>
    <div class="sub">${r.slug} · records no token yet · risk <span class="risk risk-${r.risk_level}">${r.risk_level}</span></div>
    <div class="chips">${chips(r.tags)}</div>
    <dl>
      <dt>Rank</dt><dd>#${r.rank} of ${R.board_size}</dd>
      <dt>Category</dt><dd>${r.category || '—'}</dd>
      <dt>Chains</dt><dd>${r.chains.join(', ') || '—'}</dd>
      <dt>TVL</dt><dd>${money(r.tvl_usd)}</dd>
      <dt>7-day change</dt><dd>${r.change_7d === null ? 'not reported' : r.change_7d.toFixed(1) + '%'}</dd>
      <dt>7-day change, as scored</dt><dd>${r.change_7d_adj === null ? 'not reported' : r.change_7d_adj.toFixed(1) + '%'} <span class="note">(the raw week after TVL-adjusted growth shrinkage toward the category median, α = ${r.growth_shrink_alpha})</span></dd>
      <dt>Record begins</dt><dd>${r.listed_at || '—'}${r.age_days === null ? '' : ` (${r.age_days} days)`}</dd>
      <dt>Token evidence</dt><dd><strong>${r.token_evidence}</strong> <span class="note">(${EVIDENCE_NOTES[r.token_evidence]})</span></dd>
      <dt>Launch propensity</dt><dd>${r.propensity_score.toFixed(2)} <span class="note">(how strongly this record resembles the protocols that already issued — a resemblance score from the propensity model, not a probability that a token will come)</span></dd>
      <dt>Chain footprint</dt><dd>${r.chain_footprint.toFixed(1)} of 100 <span class="note">(weighted footprint from chain-name coverage only — not a TVL concentration measure; never scored)</span></dd>
      <dt>Implied value</dt><dd><strong>${money(r.implied_value_usd)}</strong></dd>
      <dt>Rank value</dt><dd><strong>${money(r.rank_value_usd)}</strong> <span class="note">(propensity × implied value — the key this board is ranked by)</span></dd>
    </dl>
    <h3>How the model got there</h3>
    <dl>
      <dt>TVL</dt><dd>${money(r.tvl_usd)}</dd>
      <dt>Observed mcap/TVL proxy</dt><dd>× ${r.category_multiple} <span class="note">(${multipleNote})</span></dd>
      <dt>Base value</dt><dd>${money(r.base_value_usd)}</dd>
      <dt>Growth (log)</dt><dd>× ${r.growth_multiplier}</dd>
      <dt>Maturity</dt><dd>× ${r.maturity_multiplier}</dd>
      <dt>Standing</dt><dd>× ${r.standing_multiplier} <span class="note">(TVL percentile ${Math.round(r.category_pct * 100)} — ${r.standing_scope === 'category' ? 'its category' : r.standing_scope === 'blended' ? 'category/global blend' : 'across the pre-token field'})</span></dd>
      <dt>Breadth</dt><dd>× ${r.breadth_multiplier}</dd>
      <dt>Credibility</dt><dd>× ${r.credibility_multiplier} <span class="note">(data credibility Sq = ${r.score.credibility} of 100)</span></dd>
      <dt>Implied value</dt><dd><strong>${money(r.implied_value_usd)}</strong></dd>
      <dt>Launch propensity</dt><dd>× ${r.propensity_score.toFixed(4)}</dd>
      <dt>Rank value</dt><dd><strong>${money(r.rank_value_usd)}</strong></dd>
    </dl>
    <h3>Radar score — ${r.score.composite} of 100 (diagnostic portrait — not part of the ranking)</h3>
    <div class="bars">
      ${bar('Size', r.score.size)}
      ${bar('Growth quality', r.score.growth)}
      ${bar('Maturity', r.score.maturity)}
      ${bar('Breadth', r.score.breadth)}
      ${bar('Credibility', r.score.credibility)}
    </div>
    <p class="note">Weights: size 30 · growth 30 · maturity 15 · breadth 10 · credibility 15. This score is a diagnostic portrait only: the board ranks by rank value (launch propensity × implied value), and a dimension the snapshot describes thinly is shrunk toward neutral 50, never scored zero.</p>
    <h3>Farm plan</h3>
    <p class="note">Plan cost: about $${r.farm_cost.capital_usd} of capital (${r.farm_cost.band} band) · complexity ${r.farm_cost.complexity} · gas and time are stated inside each step. No step names a URL: open the app from the protocol’s own official site, never from a link in a message.</p>
    <ol>${r.farm_steps.map((s) => `<li>${s}</li>`).join('')}</ol>`;
}

function currentRows() {
  const q = $('q').value.trim().toLowerCase();
  const cat = $('cat').value;
  const risk = $('risk').value;
  const tag = $('tag').value;
  const watchOnly = $('watch-only').checked;
  const rows = R.rows.filter((r) =>
    (!watchOnly || watch.has(r.slug)) &&
    (cat === '' || r.category === cat) &&
    (risk === '' || r.risk_level === risk) &&
    (tag === '' || r.tags.includes(tag)) &&
    (q === '' || r.name.toLowerCase().includes(q) || r.slug.includes(q) || r.chains.some((c) => c.toLowerCase().includes(q))));
  return rows.sort(SORTERS[$('sort').value] || SORTERS.rank);
}

function render(keepSlug) {
  const rows = currentRows();
  $('count').textContent = `${rows.length} of ${R.board_size} protocols`;
  document.querySelector('#board tbody').innerHTML = rows.map((r) => `
    <tr data-slug="${r.slug}">
      <td>${r.rank}</td>
      <td>${r.name}${watch.has(r.slug) ? '<span class="badge">watchlist</span>' : ''}<div class="rowtags">${chips(r.tags.slice(0, 3))}</div></td>
      <td>${r.category || '—'}</td>
      <td><span class="risk risk-${r.risk_level}">${r.risk_level}</span></td>
      <td>${r.chains.length ? r.chains[0] + (r.chains.length > 1 ? ` +${r.chains.length - 1}` : '') : '—'}</td>
      <td class="num">${r.chain_footprint.toFixed(1)}</td>
      <td class="num">${money(r.tvl_usd)}</td>
      <td class="num">${pct(r.change_7d)}</td>
      <td class="num">${r.propensity_score.toFixed(2)}</td>
      <td class="num">${money(r.implied_value_usd)}</td>
      <td class="num"><strong>${money(r.rank_value_usd)}</strong></td>
    </tr>`).join('');
  document.querySelectorAll('tbody tr').forEach((tr) => {
    tr.addEventListener('click', () => showDetail(R.rows.find((r) => r.slug === tr.dataset.slug)));
  });
  const keep = rows.find((r) => r.slug === keepSlug) || rows[0];
  if (keep) showDetail(keep);
}

function hashState() {
  const out = {};
  for (const part of location.hash.replace(/^#/, '').split('&')) {
    const at = part.indexOf('=');
    if (at > 0) out[part.slice(0, at)] = decodeURIComponent(part.slice(at + 1));
  }
  return out;
}

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCSV() {
  const rows = currentRows();
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['rank', 'slug', 'name', 'category', 'risk', 'token_evidence', 'chain_footprint', 'tvl_usd', 'change_7d', 'change_7d_adj', 'propensity_score', 'implied_value_usd', 'rank_value_usd', 'radar_score', 'credibility', 'tags'];
  const lines = rows.map((r) =>
    [r.rank, r.slug, r.name, r.category || '', r.risk_level, r.token_evidence, r.chain_footprint, r.tvl_usd, r.change_7d ?? '', r.change_7d_adj ?? '', r.propensity_score, r.implied_value_usd, r.rank_value_usd, r.score.composite, r.score.credibility, r.tags.join(' ')].map(cell).join(','),
  );
  download('token-radar-view.csv', 'text/csv', [header.join(','), ...lines].join('\n'));
}

function exportJSON() {
  download('token-radar-view.json', 'application/json', JSON.stringify(currentRows(), null, 2));
}

function renderMatrix() {
  const W = 880;
  const H = 252;
  const L = 48;
  const B = 28;
  const T = 12;
  const Rt = 12;
  const tvls = R.rows.map((r) => Math.log10(r.tvl_usd));
  const lo = Math.min(...tvls);
  const hi = Math.max(...tvls);
  const maxV = Math.max(...R.rows.map((r) => r.implied_value_usd));
  const x = (r) => L + ((Math.log10(r.tvl_usd) - lo) / (hi - lo)) * (W - L - Rt);
  const y = (r) => T + (1 - r.score.growth / 100) * (H - T - B);
  const rad = (r) => 2.5 + 6.5 * Math.sqrt(r.implied_value_usd / maxV);
  const dots = R.rows.map(
    (r) => `<circle class="dot dot-${r.risk_level}${r.tags.includes('growth-outperformer') ? ' dot-out' : ''}" cx="${x(r).toFixed(1)}" cy="${y(r).toFixed(1)}" r="${rad(r).toFixed(1)}" data-slug="${r.slug}"><title>${r.name} — TVL ${money(r.tvl_usd)}, growth quality ${r.score.growth}, implied ${money(r.implied_value_usd)}${r.tags.includes('growth-outperformer') ? ', growth outperformer in its category' : ''}</title></circle>`,
  ).join('');
  $('matrix').innerHTML =
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Opportunity matrix">` +
    `<line x1="${L}" y1="${T}" x2="${L}" y2="${H - B}" class="axis" /><line x1="${L}" y1="${H - B}" x2="${W - Rt}" y2="${H - B}" class="axis" />` +
    `<text transform="translate(14 ${(H - B) / 2}) rotate(-90)" text-anchor="middle" class="axis-label">growth quality ↑</text>` +
    `<text x="${W - Rt - 4}" y="${H - 8}" text-anchor="end" class="axis-label">TVL (log scale) →</text>` +
    dots +
    `</svg>`;
  $('matrix').addEventListener('click', (e) => {
    const slug = e.target?.dataset?.slug;
    if (!slug) return;
    const row = R.rows.find((r) => r.slug === slug);
    if (row) {
      showDetail(row);
      $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
}

function init() {
  renderMatrix();
  const cal = R.calibration;
  $('meta-line').textContent =
    `${R.board_size} pre-token protocols ranked (${R.watchlist_size} on the house watchlist, ${R.early_size} early finds below its floor) · data as of ${R.as_of} · ${R.source} · model ${R.model_version}`;
  $('cal-line').textContent =
    (cal.size_adopted
      ? `The valuation proxy is measured, not chosen — and in this version it is size-conditional: ${cal.sample_size} protocols in this snapshot already trade with a recorded market cap, and a line fitted on them (log market cap = a per-category intercept + slope × log TVL, slope ${cal.size_b}, bootstrap 95% CI [${cal.size_b_ci[0]}, ${cal.size_b_ci[1]}]) beat the constant per-category proxy out of sample (log-RMSE ${cal.oof_rmse_size} against ${cal.oof_rmse_constant}), the comparison the README registered before the fit. Each row's multiple is that line read at the row's own TVL (clipped to the calibration range, band [0.02, 1.5]); the category list below shows each category's multiple at its own median calibration TVL, and the figure after "global" is the line at the whole sample's median TVL, ${cal.global_multiple}×. An observed relationship among issued protocols, not a prediction of an unissued one's market cap.`
      : `The observed mcap/TVL proxy is measured, not chosen: ${cal.sample_size} protocols in this snapshot already trade with a recorded market cap, and their median market cap is ${cal.global_multiple}× TVL across ${cal.categories_measured} categories. Each category's proxy is its own median, shrunk toward that global figure in log space when its sample is thin — an observed relationship among issued protocols, not a prediction of an unissued one's market cap. One caveat the scale check exposed: among the largest issued protocols the observed ratio falls sharply, so at the very large end the constant proxy most likely overstates (the README's scale check has the decile table).`) +
    (R.propensity
      ? ` The launch propensity cleared its pre-registered bar: stratified 5-fold CV AUC ${R.propensity.cv_auc} against a required ${R.propensity.threshold} (bootstrap 95% CI [${R.propensity.cv_auc_ci[0]}, ${R.propensity.cv_auc_ci[1]}] — the interval straddles the bar, and the registered rule judges the point estimate; leave-one-category-out AUC ${R.propensity.loco_auc}), so the ranking key is propensity × implied value. It measures resemblance to protocols that already issued — not a probability that any one of these will.`
      : '');
  $('cal-list').innerHTML = (R.multiples || [])
    .map((m) => `<span>${m.category} ×${m.multiple} <em>(n=${m.samples})</em></span>`)
    .join('');
  const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
  $('cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option>${c}</option>`).join('');
  const tags = [...new Set(R.rows.flatMap((r) => r.tags))].sort();
  $('tag').innerHTML = '<option value="">All signals</option>' + tags.map((t) => `<option>${t}</option>`).join('');
  $('live').innerHTML = R.live.map((p) => `<span>${p.name} · ${money(p.mcap_usd)}</span>`).join('');
  const cut = R.cutoff || {};
  const cutNote =
    cut.best_excluded_usd !== null && cut.best_excluded_usd !== undefined
      ? ` Eligibility, in one sentence: the board seats every watchlist protocol plus the highest rank values among the eligible early protocols below the watchlist floor, after pool hygiene — so its last row carries a rank value of ${money(cut.board_last_usd)} and the strongest eligible early protocol left off carries ${money(cut.best_excluded_usd)}, a cutoff gap of ${money(cut.gap_usd)} that cannot invert, because the seats were filled by the same key that ranks them.`
      : '';
  $('foot-line').textContent =
    `Ranked Top ${R.board_size} — snapshot universe: ${R.universe_size} protocols.${cutNote} Implied values are this entry’s own model output, stated so a reader can disagree with them. A protocol records no token in the snapshot’s data; that is DefiLlama’s record, not proof none exists.`;
  const h = hashState();
  if (h.q) $('q').value = h.q;
  if (h.cat && cats.includes(h.cat)) $('cat').value = h.cat;
  if (h.risk && ['high', 'medium', 'low'].includes(h.risk)) $('risk').value = h.risk;
  if (h.tag && tags.includes(h.tag)) $('tag').value = h.tag;
  if (h.sort && SORTERS[h.sort]) $('sort').value = h.sort;
  if (h.watch === '1') $('watch-only').checked = true;
  ['q', 'cat', 'risk', 'tag', 'sort', 'watch-only'].forEach((id) => $(id).addEventListener('input', () => render()));
  $('export-csv').addEventListener('click', exportCSV);
  $('export-json').addEventListener('click', exportJSON);
  render(h.slug);
}
init();
