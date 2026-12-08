// Dawnline's numerics, shared by refit.js in Node and on the page: the Huber and logistic fits under the
// value and odds models, Brier scores, and the placebo and walk-forward split the blind tests use.
(function (root) {
	'use strict';
	function brier(p, y) { return mean(p.map(function (q, i) { return (q - y[i]) * (q - y[i]); })); }
	// AUC: the chance a peer that records a token is given a higher share than one that does not (ties count half),
	// from the rank sum of the shares, tied shares sharing their mean rank.
	function auc(p, y) {
		var o = p.map(function (_, i) { return i; }).sort(function (a, b) { return p[a] - p[b]; }), rank = [], pos = 0, sum = 0;
		for (var i = 0; i < o.length;) {
			var j = i; while (j < o.length && p[o[j]] === p[o[i]]) j++;
			for (var k = i; k < j; k++) rank[o[k]] = (i + j + 1) / 2;
			i = j;
		}
		y.forEach(function (v, i) { if (v) { pos++; sum += rank[i]; } });
		return (sum - pos * (pos + 1) / 2) / (pos * (y.length - pos));
	}
	// Placebo: a number in -0.5..0.5 drawn from the slug alone, draw k of many. A test that let it in would be letting noise in.
	function placebo(r, k) { var h = 0x811c9dc5; for (var i = 0; i < r.slug.length; i++) h = Math.imul(h ^ r.slug.charCodeAt(i), 0x01000193) >>> 0; return seeded((h ^ Math.imul(k || 0, 0x9e3779b9)) >>> 0)() - 0.5; }
	function seeded(a) { return function () { a = (a + 0x6d2b79f5) >>> 0; var t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
	// Walk-forward split: the first two thirds by listing day train, the later third tests.
	function walk(rows) {
		var dated = rows.filter(function (r) { return r.listed; }).sort(function (a, b) { return a.listed < b.listed ? -1 : a.listed > b.listed ? 1 : a.slug < b.slug ? -1 : 1; });
		var test = dated.slice(Math.floor(dated.length * 2 / 3)), inTest = {};
		test.forEach(function (r) { inTest[r.slug] = 1; });
		return { train: rows.filter(function (r) { return !inTest[r.slug]; }), test: test };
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

	var api = { mean: mean, quantile: quantile, dot: dot, round: round, solve: solve, normal: normal, chol: chol, robust: robust, sig: sig, logistic: logistic, brier: brier, auc: auc, seeded: seeded, placebo: placebo, walk: walk };
	if (typeof module === 'object' && module.exports) module.exports = api; else root.DawnStats = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
