// Dawnline's fits, run by main.ts and again by the page. fitValue() and fitOdds() keep a term only when
// two blind tests back it: leave-one-out (or ten-fold) and walk-forward (older listings price newer ones).
(function (root) {
	'use strict';
	var Dm = typeof module === 'object' && module.exports ? require('./model.js') : root.Dawn;

	// ---- Launch value
	var TERMS = ['years', 'chains', 'growth', 'cat'], CAT_PEN = 6;
	var LABEL = { years: '+ years listed, log', chains: '+ chain count, log', growth: '+ 7-day growth', cat: '+ category, ridge ' + CAT_PEN };
	function design(r, M, terms, cats) {
		var f = Dm.features(r, M), x = [1, f.lt];
		if (terms.indexOf('years') >= 0) x.push(f.ly);
		if (terms.indexOf('chains') >= 0) x.push(f.lc);
		if (terms.indexOf('growth') >= 0) x.push(f.g7);
		if (terms.indexOf('placebo') >= 0) x.push(placebo(r));
		if (terms.indexOf('cat') >= 0) cats.forEach(function (c) { x.push((r.category || '-') === c ? 1 : 0); });
		return x;
	}
	function fitValue(rows, M) {
		// A cap under 1% or over 100x of TVL prices something else (a dead token, a parent business): screened out.
		var priced = rows.filter(function (r) { return r.group === 'comp'; }), cats = [];
		var comps = priced.filter(function (r) { return r.mcap >= r.tvl / 100 && r.mcap <= r.tvl * 100; });
		comps.forEach(function (r) { if (cats.indexOf(r.category || '-') < 0) cats.push(r.category || '-'); });
		cats.sort();
		var w = walk(comps);
		function score(terms) {
			return { loo: miss(loo(comps, M, terms, cats)), wf: miss(w.test.map(function (r) { return Math.log10(r.mcap) - predict(w.train, r, M, terms, cats); })) };
		}
		// A term stays when it cuts the two blind misses together (their geometric mean) by 1% or more; the
		// terms kept must then beat the size curve alone on both tests, or the size curve is all that stays.
		var flat = score(null), size = score([]), best = size, kept = [], gm = function (s) { return Math.sqrt(s.loo * s.wf); };
		var ladder = [{ term: 'flat multiple of TVL', loo: flat.loo, wf: flat.wf, kept: 'baseline' }, { term: 'size curve, log TVL', loo: size.loo, wf: size.wf, kept: 'kept' }];
		TERMS.forEach(function (t) {
			var s = score(kept.concat([t])), ok = gm(s) < gm(best) * 0.99;
			ladder.push({ term: LABEL[t], loo: s.loo, wf: s.wf, kept: ok ? 'kept' : 'tested, not kept' });
			if (ok) { kept.push(t); best = s; }
		});
		if (kept.length && !(best.loo < size.loo && best.wf < size.wf)) {
			kept = []; ladder.forEach(function (l, i) { if (i > 1) l.kept = 'tested, not kept'; });
		}
		var pl = score(kept.concat(['placebo']));
		ladder.push({ term: '+ placebo, random', loo: pl.loo, wf: pl.wf, kept: gm(pl) < gm(best) * 0.99 ? 'passed: suspect' : 'fails, as it must', placebo: true });
		// coef(): a fitted vector as the named terms model.js reads.
		var coef = function (b) {
			var j = 2, v = { b0: round(b[0], 5), size: round(b[1], 5) };
			['years', 'chains', 'growth'].forEach(function (t) { if (kept.indexOf(t) >= 0) v[t] = round(b[j++], 5); });
			if (kept.indexOf('cat') >= 0) { v.cat = {}; cats.forEach(function (c) { v.cat[c] = round(b[j++], 5); }); }
			return v;
		};
		var b = fitOn(comps, M, kept, cats), v = coef(b);
		// The printed range: quantiles of the blind residuals, then how often later peers land inside it.
		var res = loo(comps, M, kept, cats), tr = loo(w.train, M, kept, cats);
		var wf = w.test.map(function (r) { return Math.log10(r.mcap) - predict(w.train, r, M, kept, cats); });
		v.miss = { p10: round(quantile(res, 0.1), 4), p25: round(quantile(res, 0.25), 4), p75: round(quantile(res, 0.75), 4), p90: round(quantile(res, 0.9), 4) };
		var l3 = Math.log10(3), honesty = {
			within3: { loo: inside(res, -l3, l3), wf: inside(wf, -l3, l3) },
			in50: { loo: inside(res, v.miss.p25, v.miss.p75), wf: inside(wf, quantile(tr, 0.25), quantile(tr, 0.75)) },
			in80: { loo: inside(res, v.miss.p10, v.miss.p90), wf: inside(wf, quantile(tr, 0.1), quantile(tr, 0.9)) } };
		var rnd = seeded(20261114), slopes = [], levels = [], curves = [];
		for (var k = 0; k < 200; k++) {
			var bb = fitOn(comps.map(function () { return comps[Math.floor(rnd() * comps.length)]; }), M, kept, cats, b);
			slopes.push(bb[1]); levels.push(bb[0] + bb[1] * 8); curves.push(coef(bb));
		}
		var sd = function (x) { var m = mean(x); return Math.sqrt(mean(x.map(function (y) { return (y - m) * (y - m); }))); };
		return { value: v, ladder: ladder, honesty: honesty, boot: { size: round(sd(slopes), 4), level: round(sd(levels), 4) }, curves: curves,
			comps: comps, blind: comps.map(function (r, i) { return Math.round(Math.pow(10, Math.log10(r.mcap) - res[i])); }), n: comps.length, screened: priced.length - comps.length, wfTest: w.test.length };
	}
	function fitOn(rows, M, terms, cats, start) {
		var X = rows.map(function (r) { return design(r, M, terms, cats); }), n = X[0].length, nc = terms.indexOf('cat') >= 0 ? cats.length : 0;
		return robust(X, rows.map(function (r) { return Math.log10(r.mcap); }), X[0].map(function (_, j) { return j >= n - nc ? CAT_PEN : 0; }), start);
	}
	function predict(train, r, M, terms, cats, start) { // terms null: the flat baseline, the median cap/TVL multiple
		if (terms === null) return Math.log10(r.tvl) + quantile(train.map(function (t) { return Math.log10(t.mcap / t.tvl); }), 0.5);
		return dot(design(r, M, terms, cats), fitOn(train, M, terms, cats, start));
	}
	function loo(rows, M, terms, cats) {
		var all = terms === null ? null : fitOn(rows, M, terms, cats);
		return rows.map(function (r, i) { return Math.log10(r.mcap) - predict(rows.filter(function (_, j) { return j !== i; }), r, M, terms, cats, all); });
	}
	function miss(res) { return Math.pow(10, quantile(res.map(Math.abs), 0.5)); }
	function inside(x, lo, hi) { return x.filter(function (v) { return v >= lo && v <= hi; }).length / Math.max(1, x.length); }

	// ---- Token odds
	var OTERMS = ['size', 'growth', 'catShare'];
	var OLABEL = { size: '+ size, log TVL', growth: '+ 7-day growth', catShare: '+ category share, shrunk' };
	function has(r) { return r.symbol !== null ? 1 : 0; }
	function catLogits(rows) { // each category's token share, shrunk toward the base rate with 10 peers' weight
		var base = mean(rows.map(has)), by = {}, out = {};
		rows.forEach(function (r) { var c = r.category || '-'; (by[c] = by[c] || []).push(has(r)); });
		Object.keys(by).forEach(function (c) {
			var s = (by[c].reduce(function (a, b) { return a + b; }, 0) + 10 * base) / (by[c].length + 10);
			out[c] = round(Math.log(s / (1 - s)) - Math.log(base / (1 - base)), 4);
		});
		return out;
	}
	function odesign(r, M, terms, lg) {
		var f = Dm.features(r, M), x = [1, Math.log(f.years + 0.25)];
		if (terms.indexOf('size') >= 0) x.push(f.lt);
		if (terms.indexOf('growth') >= 0) x.push(f.g7);
		if (terms.indexOf('catShare') >= 0) x.push(lg[r.category || '-'] || 0);
		if (terms.indexOf('placebo') >= 0) x.push(placebo(r));
		return x;
	}
	function oprobs(train, test, M, terms) {
		if (terms === null) { var m = mean(train.map(has)); return test.map(function () { return m; }); }
		var lg = catLogits(train), b = logistic(train.map(function (r) { return odesign(r, M, terms, lg); }), train.map(has));
		return test.map(function (r) { return sig(dot(odesign(r, M, terms, lg), b)); });
	}
	function fitOdds(rows, M) {
		var peers = rows.filter(function (r) { return ['comp', 'nocap', 'watch', 'early', 'offlist'].indexOf(r.group) >= 0; }), y = peers.map(has);
		function oof(terms) { // ten-fold by position: each peer's share from a fit that left its fold out
			var p = [];
			for (var k = 0; k < 10; k++) {
				var test = [], idx = [];
				peers.forEach(function (r, i) { if (i % 10 === k) { test.push(r); idx.push(i); } });
				oprobs(peers.filter(function (_, i) { return i % 10 !== k; }), test, M, terms).forEach(function (q, t) { p[idx[t]] = q; });
			}
			return p;
		}
		function cv(terms) { return brier(oof(terms), y); }
		var w = walk(peers);
		function wf(terms) { return brier(oprobs(w.train, w.test, M, terms), w.test.map(has)); }
		var best = { cv: cv([]), wf: wf([]) }, kept = [];
		var ladder = [{ term: 'base rate', cv: cv(null), wf: wf(null), kept: 'baseline' }, { term: '+ years listed, log', cv: best.cv, wf: best.wf, kept: 'kept' }];
		OTERMS.forEach(function (t) {
			var s = { cv: cv(kept.concat([t])), wf: wf(kept.concat([t])) }, ok = s.cv < best.cv * 0.99 && s.wf < best.wf * 0.99;
			ladder.push({ term: OLABEL[t], cv: s.cv, wf: s.wf, kept: ok ? 'kept' : 'tested, not kept' });
			if (ok) { kept.push(t); best = s; }
		});
		var pt = kept.concat(['placebo']), pl = { cv: cv(pt), wf: wf(pt) };
		ladder.push({ term: '+ placebo, random', cv: pl.cv, wf: pl.wf, kept: pl.cv < best.cv * 0.99 && pl.wf < best.wf * 0.99 ? 'passed: suspect' : 'fails, as it must', placebo: true });
		var lg = catLogits(peers), b = logistic(peers.map(function (r) { return odesign(r, M, kept, lg); }), y), j = 2;
		var o = { b0: round(b[0], 5), age: round(b[1], 5) };
		if (kept.indexOf('size') >= 0) o.size = round(b[j++], 5);
		if (kept.indexOf('growth') >= 0) o.growth = round(b[j++], 5);
		if (kept.indexOf('catShare') >= 0) o.catShare = round(b[j++], 5);
		// Calibration: peers in fifths by their held-out share, the share stated against the share that record a token.
		var p = oof(kept), order = p.map(function (_, i) { return i; }).sort(function (a, b) { return p[a] - p[b] || a - b; }), calib = [];
		for (var f = 0; f < 5; f++) {
			var part = order.slice(Math.floor(f * order.length / 5), Math.floor((f + 1) * order.length / 5));
			calib.push({ stated: round(mean(part.map(function (i) { return p[i]; })), 4), seen: round(mean(part.map(function (i) { return y[i]; })), 4), n: part.length });
		}
		return { odds: o, catLogit: lg, ladder: ladder, calib: calib, n: peers.length, tokens: y.filter(Boolean).length, base: round(mean(y), 4) };
	}

	// fitAll(): the whole model from the snapshot's rows, the same object main.ts writes into data.js.
	function fitAll(rows) {
		var ranked = rows.filter(function (r) { return r.group === 'watch' || r.group === 'early' || r.group === 'offlist'; });
		var M = { market7d: round(quantile(rows.filter(function (r) { return r.c7 !== null; }).map(function (r) { return r.c7; }), 0.5), 4),
			medianYears: round(quantile(ranked.filter(function (r) { return r.age !== null; }).map(function (r) { return r.age / 365; }), 0.5), 4),
			horizonYears: 2, parentHaircut: 0.5 };
		var V = fitValue(rows, M);
		M.value = V.value;
		var O = fitOdds(rows, M);
		M.odds = O.odds; M.catLogit = O.catLogit;
		return { M: M, V: V, O: O };
	}

	// ---- The ledger
	var BRIDGE = ['Bridge', 'Canonical Bridge'], STAKED = ['Liquid Staking', 'Liquid Restaking', 'Restaked BTC'];
	var VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/, WRAPPED = /\b(wrapped|staked|staking)\b/i;
	var EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
	function setAside(p) {
		if (p.category === 'CEX' || EXCHANGE.test(p.name)) return 'exchange';
		if (BRIDGE.indexOf(p.category) >= 0) return 'bridge';
		if (STAKED.indexOf(p.category) >= 0) return 'staked';
		if (VERSIONED.test(p.name) || WRAPPED.test(p.name)) return 'versioned';
		return null;
	}
	// One group per protocol: token on record (priced comparable, product, no cap), ranked, or set aside.
	function groupOf(p, watch, floor) {
		if (p.symbol !== null) return !(p.mcap > 0) ? 'nocap' : setAside(p) === null ? 'comp' : 'product';
		if (watch[p.slug]) return 'watch';
		return setAside(p) || (p.tvl >= floor ? 'offlist' : 'early');
	}

	// ---- Numerics
	function mean(x) { var s = 0; for (var i = 0; i < x.length; i++) s += x[i]; return x.length ? s / x.length : 0; }
	function quantile(x, q) {
		if (!x.length) return 0;
		var s = x.slice().sort(function (a, b) { return a - b; }), at = (s.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at);
		return s[lo] + (s[hi] - s[lo]) * (at - lo);
	}
	function dot(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
	function round(x, d) { var f = Math.pow(10, d); return Math.round(x * f) / f; }
	function solve(A, b) { // Gauss-Jordan with partial pivoting
		var n = b.length, M = A.map(function (r, i) { return r.concat([b[i]]); });
		for (var c = 0; c < n; c++) {
			var p = c;
			for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
			var t = M[c]; M[c] = M[p]; M[p] = t;
			if (Math.abs(M[c][c]) < 1e-12) continue;
			for (r = 0; r < n; r++) if (r !== c) { var f = M[r][c] / M[c][c]; for (var k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
		}
		return M.map(function (r, i) { return Math.abs(r[i]) < 1e-12 ? 0 : r[n] / r[i]; });
	}
	function gram(X, w, y, pen) { // X'WX + diag(pen) and X'Wy
		var k = X[0].length, A = [], v = [], i, a, c;
		for (a = 0; a < k; a++) { A.push(new Array(k).fill(0)); v.push(0); }
		for (i = 0; i < X.length; i++) { // only a row's nonzero columns add anything (category flags are mostly 0)
			var x = X[i], nz = [], p, q;
			for (a = 0; a < k; a++) if (x[a] !== 0) nz.push(a);
			for (p = 0; p < nz.length; p++) { a = nz[p]; v[a] += w[i] * x[a] * y[i]; for (q = 0; q < nz.length; q++) { c = nz[q]; A[a][c] += w[i] * x[a] * x[c]; } }
		}
		for (a = 0; a < k; a++) A[a][a] += pen[a];
		return [A, v];
	}
	function normal(X, w, y, pen) { var g = gram(X, w, y, pen); return solve(g[0], g[1]); }
	function chol(A, b) { // A symmetric positive definite: Cholesky, a sixth of the work; else Gauss-Jordan
		var n = b.length, L = [], i, j, k, s;
		for (i = 0; i < n; i++) {
			L.push(new Array(n).fill(0));
			for (j = 0; j <= i; j++) {
				for (s = A[i][j], k = 0; k < j; k++) s -= L[i][k] * L[j][k];
				if (i === j) { if (s <= 1e-12) return solve(A, b); L[i][i] = Math.sqrt(s); } else L[i][j] = s / L[j][j];
			}
		}
		var z = [], x = new Array(n);
		for (i = 0; i < n; i++) { for (s = b[i], k = 0; k < i; k++) s -= L[i][k] * z[k]; z.push(s / L[i][i]); }
		for (i = n - 1; i >= 0; i--) { for (s = z[i], k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
		return x;
	}
	// Huber loss: a miss past 0.5 log10 (x3.16) counts linearly, not squared, so a token priced on something
	// its TVL does not show cannot drag the curve for every other row. Newton steps: rows inside the band
	// form the curvature, every row pulls by its clipped miss; it stops once a step moves nothing.
	var HUBER = 0.5;
	function robust(X, y, pen, start) { // start: a nearby fit to begin from (a leave-one-out from the full fit)
		var k = X[0].length, n = X.length, nz = X.map(function (x) { var s = []; for (var a = 0; a < k; a++) if (x[a] !== 0) s.push(a); return s; });
		function step(w, t) { // solve (X'WX + diag(pen)) d = X't - pen b, on each row's nonzero columns
			var A = [], v = new Array(k).fill(0), i, p, q, a, c;
			for (a = 0; a < k; a++) A.push(new Array(k).fill(0));
			for (i = 0; i < n; i++) for (p = 0; p < nz[i].length; p++) {
				a = nz[i][p]; v[a] += X[i][a] * t[i];
				if (w[i]) for (q = 0; q < nz[i].length; q++) { c = nz[i][q]; A[a][c] += X[i][a] * X[i][c]; }
			}
			for (a = 0; a < k; a++) { A[a][a] += pen[a]; v[a] -= pen[a] * b[a]; }
			return chol(A, v);
		}
		function loss(c) { // the Huber objective with its ridge
			var L = 0, i, e;
			for (i = 0; i < n; i++) { e = Math.abs(y[i] - dot(X[i], c)); L += e <= HUBER ? e * e / 2 : HUBER * (e - HUBER / 2); }
			for (i = 0; i < k; i++) L += pen[i] * c[i] * c[i] / 2;
			return L;
		}
		var b = start ? start.slice() : new Array(k).fill(0);
		if (!start) b = step(X.map(function () { return 1; }), y);
		for (var it = 0, now = loss(b); it < 50; it++) {
			var r = X.map(function (x, i) { return y[i] - dot(x, b); });
			var d = step(r.map(function (e) { return Math.abs(e) <= HUBER ? 1 : 0; }), r.map(function (e) { return Math.max(-HUBER, Math.min(HUBER, e)); }));
			for (var h = 1, c = b; h > 1e-6; h /= 2) { // halve the step until the objective falls
				c = b.map(function (v, j) { return v + h * d[j]; });
				if (loss(c) <= now) break;
			}
			var next = loss(c);
			if (!(next <= now)) break;
			var m = 0;
			for (var j = 0; j < k; j++) m = Math.max(m, Math.abs(c[j] - b[j]));
			b = c; now = next;
			if (m < 1e-9) break;
		}
		return b;
	}
	function sig(z) { return 1 / (1 + Math.exp(-z)); }
	function logistic(X, y) { // Newton steps, ridge 1 on every coefficient but the intercept
		var k = X[0].length, b = new Array(k).fill(0), pen = b.map(function (_, j) { return j ? 1 : 0; });
		for (var it = 0; it < 25; it++) {
			var p = X.map(function (x) { return sig(dot(x, b)); }), w = p.map(function (q) { return Math.max(q * (1 - q), 1e-6); });
			var z = X.map(function (x, i) { return dot(x, b) + (y[i] - p[i]) / w[i]; }); // working response
			var nb = normal(X, w, z, pen), d = 0;
			for (var j = 0; j < k; j++) d = Math.max(d, Math.abs(nb[j] - b[j]));
			b = nb;
			if (d < 1e-9) break;
		}
		return b;
	}
	function brier(p, y) { return mean(p.map(function (q, i) { return (q - y[i]) * (q - y[i]); })); }
	function seeded(a) { return function () { a = (a + 0x6d2b79f5) >>> 0; var t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
	// Placebo: a number in -0.5..0.5 drawn from the slug alone. A test that let it in would be letting noise in.
	function placebo(r) { var h = 0x811c9dc5; for (var i = 0; i < r.slug.length; i++) h = Math.imul(h ^ r.slug.charCodeAt(i), 0x01000193) >>> 0; return seeded(h)() - 0.5; }
	// Walk-forward split: the first two thirds by listing day train, the later third tests.
	function walk(rows) {
		var dated = rows.filter(function (r) { return r.listed; }).sort(function (a, b) { return a.listed < b.listed ? -1 : a.listed > b.listed ? 1 : a.slug < b.slug ? -1 : 1; });
		var test = dated.slice(Math.floor(dated.length * 2 / 3)), inTest = {};
		test.forEach(function (r) { inTest[r.slug] = 1; });
		return { train: rows.filter(function (r) { return !inTest[r.slug]; }), test: test };
	}

	var api = { groupOf: groupOf, fitValue: fitValue, fitOdds: fitOdds, fitAll: fitAll, round: round };
	if (typeof module === 'object' && module.exports) module.exports = api; else root.DawnFit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
