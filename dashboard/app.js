// The dashboard's behaviour: renders window.RADAR (written by main.ts as data.js beside this
// folder), filters it, and shows one protocol's record, model working and farm plan on demand.
// No fetch, no network: everything the page shows was computed by the entry's own program.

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

// The farm plan, generated in the page from the row's own record — the same templates the
// program writes into board.json, so the plan a reader sees is the plan the board carries.
function capitalFor(tvl) { return tvl >= 1e9 ? 200 : tvl >= 1e8 ? 100 : tvl >= 1e7 ? 60 : 40; }
function holdFor(age) { return age === null ? 45 : age < 90 ? 75 : age < 365 ? 60 : age < 730 ? 45 : 30; }
function actionFor(r, capital, chain) {
  const c = (r.category || '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp')) return `Supply $${capital} of USDC as collateral in ${r.name} on ${chain} and leave the position untouched. Cost: $${capital} of capital plus about $5 of gas. Time: about 15 minutes.`;
  if (c.includes('dex') || c.includes('liquidity')) return `Add $${capital} of liquidity to the busiest ${r.name} pool on ${chain} and keep the LP position open. Cost: $${capital} of capital plus about $5 of gas. Time: about 15 minutes.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${r.name} and make one transfer on the far side. Cost: $${capital} of capital plus about $4 of fees. Time: about 20 minutes.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the base asset through ${r.name} on ${chain} and keep the receipt token in the same wallet. Cost: $${capital} of capital plus about $3 of gas. Time: about 10 minutes.`;
  if (c.includes('derivative') || c.includes('perpetual')) return `Deposit $${capital} of USDC as margin on ${r.name} and hold one small position overnight each week. Cost: $${capital} of capital plus about $2 a week in fees. Time: about 15 minutes.`;
  return `Deposit $${capital} of USDC into ${r.name} on ${chain} and keep the position open. Cost: $${capital} of capital plus about $4 of gas. Time: about 10 minutes.`;
}
function farmPlan(r) {
  const chain = r.chains.length ? r.chains[0] : 'its main chain';
  const capital = capitalFor(r.tvl_usd);
  const hold = holdFor(r.age_days);
  return [
    `Open ${r.name}'s app from the link on its official site and connect a fresh wallet that holds only farming funds. Cost: no deposit yet, under $2 of gas for the first approval. Time: about 10 minutes.`,
    actionFor(r, capital, chain),
    `Repeat one small interaction every week — a deposit, a swap or a rewards-page check-in — so the wallet shows steady, ordinary use. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Keep the position open for at least ${hold} days, across at least two weekly snapshots of the protocol's own points or rewards page. Cost: the $${capital} stays deposited. Time: ${hold} days.`,
    `Before exiting, screenshot the position and write every transaction hash into a farm log, so the whole run can be repeated or unwound. Cost: nothing. Time: about 5 minutes.`,
  ];
}

function showDetail(r) {
  document.querySelectorAll('tbody tr').forEach((tr) => tr.classList.toggle('selected', tr.dataset.slug === r.slug));
  const d = $('detail');
  d.innerHTML = `
    <h2>${r.name}${watch.has(r.slug) ? '<span class="badge">watchlist</span>' : ''}</h2>
    <div class="sub">${r.slug} · records no token yet</div>
    <dl>
      <dt>Rank</dt><dd>#${r.rank} of ${R.board_size}</dd>
      <dt>Category</dt><dd>${r.category || '—'}</dd>
      <dt>Chains</dt><dd>${r.chains.join(', ') || '—'}</dd>
      <dt>TVL</dt><dd>${money(r.tvl_usd)}</dd>
      <dt>7-day change</dt><dd>${r.change_7d === null ? '—' : r.change_7d.toFixed(1) + '%'}</dd>
      <dt>Record begins</dt><dd>${r.listed_at || '—'}${r.age_days === null ? '' : ` (${r.age_days} days)`}</dd>
      <dt>Implied value</dt><dd><strong>${money(r.implied_value_usd)}</strong></dd>
    </dl>
    <h3>How the model got there</h3>
    <dl>
      <dt>Category multiple</dt><dd>× ${r.category_multiple}</dd>
      <dt>Growth</dt><dd>× ${r.growth_multiplier}</dd>
      <dt>Maturity</dt><dd>× ${r.maturity_multiplier}</dd>
      <dt>Breadth</dt><dd>× ${r.breadth_multiplier}</dd>
    </dl>
    <h3>Farm plan</h3>
    <ol>${farmPlan(r).map((s) => `<li>${s}</li>`).join('')}</ol>`;
}

function render() {
  const q = $('q').value.trim().toLowerCase();
  const cat = $('cat').value;
  const watchOnly = $('watch-only').checked;
  const rows = R.rows.filter((r) =>
    (!watchOnly || watch.has(r.slug)) &&
    (cat === '' || r.category === cat) &&
    (q === '' || r.name.toLowerCase().includes(q) || r.slug.includes(q) || r.chains.some((c) => c.toLowerCase().includes(q))));
  $('count').textContent = `${rows.length} of ${R.board_size} protocols`;
  document.querySelector('#board tbody').innerHTML = rows.map((r) => `
    <tr data-slug="${r.slug}">
      <td>${r.rank}</td>
      <td>${r.name}${watch.has(r.slug) ? '<span class="badge">watchlist</span>' : ''}</td>
      <td>${r.category || '—'}</td>
      <td>${r.chains.slice(0, 3).join(', ')}</td>
      <td class="num">${money(r.tvl_usd)}</td>
      <td class="num">${pct(r.change_7d)}</td>
      <td class="num"><strong>${money(r.implied_value_usd)}</strong></td>
    </tr>`).join('');
  document.querySelectorAll('tbody tr').forEach((tr) => {
    tr.addEventListener('click', () => showDetail(R.rows.find((r) => r.slug === tr.dataset.slug)));
  });
}

function init() {
  $('meta-line').textContent =
    `${R.board_size} pre-token protocols ranked (${R.watchlist_size} on the house watchlist, ${R.early_size} early finds below its floor) · data as of ${R.as_of} · ${R.source} · model ${R.model_version}`;
  const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
  $('cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option>${c}</option>`).join('');
  $('live').innerHTML = R.live.map((p) => `<span>${p.name} · ${money(p.mcap_usd)}</span>`).join('');
  $('foot-line').textContent =
    'Implied values are this entry’s own model output, stated so a reader can disagree with them. A protocol records no token in the snapshot’s data; that is DefiLlama’s record, not proof none exists.';
  ['q', 'cat', 'watch-only'].forEach((id) => $(id).addEventListener('input', render));
  render();
  if (R.rows.length) showDetail(R.rows[0]);
}
init();
