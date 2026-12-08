// Dawnline's fits, run by main.ts and again by the page. fitValue() and fitOdds() keep a term only when
// two blind tests back it: leave-one-out (or ten-fold) and walk-forward (older listings price newer ones).
(function (root) {
	'use strict';
	var node = typeof module === 'object' && module.exports, Dm = node ? require('./model.js') : root.Dawn, St = node ? require('./stats.js') : root.DawnStats; // stats.js: the numerics
	var mean = St.mean, quantile = St.quantile, dot = St.dot, round = St.round, robust = St.robust, sig = St.sig, logistic = St.logistic, brier = St.brier, auc = St.auc, seeded = St.seeded, placebo = St.placebo, walk = St.walk;

	// ---- Launch value
	var TERMS = ['years', 'chains', 'growth', 'cat'], CAT_PEN = 6;
	// The placebo is tested as 9 random draws, and the ladder prints their median: one draw can clear the 1% bar by luck.
	var PLACEBOS = 9;
	function noise(r, terms, x) { terms.forEach(function (t) { if (t.indexOf('placebo:') === 0) x.push(placebo(r, +t.slice(8))); }); }
	function placebos(score, keys) {
		for (var k = 0, d = []; k < PLACEBOS; k++) d.push(score('placebo:' + k));
		var m = {}; keys.forEach(function (key) { m[key] = quantile(d.map(function (s) { return s[key]; }), 0.5); });
		return { median: m, draws: d };
	}
	var LABEL = { years: '+ years listed, log', chains: '+ chain count, log', growth: '+ 7-day growth', cat: '+ category, ridge ' + CAT_PEN };
	function design(r, M, terms, cats) {
		var f = Dm.features(r, M), x = [1, f.lt];
		if (terms.indexOf('years') >= 0) x.push(f.ly);
		if (terms.indexOf('chains') >= 0) x.push(f.lc);
		if (terms.indexOf('growth') >= 0) x.push(f.g7);
		noise(r, terms, x);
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
		var pd = placebos(function (t) { return score(kept.concat([t])); }, ['loo', 'wf']), pl = pd.median, pass = function (s) { return gm(s) < gm(best) * 0.99; };
		ladder.push({ term: '+ placebo, ' + PLACEBOS + ' draws', loo: pl.loo, wf: pl.wf, kept: pass(pl) ? 'passed: suspect' : 'fails, as it must', placebo: true, passed: pd.draws.filter(pass).length });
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
	var OTERMS = ['size', 'growth', 'catShare', 'kin'];
	var OLABEL = { size: '+ size, log TVL', growth: '+ 7-day growth', catShare: '+ category share, shrunk', kin: '+ name kin records a token' };
	function has(r) { return r.symbol !== null ? 1 : 0; }
	// Kin: another peer whose name opens with the same word (3+ letters) records a token, as a brand's products
	// share the brand's token. The fit reads it so the age curve is not bent by them; the board holds it at 0,
	// pricing a token of a protocol's own.
	function word(r) { var w = (r.name.toLowerCase().match(/[a-z0-9]+/) || [''])[0]; return w.length > 2 ? w : ''; }
	function kinCounts(rows) { var n = {}; rows.forEach(function (r) { if (has(r) && word(r)) n[word(r)] = (n[word(r)] || 0) + 1; }); return n; }
	function catLogits(rows) { // each category's token share, shrunk toward the base rate with 10 peers' weight
		var base = mean(rows.map(has)), by = {}, out = {};
		rows.forEach(function (r) { var c = r.category || '-'; (by[c] = by[c] || []).push(has(r)); });
		Object.keys(by).forEach(function (c) {
			var s = (by[c].reduce(function (a, b) { return a + b; }, 0) + 10 * base) / (by[c].length + 10);
			out[c] = round(Math.log(s / (1 - s)) - Math.log(base / (1 - base)), 4);
		});
		return out;
	}
	function odesign(r, M, terms, lg, kn, own) { // own: r is in the fit, so its own token is not its kin's
		var f = Dm.features(r, M), x = [1, Math.log(f.years + 0.25)];
		if (terms.indexOf('size') >= 0) x.push(f.lt);
		if (terms.indexOf('growth') >= 0) x.push(f.g7);
		if (terms.indexOf('catShare') >= 0) x.push(lg[r.category || '-'] || 0);
		if (terms.indexOf('kin') >= 0) x.push((kn[word(r)] || 0) - (own ? has(r) : 0) > 0 ? 1 : 0);
		noise(r, terms, x);
		return x;
	}
	function oprobs(train, test, M, terms) {
		if (terms === null) { var m = mean(train.map(has)); return test.map(function () { return m; }); }
		var lg = catLogits(train), kn = kinCounts(train), b = logistic(train.map(function (r) { return odesign(r, M, terms, lg, kn, true); }), train.map(has));
		return test.map(function (r) { return sig(dot(odesign(r, M, terms, lg, kn, false), b)); });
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
		var pd = placebos(function (t) { var pt = kept.concat([t]); return { cv: cv(pt), wf: wf(pt) }; }, ['cv', 'wf']), pl = pd.median, pass = function (s) { return s.cv < best.cv * 0.99 && s.wf < best.wf * 0.99; };
		ladder.push({ term: '+ placebo, ' + PLACEBOS + ' draws', cv: pl.cv, wf: pl.wf, kept: pass(pl) ? 'passed: suspect' : 'fails, as it must', placebo: true, passed: pd.draws.filter(pass).length });
		var lg = catLogits(peers), kn = kinCounts(peers), b = logistic(peers.map(function (r) { return odesign(r, M, kept, lg, kn, true); }), y), j = 2;
		var o = { b0: round(b[0], 5), age: round(b[1], 5) };
		if (kept.indexOf('size') >= 0) o.size = round(b[j++], 5);
		if (kept.indexOf('growth') >= 0) o.growth = round(b[j++], 5);
		if (kept.indexOf('catShare') >= 0) o.catShare = round(b[j++], 5);
		if (kept.indexOf('kin') >= 0) o.kin = round(b[j++], 5); // fitted, then held at 0 on the board (model.js reads no kin)
		// Calibration: peers in fifths by their held-out share, the share stated against the share that record a token.
		var p = oof(kept), order = p.map(function (_, i) { return i; }).sort(function (a, b) { return p[a] - p[b] || a - b; }), calib = [];
		for (var f = 0; f < 5; f++) {
			var part = order.slice(Math.floor(f * order.length / 5), Math.floor((f + 1) * order.length / 5));
			calib.push({ stated: round(mean(part.map(function (i) { return p[i]; })), 4), seen: round(mean(part.map(function (i) { return y[i]; })), 4), n: part.length });
		}
		var auc2 = { cv: round(auc(p, y), 3), wf: round(auc(oprobs(w.train, w.test, M, kept), w.test.map(has)), 3) };
		return { odds: o, catLogit: lg, ladder: ladder, calib: calib, auc: auc2, n: peers.length, tokens: y.filter(Boolean).length, base: round(mean(y), 4) };
	}

	// fitAll(): the whole model from the snapshot's rows, the same object main.ts writes into data.js.
	function fitAll(rows) {
		var ranked = rows.filter(function (r) { return r.group === 'watch' || r.group === 'early' || r.group === 'offlist'; });
		var M = { market7d: round(quantile(rows.filter(function (r) { return r.c7 !== null; }).map(function (r) { return r.c7; }), 0.5), 4),
			medianYears: round(quantile(ranked.filter(function (r) { return r.age !== null; }).map(function (r) { return r.age / 365; }), 0.5), 4),
			medianTvl: Math.round(quantile(ranked.map(function (r) { return r.tvl; }), 0.5)), // valueSplit()'s median protocol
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

	var api = { groupOf: groupOf, fitValue: fitValue, fitOdds: fitOdds, fitAll: fitAll, round: round };
	if (typeof module === 'object' && module.exports) module.exports = api; else root.DawnFit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
