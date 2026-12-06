// Dawnline's two charts as SVG strings, drawn from what render.js passes in: the cap-on-TVL scatter of the
// traded peers and the board, and one protocol's launch-odds curve by age.
(function (root) {
	'use strict';
	function scatter(D, rows, M, w, h, hi) {
		var X = function (t) { return 28 + (Math.log10(t) - 6.7) / 3.5 * (w - 34); }, Y = function (v) { return h - 16 - (Math.log10(Math.max(v, 1e5)) - 5) / 5.5 * (h - 22); };
		var s = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">', dot = function (x, y, r, c) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '" opacity=".75"/>'; };
		['10M', '100M', '1B', '10B'].forEach(function (l, i) { var x = X(Math.pow(10, i + 7)); s += '<line x1="' + x + '" x2="' + x + '" y1="4" y2="' + (h - 16) + '" stroke="#262f4d"/><text x="' + (x - 10) + '" y="' + (h - 3) + '">$' + l + '</text>'; });
		['1M', '100M', '10B'].forEach(function (l, i) { s += '<text x="0" y="' + (Y(Math.pow(10, 6 + 2 * i)) + 3) + '">' + l + '</text>'; });
		D.comps.forEach(function (c) { s += dot(X(c.tvl), Y(c.mcap), 2.4, '#4fd6be'); });
		rows.forEach(function (x) { s += dot(X(x.r.tvl), Y(x.v.launch), 2, '#ffb547'); });
		for (var t = 6.8, pts = [], ly = Math.log(M.medianYears + 0.25); t <= 10.1; t += 0.1) pts.push(X(Math.pow(10, t)) + ',' + Y(Math.pow(10, M.value.b0 + M.value.size * t + (M.value.years || 0) * ly)));
		s += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#eef0f8" stroke-width="1.5"/>';
		if (hi) s += '<circle cx="' + X(hi.r.tvl) + '" cy="' + Y(hi.v.launch) + '" r="6" fill="none" stroke="#f2618f" stroke-width="2"/>';
		return s + '</svg>';
	}
	// F(age) for this row's size, growth and category, and the odds it implies.
	function oddsCurve(Dm, M, r, ageText) {
		var w = 520, h = 130, f = Dm.features(r, M), Xa = function (y) { return 30 + y / 6 * (w - 40); }, Yp = function (p) { return h - 18 - p * (h - 28); }, F = [], O = [];
		for (var y = 0.05; y <= 6; y += 0.1) { var g = Dm.launchOdds(Object.assign({}, f, { years: y }), r.category, M); F.push(Xa(y) + ',' + Yp(g.now)); O.push(Xa(y) + ',' + Yp(g.odds)); }
		var s = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">';
		[0, 0.5, 1].forEach(function (p) { s += '<line x1="30" x2="' + (w - 10) + '" y1="' + Yp(p) + '" y2="' + Yp(p) + '" stroke="#262f4d"/><text x="0" y="' + (Yp(p) + 3) + '">' + p * 100 + '%</text>'; });
		[0, 1, 2, 3, 4, 5, 6].forEach(function (a) { s += '<text x="' + (Xa(a) - 6) + '" y="' + (h - 3) + '">' + a + ' yr</text>'; });
		s += '<polyline points="' + F.join(' ') + '" fill="none" stroke="#7aa7ff" stroke-width="2"/><polyline points="' + O.join(' ') + '" fill="none" stroke="#ffb547" stroke-width="2" stroke-dasharray="4 3"/>';
		s += '<circle cx="' + Xa(f.years) + '" cy="' + Yp(Dm.launchOdds(f, r.category, M).odds) + '" r="5" fill="none" stroke="#f2618f" stroke-width="2"/></svg>';
		return s + '<span class="note">Blue F(age): share of peers like it that record a token. Dashed amber: odds of one within ' + M.horizonYears + ' years given none yet. Rose: this protocol at ' + ageText + '.</span>';
	}
	root.DawnSvg = { scatter: scatter, oddsCurve: oddsCurve };
})(window);
