// Dawnline's fits, run by main.ts and again by the page. fitValue() and fitOdds() keep a term only when
// two blind tests agree: leave-one-out (or ten-fold) and walk-forward (older listings price newer ones).
(function (root) {
  'use strict';
  var Dm = typeof module === 'object' && module.exports ? require('./model.js') : root.Dawn;

  // ---- The ledger ------------------------------------------------------------------------------------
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

  // ---- Numerics --------------------------------------------------------------------------------------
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
  function normal(X, w, y, pen) { // solve (X'WX + diag(pen)) b = X'Wy
    var k = X[0].length, A = [], v = [], i, a, c;
    for (a = 0; a < k; a++) { A.push(new Array(k).fill(0)); v.push(0); }
    for (i = 0; i < X.length; i++) for (a = 0; a < k; a++) { v[a] += w[i] * X[i][a] * y[i]; for (c = 0; c < k; c++) A[a][c] += w[i] * X[i][a] * X[i][c]; }
    for (a = 0; a < k; a++) A[a][a] += pen[a];
    return solve(A, v);
  }
  function ridge(X, y, pen) { return normal(X, X.map(function () { return 1; }), y, pen); }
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
  // Walk-forward split: the first two thirds by listing day train, the later third tests.
  function walk(rows) {
    var dated = rows.filter(function (r) { return r.listed; }).sort(function (a, b) { return a.listed < b.listed ? -1 : a.listed > b.listed ? 1 : a.slug < b.slug ? -1 : 1; });
    var test = dated.slice(Math.floor(dated.length * 2 / 3)), inTest = {};
    test.forEach(function (r) { inTest[r.slug] = 1; });
    return { train: rows.filter(function (r) { return !inTest[r.slug]; }), test: test };
  }

  // ---- Launch value ----------------------------------------------------------------------------------
  var TERMS = ['years', 'chains', 'growth', 'cat'], CAT_PEN = 6;
  var LABEL = { years: '+ years listed, log', chains: '+ chain count, log', growth: '+ 7-day growth', cat: '+ category effect, ridge ' + CAT_PEN };
  function design(r, M, terms, cats) {
    var f = Dm.features(r, M), x = [1, f.lt];
    if (terms.indexOf('years') >= 0) x.push(f.ly);
    if (terms.indexOf('chains') >= 0) x.push(f.lc);
    if (terms.indexOf('growth') >= 0) x.push(f.g7);
    if (terms.indexOf('cat') >= 0) cats.forEach(function (c) { x.push((r.category || '-') === c ? 1 : 0); });
    return x;
  }
  function fitOn(rows, M, terms, cats) {
    var X = rows.map(function (r) { return design(r, M, terms, cats); }), n = X[0].length, nc = terms.indexOf('cat') >= 0 ? cats.length : 0;
    return ridge(X, rows.map(function (r) { return Math.log10(r.mcap); }), X[0].map(function (_, j) { return j >= n - nc ? CAT_PEN : 0; }));
  }
  function predict(train, r, M, terms, cats) { // terms null: the flat baseline, the median cap/TVL multiple
    if (terms === null) return Math.log10(r.tvl) + quantile(train.map(function (t) { return Math.log10(t.mcap / t.tvl); }), 0.5);
    return dot(design(r, M, terms, cats), fitOn(train, M, terms, cats));
  }
  function loo(rows, M, terms, cats) {
    return rows.map(function (r, i) { return Math.log10(r.mcap) - predict(rows.filter(function (_, j) { return j !== i; }), r, M, terms, cats); });
  }
  function miss(res) { return Math.pow(10, quantile(res.map(Math.abs), 0.5)); }
  function inside(x, lo, hi) { return x.filter(function (v) { return v >= lo && v <= hi; }).length / Math.max(1, x.length); }

  function fitValue(rows, M) {
    var comps = rows.filter(function (r) { return r.group === 'comp'; }), cats = [];
    comps.forEach(function (r) { if (cats.indexOf(r.category || '-') < 0) cats.push(r.category || '-'); });
    cats.sort();
    var w = walk(comps);
    function score(terms) {
      return { loo: miss(loo(comps, M, terms, cats)), wf: miss(w.test.map(function (r) { return Math.log10(r.mcap) - predict(w.train, r, M, terms, cats); })) };
    }
    var flat = score(null), best = score([]), kept = [];
    var ladder = [{ term: 'flat median multiple of TVL', loo: flat.loo, wf: flat.wf, kept: 'baseline' }, { term: 'size curve, log TVL', loo: best.loo, wf: best.wf, kept: 'kept' }];
    TERMS.forEach(function (t) {
      var s = score(kept.concat([t])), ok = s.loo < best.loo * 0.99 && s.wf < best.wf * 0.99;
      ladder.push({ term: LABEL[t], loo: s.loo, wf: s.wf, kept: ok ? 'kept' : 'tested, not kept' });
      if (ok) { kept.push(t); best = s; }
    });
    var b = fitOn(comps, M, kept, cats), j = 2, v = { b0: round(b[0], 5), size: round(b[1], 5) };
    if (kept.indexOf('years') >= 0) v.years = round(b[j++], 5);
    if (kept.indexOf('chains') >= 0) v.chains = round(b[j++], 5);
    if (kept.indexOf('growth') >= 0) v.growth = round(b[j++], 5);
    if (kept.indexOf('cat') >= 0) { v.cat = {}; cats.forEach(function (c) { v.cat[c] = round(b[j++], 5); }); }
    // The printed range: quantiles of the blind residuals, then how often later peers land inside it.
    var res = loo(comps, M, kept, cats), tr = loo(w.train, M, kept, cats);
    var wf = w.test.map(function (r) { return Math.log10(r.mcap) - predict(w.train, r, M, kept, cats); });
    v.miss = { p10: round(quantile(res, 0.1), 4), p25: round(quantile(res, 0.25), 4), p75: round(quantile(res, 0.75), 4), p90: round(quantile(res, 0.9), 4) };
    var l3 = Math.log10(3), honesty = {
      within3: { loo: inside(res, -l3, l3), wf: inside(wf, -l3, l3) },
      in50: { loo: inside(res, v.miss.p25, v.miss.p75), wf: inside(wf, quantile(tr, 0.25), quantile(tr, 0.75)) },
      in80: { loo: inside(res, v.miss.p10, v.miss.p90), wf: inside(wf, quantile(tr, 0.1), quantile(tr, 0.9)) } };
    var rnd = seeded(20261114), slopes = [], levels = [];
    for (var k = 0; k < 200; k++) {
      var bb = fitOn(comps.map(function () { return comps[Math.floor(rnd() * comps.length)]; }), M, kept, cats);
      slopes.push(bb[1]); levels.push(bb[0] + bb[1] * 8);
    }
    var sd = function (x) { var m = mean(x); return Math.sqrt(mean(x.map(function (y) { return (y - m) * (y - m); }))); };
    return { value: v, ladder: ladder, honesty: honesty, boot: { size: round(sd(slopes), 4), level: round(sd(levels), 4) },
      comps: comps, blind: comps.map(function (r, i) { return Math.round(Math.pow(10, Math.log10(r.mcap) - res[i])); }), n: comps.length, wfTest: w.test.length };
  }

  // ---- Token odds ------------------------------------------------------------------------------------
  var OTERMS = ['size', 'growth', 'catShare'];
  var OLABEL = { size: '+ size, log TVL', growth: '+ 7-day growth', catShare: '+ category token share, shrunk' };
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
    return x;
  }
  function oprobs(train, test, M, terms) {
    if (terms === null) { var m = mean(train.map(has)); return test.map(function () { return m; }); }
    var lg = catLogits(train), b = logistic(train.map(function (r) { return odesign(r, M, terms, lg); }), train.map(has));
    return test.map(function (r) { return sig(dot(odesign(r, M, terms, lg), b)); });
  }
  function fitOdds(rows, M) {
    var peers = rows.filter(function (r) { return ['comp', 'nocap', 'watch', 'early', 'offlist'].indexOf(r.group) >= 0; }), y = peers.map(has);
    function cv(terms) { // ten-fold by position
      var p = [];
      for (var k = 0; k < 10; k++) {
        var test = [], idx = [];
        peers.forEach(function (r, i) { if (i % 10 === k) { test.push(r); idx.push(i); } });
        oprobs(peers.filter(function (_, i) { return i % 10 !== k; }), test, M, terms).forEach(function (q, t) { p[idx[t]] = q; });
      }
      return brier(p, y);
    }
    var w = walk(peers);
    function wf(terms) { return brier(oprobs(w.train, w.test, M, terms), w.test.map(has)); }
    var best = { cv: cv([]), wf: wf([]) }, kept = [];
    var ladder = [{ term: 'base rate', cv: cv(null), wf: wf(null), kept: 'baseline' }, { term: '+ years listed, log', cv: best.cv, wf: best.wf, kept: 'kept' }];
    OTERMS.forEach(function (t) {
      var s = { cv: cv(kept.concat([t])), wf: wf(kept.concat([t])) }, ok = s.cv < best.cv * 0.99 && s.wf < best.wf * 0.99;
      ladder.push({ term: OLABEL[t], cv: s.cv, wf: s.wf, kept: ok ? 'kept' : 'tested, not kept' });
      if (ok) { kept.push(t); best = s; }
    });
    var lg = catLogits(peers), b = logistic(peers.map(function (r) { return odesign(r, M, kept, lg); }), y), j = 2;
    var o = { b0: round(b[0], 5), age: round(b[1], 5) };
    if (kept.indexOf('size') >= 0) o.size = round(b[j++], 5);
    if (kept.indexOf('growth') >= 0) o.growth = round(b[j++], 5);
    if (kept.indexOf('catShare') >= 0) o.catShare = round(b[j++], 5);
    return { odds: o, catLogit: lg, ladder: ladder, n: peers.length, tokens: y.filter(Boolean).length, base: round(mean(y), 4) };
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

  var api = { groupOf: groupOf, fitValue: fitValue, fitOdds: fitOdds, fitAll: fitAll, round: round };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.DawnFit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
