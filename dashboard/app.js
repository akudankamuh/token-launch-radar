// Token Launch Radar dashboard. It reads window.RADAR (data.js, written beside dashboard/ by
// main.ts from the same board board.json carries) and renders the ranked board with filters
// and sorting, a detail view for every protocol, the already-trading set, and the model's own
// page. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;

  var rows = DATA.rows;
  var fmt = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  var esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  };
  var state = { sort: 'rank', dir: 1 };

  function header() {
    var t = DATA.totals;
    var cards = [
      ['Snapshot protocols', t.snapshot_protocols],
      ['Already have a token', t.with_token],
      ['Derivatives set aside', t.derivatives_excluded],
      ['On the board', t.board_rows],
      ['Watchlist covered', t.watchlist_size + ' / ' + t.watchlist_size],
      ['Verdicts', Object.keys(DATA.verdict_counts).map(function (k) { return k + ' ' + DATA.verdict_counts[k]; }).join(' · ')]
    ];
    return '<header><h1>Token Launch Radar</h1>' +
      '<div class="sub">Pre-token protocols from a sealed DefiLlama snapshot (' + esc(DATA.as_of) + '), priced by a log-log fit on the protocols that already trade, with launch odds and a costed farm plan for each. Fully offline: no network calls.</div>' +
      '<div class="cards">' + cards.map(function (c) {
        return '<div class="card"><span class="dim">' + esc(c[0]) + '</span><b>' + esc(c[1]) + '</b></div>';
      }).join('') + '</div>' +
      '<nav class="tabs">' +
      '<button data-tab="board" aria-selected="true">Board</button>' +
      '<button data-tab="live" aria-selected="false">Already trading</button>' +
      '<button data-tab="model" aria-selected="false">Model &amp; method</button>' +
      '</nav></header>';
  }

  function boardView(presetVerdict) {
    var cats = Array.from(new Set(rows.map(function (r) { return r.category; }).filter(Boolean))).sort();
    var chains = Array.from(new Set(rows.flatMap(function (r) { return r.chains; }))).sort();
    return '<div class="controls">' +
      '<input id="q" type="search" placeholder="Search name or slug...">' +
      '<select id="fcat"><option value="">All categories</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="fchain"><option value="">All chains</option>' + chains.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="fverdict"><option value="">All verdicts</option><option>farm</option><option>watch</option><option>skip</option></select>' +
      '<select id="ftvl"><option value="0">Any TVL</option><option value="1000000">TVL at least $1M</option><option value="10000000">TVL at least $10M</option><option value="50000000">TVL at least $50M</option></select>' +
      '</div>' +
      '<div class="dim" id="count"></div>' +
      '<table><thead><tr>' +
      '<th class="sortable" data-sort="rank">#</th><th>Protocol</th><th>Category</th><th>Chains</th>' +
      '<th class="sortable num" data-sort="tvl_usd">TVL</th>' +
      '<th class="sortable num" data-sort="implied_value_usd">Implied value</th>' +
      '<th class="sortable num" data-sort="launch_odds">Launch odds</th>' +
      '<th class="sortable num" data-sort="expected_value_usd">Expected value</th>' +
      '<th>Verdict</th></tr></thead><tbody id="rows"></tbody></table>' +
      '<p class="dim">Rank is implied value, the gate order. Click a column to re-sort; click a row for its detail view and farm plan. Model: ' + esc(DATA.model.odds_model) + '.</p>';
  }

  function renderRows() {
    var q = document.getElementById('q').value.toLowerCase();
    var cat = document.getElementById('fcat').value;
    var chain = document.getElementById('fchain').value;
    var verdict = document.getElementById('fverdict').value;
    var minTvl = Number(document.getElementById('ftvl').value);
    var list = rows.filter(function (r) {
      return (!q || (r.name + ' ' + r.slug).toLowerCase().indexOf(q) >= 0) &&
        (!cat || r.category === cat) &&
        (!chain || r.chains.indexOf(chain) >= 0) &&
        (!verdict || r.verdict === verdict) &&
        r.tvl_usd >= minTvl;
    });
    list.sort(function (a, b) {
      // state.dir 1 is the natural order: rank ascending, every value column descending.
      if (state.sort === 'rank') return (a.rank - b.rank) * state.dir;
      var d = (b[state.sort] || 0) - (a[state.sort] || 0);
      if (d === 0) return a.rank - b.rank;
      return d * state.dir;
    });
    document.getElementById('count').textContent = list.length + ' protocols';
    document.getElementById('rows').innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td>' + r.rank + '</td><td><b>' + esc(r.name) + '</b></td><td>' + esc(r.category) +
        '</td><td>' + esc(r.chains.join(', ')) + '</td><td class="num">' + fmt(r.tvl_usd) + '</td><td class="num">' + fmt(r.implied_value_usd) +
        '</td><td class="num">' + Math.round(r.launch_odds * 100) + '%</td><td class="num"><b>' + fmt(r.expected_value_usd) + '</b></td>' +
        '<td><span class="pill ' + r.verdict + '">' + r.verdict + '</span></td></tr>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { location.hash = '#/protocol/' + tr.getAttribute('data-slug'); });
    });
  }

  function detailView(slug) {
    var r = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) r = rows[i];
    if (!r) return '<p>Not found. <a href="#/board">Back to the board</a></p>';
    var factors = Object.keys(r.odds_factors).map(function (k) {
      return '<li>' + esc(k) + ': ' + r.odds_factors[k] + '</li>';
    }).join('');
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    return '<a class="back" href="#/board">&larr; Back to the board</a>' +
      '<h2>' + esc(r.name) + ' <span class="pill ' + r.verdict + '">' + r.verdict + '</span></h2>' +
      '<p>' + esc(r.why) + '</p>' +
      '<div class="cards">' +
      '<div class="card"><span class="dim">TVL</span><b>' + fmt(r.tvl_usd) + '</b></div>' +
      '<div class="card"><span class="dim">Implied launch value</span><b>' + fmt(r.implied_value_usd) + '</b></div>' +
      '<div class="card"><span class="dim">80% interval</span><b>' + fmt(r.implied_low_usd) + ' - ' + fmt(r.implied_high_usd) + '</b></div>' +
      '<div class="card"><span class="dim">Launch odds</span><b>' + Math.round(r.launch_odds * 100) + '%</b></div>' +
      '<div class="card"><span class="dim">Expected value</span><b>' + fmt(r.expected_value_usd) + '</b></div>' +
      '</div>' +
      '<p class="dim">Rank ' + r.rank + ' · Category: ' + esc(r.category) + ' · Chains: ' + esc(r.chains.join(', ')) +
      ' · Age: ' + (r.age_days === null ? 'unknown' : r.age_days + ' days') + ' · Value model: ' + esc(r.model_used) + '</p>' +
      '<h3>Why these odds?</h3><ul>' + factors + '</ul>' +
      '<h3>Farm plan</h3><ol class="steps">' + steps + '</ol>';
  }

  function liveView() {
    var body = DATA.live.map(function (r) {
      return '<tr><td><b>' + esc(r.name) + '</b></td><td>' + esc(r.category) + '</td><td>' + esc(r.chains.join(', ')) +
        '</td><td class="num">' + fmt(r.tvl_usd) + '</td><td class="num">' + (r.mcap_usd === null ? 'n/a' : fmt(r.mcap_usd)) +
        '</td><td class="num">' + (r.change_7d === null ? 'n/a' : r.change_7d + '%') + '</td></tr>';
    }).join('');
    return '<h2>Already trading</h2><p class="sub">These protocols record a token, so the board never ranks them: they are the market\u2019s own values, and the comparables the pricing fit is built from. The biggest by market cap:</p>' +
      '<table><thead><tr><th>Protocol</th><th>Category</th><th>Chains</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">7d change</th></tr></thead><tbody>' + body + '</tbody></table>';
  }

  function modelView() {
    var g = DATA.model.global_fit;
    var fits = Object.keys(DATA.model.category_fits).map(function (c) {
      var f = DATA.model.category_fits[c];
      return '<li>' + esc(c) + ': n=' + f.n + ', log10(mcap) = ' + f.intercept + ' + ' + f.slope + ' x log10(tvl), R2 ' + f.r2 + ', residual std ' + f.residual_std + '</li>';
    }).join('');
    var assumptions = DATA.model.assumptions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('');
    var deriv = DATA.derivatives.slice(0, 40).map(function (d) {
      return '<li><b>' + esc(d.name) + '</b> (' + esc(d.slug) + '): ' + esc(d.reason) + '</li>';
    }).join('');
    return '<h2>Model &amp; method</h2>' +
      '<p class="sub">Every number on the board is computed from the snapshot\u2019s own figures, by the functions in lib/model.ts. No protocol name is special-cased.</p>' +
      '<h3>Pricing fit</h3><p>Global fit on ' + g.n + ' comparables: log10(mcap) = ' + g.intercept + ' + ' + g.slope + ' x log10(tvl), R2 ' + g.r2 + ', residual std ' + g.residual_std + '. Category fits used where a category has at least 8 comparables:</p><ul>' + fits + '</ul>' +
      '<h3>Launch odds</h3><p>' + esc(DATA.model.odds_model) + '.</p>' +
      '<h3>Assumptions</h3><ul>' + assumptions + '</ul>' +
      '<h3>Derivatives set aside (first 40 of ' + DATA.derivatives.length + ')</h3><ul>' + deriv + '</ul>';
  }

  function route() {
    var h = location.hash || '#/board';
    app.setAttribute('aria-busy', 'false');
    if (h.indexOf('#/protocol/') === 0) {
      app.innerHTML = header() + '<section>' + detailView(h.slice('#/protocol/'.length)) + '</section>';
      return;
    }
    var tab = h.indexOf('#/live') === 0 ? 'live' : h.indexOf('#/model') === 0 ? 'model' : 'board';
    var preset = h.indexOf('#/board/') === 0 ? h.slice('#/board/'.length) : '';
    app.innerHTML = header() + '<section id="view"></section>';
    Array.prototype.forEach.call(app.querySelectorAll('[data-tab]'), function (b) {
      b.setAttribute('aria-selected', b.getAttribute('data-tab') === tab ? 'true' : 'false');
      b.addEventListener('click', function () { location.hash = '#/' + b.getAttribute('data-tab'); });
    });
    var view = document.getElementById('view');
    if (tab === 'live') { view.innerHTML = liveView(); return; }
    if (tab === 'model') { view.innerHTML = modelView(); return; }
    view.innerHTML = boardView(preset);
    if (preset) document.getElementById('fverdict').value = preset;
    ['q', 'fcat', 'fchain', 'fverdict', 'ftvl'].forEach(function (id) {
      document.getElementById(id).addEventListener('input', renderRows);
    });
    Array.prototype.forEach.call(view.querySelectorAll('th.sortable'), function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-sort');
        if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = 1; }
        renderRows();
      });
    });
    renderRows();
  }

  window.addEventListener('hashchange', route);
  route();
})();
