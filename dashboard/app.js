// Dawnline's page. refit() fits both models again from data.js's snapshot fields with fit.js, compute()
// prices and plans each row with model.js, verify() holds the result against board.json's numbers.
(function () {
	'use strict';
	var D = window.DAWN, M = D.M, Dm = window.Dawn, Fit = window.DawnFit, app = document.getElementById('app'), money = Dm.money;
	var GROUPS = D.labels; // ledger group labels, written by main.ts
	var COLORS = { watch: '#ffb547', early: '#7aa7ff', offlist: '#b18cff', comp: '#4fd6be', product: '#2f8f80', nocap: '#3a4466', bridge: '#6b4f8f', staked: '#8f4f6b', exchange: '#a3563f', versioned: '#4a5170' };
	var LANE = { watch: 'Watchlist', early: 'Early', offlist: 'Off-list' };
	var DEF = { view: 'board', slug: '', lane: 'all', verdict: 'all', q: '', cat: '', chain: '', sort: 'rank', dir: 1, deposit: 0, drop: 0.1, hold: 84, open: '', budget: 100000 };
	var st = Object.assign({}, DEF), rows = [];
	function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
	function pct(x) { return Math.round(x * 100) + '%'; }
	function age(a) { return a === null ? 'n/a' : a < 365 ? a + ' d' : (a / 365).toFixed(1) + ' yr'; }
	function chg(c) { return c === null ? '<span class="base">n/a</span>' : '<span class="' + (c >= 0 ? 'up">+' : 'dn">') + c.toFixed(1) + '%</span>'; }
	function S(o) { return Object.assign({ dropShare: st.drop, tbill: 0.04, rate: 25, holdDays: st.hold, deposit: st.deposit }, o); }
	function sum(list, f) { return list.reduce(function (t, x) { return t + f(x); }, 0); }
	function tr(cells, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + cells.join('</td><td>') + '</td></tr>'; }
	function mini(head, body) { return '<table class="mini"><tr><th>' + head.join('</th><th>') + '</th></tr>' + body.join('') + '</table>'; }
	function vd(p) { return '<span class="vd v-' + p.verdict + '">' + p.verdict + '</span>'; }

	// refit(): rebuild the rows from the snapshot fields, file each in its group and fit both models here.
	var REFIT = (function refit() {
		var watch = {}, t0 = Date.now(), at = {}, words = {};
		D.meta.watchlist.forEach(function (s) { watch[s] = 1; });
		var all = D.all.map(function (a) {
			var r = { slug: a[0], name: a[1], category: a[2], chains: a[3], tvl: a[4], c7: a[5], age: a[6], listed: a[7], mcap: a[8], symbol: a[9] };
			r.group = Fit.groupOf(r, watch, D.meta.floor);
			return r;
		});
		var F = Fit.fitAll(all), first = function (n) { return (n.toLowerCase().match(/[a-z0-9]+/) || [''])[0]; };
		all.forEach(function (r) { if (r.symbol !== null && first(r.name).length > 2) words[first(r.name)] = 1; });
		D.board.forEach(function (b) { at[b[0]] = b; });
		D.comps = F.V.comps.map(function (c, i) { return { name: c.name, symbol: c.symbol, category: c.category, tvl: c.tvl, mcap: c.mcap, pred: F.V.blind[i] }; });
		D.rows = all.filter(function (r) { return at[r.slug]; }).map(function (r) {
			r.rank = at[r.slug][1]; r.board = at[r.slug][2]; r.kin = !!words[first(r.name)];
			r.near = D.comps.map(function (c, i) { return [i, (c.category === r.category ? 0 : 9) + Math.abs(Math.log(c.tvl / r.tvl))]; })
				.sort(function (a, b) { return a[1] - b[1]; }).slice(0, 5).map(function (x) { return x[0]; });
			return r;
		}).sort(function (a, b) { return a.rank - b.rank; });
		D.ev = { value: F.V.ladder, odds: F.O.ladder, calib: F.O.calib, honesty: F.V.honesty, boot: F.V.boot, comps: F.V.n, screened: F.V.screened, wfTest: F.V.wfTest, peers: F.O.n, tokens: F.O.tokens, base: F.O.base };
		D.ledger = Object.keys(GROUPS).map(function (g) {
			var mine = all.filter(function (r) { return r.group === g; }).sort(function (a, b) { return b.tvl - a.tvl; });
			return { key: g, label: GROUPS[g], n: mine.length, top: mine.slice(0, 4).map(function (r) { return r.name; }) };
		});
		D.meta.watchlist = D.meta.watchlist.length;
		return { same: JSON.stringify(F.M) === JSON.stringify(D.M), ms: Date.now() - t0 };
	})();
	function count(keys) { return sum(D.ledger.filter(function (g) { return keys.indexOf(g.key) >= 0; }), function (g) { return g.n; }); }

	// verify(): every row recomputed at the board's settings, held against board.json's ranks and values.
	var V = (function verify() {
		var re = D.rows.map(function (r) { return { r: r, iv: Dm.impliedValue(r, M).implied }; });
		var order = re.slice().sort(function (a, b) { return b.iv - a.iv || (a.r.slug < b.r.slug ? -1 : 1); }), h = 0x811c9dc5;
		order.forEach(function (x) { var s = x.r.slug + ':' + x.iv + ';'; for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; });
		return { same: re.filter(function (x) { return x.iv === x.r.board; }).length, n: re.length, total: sum(re, function (x) { return x.iv; }),
			ranks: order.every(function (x, i) { return x.r.rank === i + 1; }), sum: ('0000000' + h.toString(16)).slice(-8),
			watch: D.rows.filter(function (r) { return r.group === 'watch'; }).length, ledger: count(Object.keys(GROUPS)) };
	})();

	function compute() { rows = D.rows.map(function (r) { var v = Dm.impliedValue(r, M); return { r: r, v: v, p: Dm.farmPlan(r, v, S()) }; }); }

	function readHash() {
		var q = location.hash.slice(1).split('?'), path = q[0].split('/');
		st = Object.assign({}, DEF, { view: path[0] || 'board', slug: decodeURIComponent(path[1] || '') });
		(q[1] || '').split('&').forEach(function (kv) {
			var p = kv.split('='); if (p[0] in DEF) st[p[0]] = typeof DEF[p[0]] === 'number' ? Number(p[1]) : decodeURIComponent(p[1] || '');
		});
	}
	function go(view, slug) {
		var q = Object.keys(DEF).filter(function (k) { return k !== 'view' && k !== 'slug' && st[k] !== DEF[k]; }).map(function (k) { return k + '=' + encodeURIComponent(st[k]); });
		location.hash = view + (slug ? '/' + encodeURIComponent(slug) : '') + (q.length ? '?' + q.join('&') : '');
	}

	function top() {
		var tabs = [['board', 'No token yet'], ['trades', 'Token on record'], ['aside', 'Set aside']].map(function (t, i) { return t.concat(fsum(i)); });
		return '<header class="top"><div class="brand"><div class="sun"></div><div><b>Dawnline</b><small>pre-token radar · implied value = launch value × launch odds within ' + M.horizonYears + ' years, fitted on this snapshot</small></div></div><nav class="tabs">' +
			tabs.map(function (t) { return '<button data-go="' + t[0] + '" class="' + (st.view === t[0] || (t[0] === 'board' && st.view === 'p') ? 'on' : '') + '">' + t[1] + '<b>' + t[2] + '</b></button>'; }).join('') +
			'<em>= ' + V.ledger + '</em></nav><div class="stamp">DefiLlama snapshot <b>' + D.meta.as_of + '</b> · ' + D.meta.protocols + ' protocols<br>fitted and recomputed in this browser · no network</div></header>';
	}
	function tag(r) { return '<span class="tag t-' + r.group + '">' + LANE[r.group] + '</span>' + (r.kin ? '<span class="tag t-kin">Kin</span>' : ''); }
	function rangeBar(v) {
		var lo = Math.log10(Math.max(v.p10, 1e4)), w = Math.log10(Math.max(v.p90, 1e5)) - lo || 1;
		var x = function (y) { return Math.max(0, Math.min(100, (Math.log10(Math.max(y, 1e4)) - lo) / w * 100)); };
		return '<span class="rng"><i style="left:' + x(v.p25) + '%;width:' + (x(v.p75) - x(v.p25)) + '%"></i><em style="left:' + x(v.implied) + '%"></em></span>';
	}
	function kpis() {
		var e = D.ev, h = e.honesty, kept = function (l) { return l.filter(function (x) { return x.kept === 'kept'; }); }, real = function (l) { return l.filter(function (x) { return !x.placebo; }).length; };
		var lv = kept(e.value).pop(), lo = kept(e.odds).pop(), farm = rows.filter(function (x) { return x.p.verdict === 'FARM'; }).length;
		return '<section class="kpis">' + [
			['#f2618f', '1 · Watchlist ranked', V.watch + ' / ' + D.meta.watchlist, V.watch + ' + ' + count(['early']) + ' under the $50M floor + ' + count(['offlist']) + ' off the list = ' + rows.length + ' ranked'],
			['#ffb547', '2 · Value miss, unseen tokens', 'x' + lv.loo.toFixed(2) + ' · x' + lv.wf.toFixed(2), 'median miss, each token priced by a fit that left it out · on the ' + e.wfTest + ' latest-listed tokens priced by the older ones; flat multiple x' + e.value[0].loo.toFixed(2) + ' · x' + e.value[0].wf.toFixed(2)],
			['#ff7a59', '2 · Is the range honest?', pct(h.in50.loo) + ' · ' + pct(h.in80.loo), 'of real caps inside P25-P75 · P10-P90 left out (stated 50% · 80%); walk-forward ' + pct(h.in50.wf) + ' · ' + pct(h.in80.wf)],
			['#7aa7ff', '2 · Token odds, Brier', lo.cv.toFixed(3) + ' · ' + lo.wf.toFixed(3), 'ten-fold · walk-forward on ' + e.peers + ' peers, ' + e.tokens + ' record a token; base rate ' + e.odds[0].cv.toFixed(3) + ' · ' + e.odds[0].wf.toFixed(3)],
			['#b18cff', '2 · Terms kept by blind tests', kept(e.value).length + ' of ' + real(e.value) + ' · ' + kept(e.odds).length + ' of ' + real(e.odds), 'value: the two blind misses together fall 1%+, and the set kept beats the size curve on both · odds: both Brier scores fall 1%+ · a random placebo fails both'],
			['#4fd6be', '3 · Worth farming at $25/h', farm + ' <small>of ' + rows.length + '</small>', 'net of gas, fees, capital and risk at a ' + pct(st.drop) + ' drop share, ' + st.hold + ' days held']
		].map(function (c) { return '<div class="kpi" style="--c:' + c[0] + '"><span>' + c[1] + '</span><b>' + c[2] + '</b><p>' + c[3] + '</p></div>'; }).join('') + '</section>';
	}
	function fam(i) { return D.ledger.slice([0, 3, 6][i], [3, 6, 10][i]); }
	function fsum(i) { return fam(i).reduce(function (t, g) { return t + g.n; }, 0); }
	function ledger() {
		return '<section class="panel"><h3>Protocol accounting <span class="fn">groupOf()</span> · all ' + V.ledger + ' snapshot protocols, each in exactly one group</h3><div class="ledger">' +
			D.ledger.map(function (g) { return '<i title="' + g.label + '" style="width:' + g.n / V.ledger * 100 + '%;background:' + COLORS[g.key] + '"></i>'; }).join('') + '</div><div class="legend">' +
			['No token yet, ranked', 'Token on record', 'Set aside'].map(function (f, i) { return '<p><b>' + f + ' ' + fsum(i) + '</b> = ' + fam(i).map(function (g) { return '<span><i style="background:' + COLORS[g.key] + '"></i>' + g.label.split(' · ')[1] + ' <b>' + g.n + '</b>' + (i > 1 ? ' <small>' + esc(g.top[0] || '') + '</small>' : '') + '</span>'; }).join(' + ') + '</p>'; }).join('') +
			'<p><b>All ' + V.ledger + '</b> = ' + [0, 1, 2].map(fsum).join(' + ') + '</p></div><div class="checks">' + [
				[REFIT.same, 'both models refitted here = main.ts\'s coefficients (' + REFIT.ms + ' ms)'],
				[V.same === V.n, 'this table = board.json: ' + V.same + ' of ' + V.n + ' rows recomputed'],
				[V.ranks, 'ranks 1-' + V.n + ' in order, values never rise'], [V.total === D.total, 'totals equal: ' + money(V.total)],
				[V.sum === D.checksum, 'checksum ' + V.sum + ' = main.ts'], [V.watch === D.meta.watchlist, 'watchlist ' + V.watch + ' of ' + D.meta.watchlist],
				[V.ledger === D.meta.protocols, 'ledger ' + V.ledger + ' of ' + D.meta.protocols + ' protocols']
			].map(function (c) { return '<span class="' + (c[0] ? 'ok">✓ ' : 'bad">✗ ') + c[1] + '</span>'; }).join('') + '</div></section>';
	}
	function evidence() {
		var e = D.ev, h = e.honesty, x2 = function (v) { return 'x' + v.toFixed(2); }, b3 = function (v) { return v.toFixed(3); };
		var lad = function (l, a, k, f) { return mini(['Term, added in order', a, 'Walk-fwd', ''], l.map(function (x) { return tr([x.term, f(x[k]), f(x.wf), '<span class="' + (x.kept === 'kept' ? 'kept' : x.kept === 'baseline' || x.kept === 'placebo, fails' ? 'base' : 'drop') + '">' + x.kept + '</span>'], x.kept === 'kept' ? 'k' : ''); })); };
		var hrow = function (l, k) { return tr([l, pct(h[k].loo), pct(h[k].wf)]); };
		return '<section class="panel"><h3>Out-of-sample evidence <span class="fn">fitValue()</span> <span class="fn">fitOdds()</span></h3><div class="ev">' +
			'<div><h4>Launch value: typical miss, ' + e.comps + ' traded tokens, Huber fit (' + e.screened + ' screened out: cap under 1% or over 100x TVL)</h4>' + lad(e.value, 'Left out', 'loo', x2) + '</div>' +
			'<div><h4>Token odds: Brier score, ' + e.peers + ' peers</h4>' + lad(e.odds, 'Ten-fold', 'cv', b3) + '<p>Odds are the peers\' record (' + pct(e.base) + ' record a token), not a forecast that a token will launch.</p>' + mini(['Calibration, ten-fold fifths'].concat(e.calib.map(function (c, i) { return '' + (i + 1); })), [tr(['stated share'].concat(e.calib.map(function (c) { return pct(c.stated); }))), tr(['share that record a token'].concat(e.calib.map(function (c) { return pct(c.seen); })))]) + '</div>' +
			'<div><h4>Is the printed range honest?</h4>' + mini(['Share of real caps', 'Left out', 'Walk-fwd'], [hrow('within x3 of the model', 'within3'), hrow('inside P25-P75, stated 50%', 'in50'), hrow('inside P10-P90, stated 80%', 'in80')]) +
			'<p>Bootstrap s.e., 200 refits: size slope ' + M.value.size.toFixed(2) + ' ± ' + e.boot.size.toFixed(2) + ', level at $100M ±' + e.boot.level.toFixed(2) + ' log10. Huber loss: a miss past x3.16 counts linearly, so one mispriced token cannot tilt the curve.</p></div>' +
			'<div><h4>Cap on TVL: traded (teal), board (amber)</h4>' + scatter(330, 170) + '</div></div></section>';
	}
	function scatter(w, h, hi) {
		var X = function (t) { return 28 + (Math.log10(t) - 6.7) / 3.5 * (w - 34); }, Y = function (v) { return h - 16 - (Math.log10(Math.max(v, 1e5)) - 5) / 5.5 * (h - 22); };
		var s = '<svg width="' + w + '" height="' + h + '">', dot = function (x, y, r, c) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '" opacity=".75"/>'; };
		['10M', '100M', '1B', '10B'].forEach(function (l, i) { var x = X(Math.pow(10, i + 7)); s += '<line x1="' + x + '" x2="' + x + '" y1="4" y2="' + (h - 16) + '" stroke="#262f4d"/><text x="' + (x - 10) + '" y="' + (h - 3) + '">$' + l + '</text>'; });
		['1M', '100M', '10B'].forEach(function (l, i) { s += '<text x="0" y="' + (Y(Math.pow(10, 6 + 2 * i)) + 3) + '">' + l + '</text>'; });
		D.comps.forEach(function (c) { s += dot(X(c.tvl), Y(c.mcap), 2.4, '#4fd6be'); });
		rows.forEach(function (x) { s += dot(X(x.r.tvl), Y(x.v.launch), 2, '#ffb547'); });
		for (var t = 6.8, pts = [], ly = Math.log(M.medianYears + 0.25); t <= 10.1; t += 0.1) pts.push(X(Math.pow(10, t)) + ',' + Y(Math.pow(10, M.value.b0 + M.value.size * t + (M.value.years || 0) * ly)));
		s += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#eef0f8" stroke-width="1.5"/>';
		if (hi) s += '<circle cx="' + X(hi.r.tvl) + '" cy="' + Y(hi.v.launch) + '" r="6" fill="none" stroke="#f2618f" stroke-width="2"/>';
		return s + '</svg>';
	}
	function method() {
		var v = M.value, o = M.odds, t = function (x) { return (x < 0 ? ' - ' : ' + ') + Math.abs(x).toFixed(2); };
		return '<section class="panel formula"><p class="sig"><b>impliedValue()</b> = launch value <i>(TVL, 7-day growth' + (v.chains ? ', chain count' : '') + (v.cat ? ', category' : '') + ')</i> × <b>launchOdds()</b> <i>(no-token age, TVL, 7-day growth, category)</i>, both fitted on this snapshot; no name is hand-picked</p>Launch value: the Huber curve fitted on ' + D.comps.length + ' traded peers, log10 cap = ' + v.b0.toFixed(2) + ' + ' + v.size.toFixed(3) + ' log10(TVL x carry)' + (v.years ? t(v.years) + ' ln(years + 0.25)' : '') + (v.chains ? t(v.chains) + ' log10(chains)' : '') + (v.growth ? t(v.growth) + ' x (7d % / 100)' : '') + (v.cat ? ' + category effect (ridge-shrunk, ' + Object.keys(v.cat).length + ' categories)' : '') +
			'. Launch odds: F(age), the share of ' + D.ev.peers + ' peers like it that record a token, = 1 / (1 + e^-z), z = ' + o.b0.toFixed(2) + t(o.age) + ' ln(years + 0.25)' + t(o.size) + ' log10(TVL x carry)' + t(o.growth) + ' x (7d % / 100)' + t(o.catShare) + ' x category logit; odds = (F(age + 2) - F(age)) / (1 - F(age)). No protocol is named in the code. <b>farmPlan()</b>: steps costed on the cheapest chain it counts TVL on; expected drop = drop share x implied value x your share of counted dollar-days.</section>';
	}

	// The board: filters, sort, and a row that opens its plan.
	function filtered() {
		var q = st.q.toLowerCase();
		return rows.filter(function (x) {
			var r = x.r;
			return (st.lane === 'all' || r.group === st.lane) && (st.verdict === 'all' || x.p.verdict === st.verdict) && (!st.cat || r.category === st.cat) &&
				(!st.chain || r.chains.indexOf(st.chain) >= 0) && (!q || (r.name + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) >= 0);
		});
	}
	var KEYS = { rank: function (x) { return x.r.rank; }, implied: function (x) { return x.r.rank; }, name: function (x) { return x.r.name.toLowerCase(); }, tvl: function (x) { return -x.r.tvl; }, c7: function (x) { return -x.r.c7; },
		age: function (x) { return -x.r.age; }, odds: function (x) { return -x.v.odds; }, launch: function (x) { return -x.v.launch; }, net: function (x) { return -x.p.net; }, hour: function (x) { return -x.p.perHour; } };
	function sorted(list) { var k = KEYS[st.sort] || KEYS.rank; return list.slice().sort(function (a, b) { var p = k(a), q = k(b); return (p < q ? -1 : p > q ? 1 : a.r.rank - b.r.rank) * st.dir; }); }
	function chips(key, opts) { return '<span class="chips">' + opts.map(function (o) { return '<button data-set="' + key + '" data-val="' + o[0] + '" class="' + (st[key] === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</span>'; }
	function select(key, label, opts) { return '<select data-set="' + key + '"><option value="">' + label + '</option>' + opts.map(function (o) { return '<option value="' + esc(o) + '"' + (String(st[key]) === String(o) ? ' selected' : '') + '>' + (typeof o === 'number' ? money(o) : esc(o)) + '</option>'; }).join('') + '</select>'; }
	function controls(list) {
		var cats = {}, chains = {}, n = function (k, v) { var o = st[k]; st[k] = v; var c = filtered().length; st[k] = o; return c; };
		rows.forEach(function (x) { cats[x.r.category] = 1; x.r.chains.forEach(function (c) { chains[c] = 1; }); });
		return '<div class="bar">' + chips('lane', [['all', 'All ' + n('lane', 'all')], ['watch', 'Watchlist ' + n('lane', 'watch')], ['early', 'Early, under $50M ' + n('lane', 'early')], ['offlist', 'Off-list ' + n('lane', 'offlist')]]) +
			chips('verdict', [['all', 'Any verdict'], ['FARM', 'Farm ' + n('verdict', 'FARM')], ['MARGINAL', 'Marginal ' + n('verdict', 'MARGINAL')], ['SKIP', 'Skip ' + n('verdict', 'SKIP')]]) +
			'<input type="search" data-set="q" placeholder="Search name, category, chain" value="' + esc(st.q) + '">' + select('cat', 'All categories', Object.keys(cats).sort()) + select('chain', 'All chains', Object.keys(chains).sort()) +
			'</div><div class="bar"><label>Deposit ' + select('deposit', 'plan picks', Dm.LADDER) + '</label><label>Drop share <input type="range" data-set="drop" min="0.02" max="0.3" step="0.01" value="' + st.drop + '"><b>' + pct(st.drop) + '</b></label>' +
			'<label>Hold <input type="range" data-set="hold" min="14" max="182" step="7" value="' + st.hold + '"><b>' + st.hold + ' days</b></label><button data-act="reset">Reset</button>' +
			'<span class="count">' + list.length + ' of ' + rows.length + ' rows · ' + money(sum(list, function (x) { return x.v.implied; })) + ' implied</span></div>';
	}
	function steps(p) {
		return '<table class="steps"><tr><th class="l">When</th><th class="l">Step</th><th>Cost</th><th>Time</th></tr>' + p.steps.map(function (s, i) {
			var b = s.when === 'Budget';
			return '<tr' + (b ? ' class="tot"' : '') + '><td class="when">' + s.when + '</td><td>' + (b ? '' : '<b>' + (i + 1) + '</b>') + esc(s.text) + '</td><td class="n">' + money(s.cost) + '</td><td class="n">' + (b ? p.hours.toFixed(1) + ' h' : s.min ? s.min + ' min' : '-') + '</td></tr>';
		}).join('') + '</table>';
	}
	function board() {
		var list = sorted(filtered());
		var th = function (k, label) { return '<th data-sort="' + k + '"' + (st.sort === k ? ' class="on">' + label + (st.dir > 0 ? ' ▲' : ' ▼') : '>' + label) + '</th>'; };
		var body = list.map(function (x) {
			var r = x.r, v = x.v, p = x.p, open = st.open === r.slug;
			return '<tr class="row" data-open="' + esc(r.slug) + '"><td>' + r.rank + '</td><td class="l name"><b>' + esc(r.name) + '</b>' + tag(r) + '<small>' + esc(r.category || 'no category') + ' · ' + esc(r.chains[0] || '') + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</small></td><td>' +
				money(r.tvl) + '</td><td>' + chg(r.c7) + '</td><td>' + age(r.age) + '</td><td>' + pct(v.odds) + '<span class="odds"><i style="width:' + v.odds * 100 + '%"></i></span></td><td>' + money(v.launch) +
				'</td><td class="iv">' + rangeBar(v) + '<b>' + money(v.implied) + '</b><small>P25-P75 ' + money(v.p25) + ' - ' + money(v.p75) + '</small></td><td class="iv">' + vd(p) + ' ' + money(p.net) + '<small>' + money(p.drop) + ' drop - ' + money(p.bill + p.capital) + ' cost</small></td><td>' +
				money(p.perHour) + '</td><td class="l plan">' + (p.steps.length - 1) + ' steps · ' + p.hours.toFixed(1) + ' h · ' + money(p.deposit) + (open ? ' ▴' : ' ▾') + '<small>' + p.kind + ' on ' + esc(p.chain) + '</small></td></tr>' +
				(open ? '<tr class="open"><td colspan="11">' + steps(p) + '</td></tr>' : '');
		}).join('');
		return '<section class="panel"><h3>The board <span class="fn">impliedValue()</span> <span class="fn">farmPlan()</span> · click a row for its plan, its name for the detail view</h3>' + controls(list) + (st.verdict === 'FARM' ? portfolio(list) : best()) +
			'<table class="board"><tr>' + th('rank', '#') + th('name', 'Protocol').replace('<th', '<th class="l"') + th('tvl', 'TVL') + th('c7', '7d') + th('age', 'No token for') + th('odds', 'Launch odds ×') + th('launch', 'Launch value =') +
			th('implied', 'Implied value · P25-P75') + th('net', 'Verdict · net') + th('hour', 'Net / hour') + '<th class="l">Farm plan</th></tr>' + body + '</table></section>';
	}
	// Best plans: the five FARM rows that pay most per hour, and why the value leaders mostly do not.
	function best() {
		var f = rows.filter(function (x) { return x.p.verdict === 'FARM'; }).sort(function (a, b) { return b.p.perHour - a.p.perHour; }).slice(0, 5);
		var top = rows.slice(0, 10).filter(function (x) { return x.p.verdict === 'SKIP'; }).length;
		return '<div class="best"><span class="lead">Best plans now<small>net per hour, FARM</small></span>' + f.map(function (x) {
			return '<button data-p="' + esc(x.r.slug) + '"><b>#' + x.r.rank + ' ' + esc(x.r.name) + '</b><i>' + money(x.p.perHour) + '/h</i><small>' + money(x.p.deposit) + ' · ' + x.p.kind.toLowerCase() + ' on ' + esc(x.p.chain) + '</small></button>';
		}).join('') + '<p class="note">' + top + ' of the 10 most valuable lose money at every deposit up to $100K: their TVL is so large that a $100K share of the drop earns less than the money\'s T-bill and risk charge. Value ranks the launch; net per hour ranks the farm.</p></div>';
	}
	// Farm portfolio: with a budget, take the FARM rows best per hour first until the money runs out.
	function m2(x) { return '$' + x.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
	function portfolio(list) {
		if (st.verdict !== 'FARM') return '';
		var left = st.budget, pick = [];
		list.slice().sort(function (a, b) { return b.p.perHour - a.p.perHour; }).forEach(function (x) { if (x.p.deposit <= left) { pick.push(x); left -= x.p.deposit; } });
		return '<div class="panel port"><div><h3>Farm portfolio · budget ' + select('budget', 'budget', [10000, 25000, 50000, 100000, 250000]) + '</h3><b>' + money(sum(pick, function (x) { return x.p.net; })) + ' net</b><span class="note">' + pick.length + ' farms, ' + money(st.budget - left) + ' deployed, ' +
			sum(pick, function (x) { return x.p.hours; }).toFixed(1) + ' h of work over ' + st.hold + ' days; expected drops ' + m2(sum(pick, function (x) { return x.p.drop; })) + ' - ' + m2(sum(pick, function (x) { return x.p.bill + x.p.capital; })) + ' cost = ' + m2(sum(pick, function (x) { return x.p.net; })) + ' net.</span></div>' +
			mini(['Farm, best net per hour first', 'Deposit', 'Chain', 'Drop', 'Cost', 'Net', 'Per hour'], pick.slice(0, 8).map(function (x) { var p = x.p; return tr([esc(x.r.name) + ' · ' + p.kind, money(p.deposit), esc(p.chain), money(p.drop), money(p.bill + p.capital), '<span class="kept">' + money(p.net) + '</span>', money(p.perHour)]); })) + '</div>';
	}

	// Detail: the value built term by term, the odds, the blind peers, the plan and what moves it.
	function p1(x) { return (x * 100).toFixed(1) + '%'; }
	function sg(x, d) { return (x < 0 ? ' - ' : ' + ') + Math.abs(x).toFixed(d); }
	function fx(l, v, n, c) { return '<div class="fx ' + (c || '') + '"><b>' + l + '</b><span>' + v + '</span><small>' + n + '</small></div>'; }
	function detail() {
		var i = rows.findIndex(function (x) { return x.r.slug === st.slug; });
		if (i < 0) return '<section class="panel">No protocol ' + esc(st.slug) + ' on the board.</section>';
		var x = rows[i], r = x.r, v = x.v, p = x.p, prev = rows[i - 1], next = rows[i + 1];
		var f = v.f, o = M.odds, H = M.horizonYears, c7 = r.c7 === null ? M.market7d : r.c7;
		var why = function (pt) { // each kept term's arithmetic, in log10 of the cap
			var e = ' = ' + sg(pt[1], 3).replace(' ', '') + ' log10', mv = M.value;
			if (/^Chain/.test(pt[0])) return mv.chains.toFixed(3) + ' x log10(' + Math.max(1, r.chains.length) + ' chain' + (r.chains.length > 1 ? 's' : '') + ')' + e + '; among traded peers more chains carry a lower cap for the same TVL';
			if (/^7-day/.test(pt[0])) return mv.growth.toFixed(3) + ' x ' + (f.g7 * 100).toFixed(1) + '% / 100' + e + '; its 7-day change, held within ±50%';
			if (/^Years/.test(pt[0])) return mv.years.toFixed(3) + ' x ln(' + f.years.toFixed(2) + ' + 0.25)' + e;
			return 'the ' + esc(r.category || 'no category') + ' effect, shrunk toward 0 (ridge ' + 6 + ')' + e;
		};
		var zt = [[o.b0, 'base'], [o.age * f.ly, 'age'], [(o.size || 0) * f.lt, 'size'], [(o.growth || 0) * f.g7, '7-day'], [(o.catShare || 0) * (M.catLogit[r.category || '-'] || 0), 'category']];
		var net = function (o) { var q = Dm.planAt(r, v, o.d || p.deposit, S(o)); return '<td class="' + (q.net > 0 ? 'hp' : 'hn') + '">' + money(q.net) + '</td>'; };
		var whatIf = [['as recorded', {}], ['TVL 30% lower', { tvl: r.tvl * 0.7 }], ['7-day change 0%', { c7: 0 }], ['7-day change +20%', { c7: 20 }], ['six more months, still no token', { age: (r.age === null ? Math.round(M.medianYears * 365) : r.age) + 182 }]];
		var nav = function (y, l) { return y ? '<button data-p="' + esc(y.r.slug) + '">' + l.replace('#', '#' + y.r.rank) + '</button>' : ''; };
		return '<div class="bar"><button data-go="board">← Board, filters kept</button>' + nav(prev, '‹ #') + nav(next, '# ›') + '</div>' +
			'<section class="panel head"><div class="rank">#' + r.rank + '<span class="note">of ' + rows.length + '</span></div><div><h2>' + esc(r.name) + tag(r) + '</h2><span class="note">' + esc(r.category || 'no category') + ' · ' + r.chains.length + ' chain' + (r.chains.length > 1 ? 's: ' : ': ') + esc(r.chains.slice(0, 6).join(', ')) + '</span><div class="stats">' + [['TVL', money(r.tvl)], ['7-day change', chg(r.c7)], ['No token for', age(r.age)], ['Listed', r.listed || '-']].map(function (q) { return '<span><small>' + q[0] + '</small>' + q[1] + '</span>'; }).join('') + '</div></div>' +
			'<div class="big"><span class="note">Implied value</span><b>' + money(v.implied) + '</b><span class="note">' + rangeBar(v) + 'P25-P75 ' + money(v.p25) + ' - ' + money(v.p75) + ' · P10-P90 ' + money(v.p10) + ' - ' + money(v.p90) + '</span></div>' +
			'<div class="big"><span class="note">Farm verdict</span>' + vd(p) + ' <b>' + money(p.perHour) + '/h</b><span class="note">net ' + money(p.net) + ' on ' + money(p.deposit) + ' over ' + p.hold + ' days</span></div></section>' +
			'<div class="cols"><div><section class="panel"><h3>How the figure is made <span class="fn">impliedValue()</span></h3>' +
				fx('TVL', money(r.tvl), 'DefiLlama, ' + D.meta.as_of + '; 7-day change ' + (r.c7 === null ? 'n/a' : sg(r.c7, 1).replace(' ', '').replace(' ', '') + '%') + ', the market ' + M.market7d.toFixed(1) + '%') +
				fx('× 7-day growth, one week on', 'x' + f.carry.toFixed(3), '1 + (' + c7.toFixed(2) + sg(-M.market7d, 2) + ') / 100: its 7-day change net of the market, held within ±25%') +
				v.parts.map(function (pt, k) { var m = Math.pow(10, pt[1]); return !k ? fx('Curve base at $100M TVL', money(m), '10^(' + M.value.b0.toFixed(2) + ' + ' + M.value.size.toFixed(3) + ' x 8): the line fitted on ' + D.comps.length + ' traded tokens, log10 cap on log10 TVL') :
					fx('× ' + (k > 1 ? esc(pt[0]) : 'size'), 'x' + m.toFixed(3), k > 1 ? why(pt) : '(' + money(r.tvl * f.carry) + ' / $100M)^' + M.value.size.toFixed(3) + ', TVL with growth against $100M'); }).join('') +
				fx('= Launch value, if a token launched today', money(v.launch), v.parts.map(function (pt, k) { return k ? 'x' + Math.pow(10, pt[1]).toFixed(3) : money(Math.pow(10, pt[1])); }).join(' ') + ', all from its own record', 'k') +
				fx('Token share of peers like it, now', p1(v.share), '1 / (1 + e^-z), z = ' + zt.map(function (q, k) { return (k ? sg(q[0], 2) : q[0].toFixed(2)) + ' ' + q[1]; }).join('') + ' = ' + zt.reduce(function (a, q) { return a + q[0]; }, 0).toFixed(2) + '; fitted on ' + D.ev.peers + ' peers') +
				fx('The same, ' + H + ' years on', p1(v.shareLater), 'its record ' + H + ' years older, still with no token') +
				fx('× Launch odds within ' + H + ' years', p1(v.odds), '(' + p1(v.shareLater) + ' - ' + p1(v.share) + ') / (100% - ' + p1(v.share) + '): a token in ' + H + ' years, given none for ' + age(r.age) + (r.group === 'offlist' ? '; x' + M.parentHaircut + ' as DefiLlama records a parent' : '')) +
				fx('= Implied value', money(v.implied), money(v.launch) + ' x ' + p1(v.odds) + ' = $' + v.implied.toLocaleString('en') + ', as board.json holds it; rank ' + r.rank + ' of ' + rows.length, 'k') + '</section>' +
			'<section class="panel"><h3>Nearest traded peers, priced blind</h3>' + mini(['Token trades', 'TVL', 'Market cap', 'Model, left out', 'Miss'], r.near.map(function (k) {
				var c = D.comps[k]; return tr([esc(c.name) + ' <span class="base">' + esc(c.symbol) + '</span>', money(c.tvl), money(c.mcap), money(c.pred), 'x' + (Math.max(c.mcap, c.pred) / Math.min(c.mcap, c.pred)).toFixed(2) + (c.mcap > c.pred ? ' low' : ' high')]);
			})) + '</section><section class="panel"><h3>Launch odds by age <span class="fn">launchOdds()</span></h3>' + oddsCurve(r) + '</section>' +
			'<section class="panel"><h3>Where it sits: traded (teal), board (amber), this one (rose)</h3>' + scatter(520, 160, x) + '</section></div>' +
			'<div><section class="panel"><h3>Farm plan: ' + p.kind.toLowerCase() + ' on ' + esc(p.chain) + ' <span class="fn">farmPlan()</span></h3>' + steps(p) + '</section><div class="grid">' +
			'<section class="panel"><h3>Net by deposit x drop share</h3><table class="mini heat"><tr><th>Deposit</th><th>5%</th><th>10%</th><th>20%</th></tr>' + [1000, 10000, 100000].map(function (d) { return '<tr><td>' + money(d) + '</td>' + net({ d: d, dropShare: 0.05 }) + net({ d: d, dropShare: 0.1 }) + net({ d: d, dropShare: 0.2 }) + '</tr>'; }).join('') + '</table></section>' +
			'<section class="panel"><h3>Net by weeks held, ' + money(p.deposit) + '</h3><table class="mini heat"><tr><th>4 wk</th><th>8 wk</th><th>13 wk</th><th>26 wk</th></tr><tr>' + [4, 8, 13, 26].map(function (w) { return net({ holdDays: w * 7 }); }).join('') + '</tr></table></section></div>' +
			'<section class="panel"><h3>What moves the value, on a changed record</h3>' + mini(['If', 'Launch value', 'Odds', 'Implied', 'vs now'], whatIf.map(function (w) { var y = Dm.impliedValue(Object.assign({}, r, w[1]), M); return tr([w[0], money(y.launch), pct(y.odds), money(y.implied), 'x' + (y.implied / v.implied).toFixed(2)]); })) +
			'<p class="note">Deposit: the smallest on the ladder that clears $25/h, else the largest if it nets anything, else the smallest. FARM clears $25/h, MARGINAL nets above zero, SKIP loses money.</p></section>' +
			'</div></div>';
	}
	// F(age) for this row's size, growth and category, and the odds within the horizon it implies.
	function oddsCurve(r) {
		var w = 520, h = 130, f = Dm.features(r, M), Xa = function (y) { return 30 + y / 6 * (w - 40); }, Yp = function (p) { return h - 18 - p * (h - 28); }, F = [], O = [];
		for (var y = 0.05; y <= 6; y += 0.1) { var g = Dm.launchOdds(Object.assign({}, f, { years: y }), r.category, M); F.push(Xa(y) + ',' + Yp(g.now)); O.push(Xa(y) + ',' + Yp(g.odds)); }
		var s = '<svg width="' + w + '" height="' + h + '">';
		[0, 0.5, 1].forEach(function (p) { s += '<line x1="30" x2="' + (w - 10) + '" y1="' + Yp(p) + '" y2="' + Yp(p) + '" stroke="#262f4d"/><text x="0" y="' + (Yp(p) + 3) + '">' + p * 100 + '%</text>'; });
		[0, 1, 2, 3, 4, 5, 6].forEach(function (a) { s += '<text x="' + (Xa(a) - 6) + '" y="' + (h - 3) + '">' + a + ' yr</text>'; });
		s += '<polyline points="' + F.join(' ') + '" fill="none" stroke="#7aa7ff" stroke-width="2"/><polyline points="' + O.join(' ') + '" fill="none" stroke="#ffb547" stroke-width="2" stroke-dasharray="4 3"/>';
		s += '<circle cx="' + Xa(f.years) + '" cy="' + Yp(Dm.launchOdds(f, r.category, M).odds) + '" r="5" fill="none" stroke="#f2618f" stroke-width="2"/></svg>';
		return s + '<span class="note">Blue F(age): share of peers like it that record a token. Dashed amber: odds of one within ' + M.horizonYears + ' years given none yet. Rose: this protocol at ' + age(r.age) + '.</span>';
	}

	// Token trades and the set-aside groups: what the board separates from the pre-token rows.
	function ledgerView(trades) {
		if (trades) return '<section class="panel"><h3>Token trades: the ' + D.comps.length + ' priced peers the value curve is fitted on, each priced by a fit that left it out</h3>' +
			mini(['Protocol', 'Category', 'TVL', 'Market cap', 'Cap / TVL', 'Model, left out', 'Miss'], D.comps.slice().sort(function (a, b) { return b.mcap - a.mcap; }).map(function (c) {
				return tr(['<b>' + esc(c.name) + '</b> <span class="base">' + esc(c.symbol) + '</span>', esc(c.category), money(c.tvl), money(c.mcap), (c.mcap / c.tvl).toFixed(2), money(c.pred), 'x' + (Math.max(c.mcap, c.pred) / Math.min(c.mcap, c.pred)).toFixed(2)]);
			})) + '</section>';
		return '<section class="panel"><h3>Not ranked, and why <span class="fn">groupOf()</span></h3>' + mini(['Group', 'Protocols', 'Largest by TVL'], D.ledger.slice(3).map(function (g) { return tr([g.label, g.n, esc(g.top.join(', '))]); })) +
			'<p class="note">The rule is the snapshot\'s own. A record is not proof: a protocol records no token, it is never said to have none.</p></section>';
	}

	function render() {
		compute();
		app.innerHTML = top() + (st.view === 'p' ? detail() : st.view === 'trades' || st.view === 'aside' ? ledgerView(st.view === 'trades') + ledger() : kpis() + method() + ledger() + evidence() + board());
	}
	app.addEventListener('click', function (e) {
		var t = e.target.closest('[data-go],[data-p],[data-set],[data-sort],[data-open],[data-act]'), d = t && t.dataset;
		if (!t || /SELECT|INPUT/.test(t.tagName)) return;
		if (d.go) return go(d.go);
		if (d.p) return go('p', d.p);
		if (d.act) { st = Object.assign({}, DEF); return go('board'); }
		if (d.set) { st[d.set] = d.val; return go('board'); }
		if (d.sort) { st.dir = st.sort === d.sort ? -st.dir : 1; st.sort = d.sort; return go('board'); }
		if (e.target.closest('.name b')) return go('p', d.open);
		st.open = st.open === d.open ? '' : d.open; go('board');
	});
	app.addEventListener('change', function (e) { var k = e.target.dataset.set; if (k && k !== 'q') { st[k] = typeof DEF[k] === 'number' ? Number(e.target.value) : e.target.value; go('board'); } });
	app.addEventListener('input', function (e) {
		if (e.target.dataset.set !== 'q') return;
		st.q = e.target.value; go('board');
		setTimeout(function () { var s = app.querySelector('[data-set=q]'); s.focus(); s.setSelectionRange(st.q.length, st.q.length); });
	});
	window.addEventListener('hashchange', function () { readHash(); render(); });
	readHash();
	render();
})();
