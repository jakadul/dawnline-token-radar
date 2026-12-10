// Dawnline's row model: shared by main.ts (Node) and the page (browser), so every number on screen
// is recomputed from the snapshot's fields and fitted coefficients (no protocol is named in code).
// Screen-to-code map:
//   1-board: KPIs, the fitted formulas (refit.js fitValue/fitOdds), ledger (refit.js groupOf), the blind tests, the board (impliedValue, farmPlan)
//   2-detail (HertzFlow): rank, implied value, verdict, the arithmetic (launchParts, tokenShare, launchOdds, impliedValue), the whole
//     plan (farmPlan), the odds curve, where it sits, net tables (planAt), what-ifs, its nearest traded peers priced blind (render.js detail)
//   3-filtered: Early + FARM by net per hour, the top row's (Monolith Market) costed, timed steps open (farmPlan, planAt)
(function (root) {
	'use strict';
	var LN10 = Math.LN10;
	function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
	function sig(z) { return 1 / (1 + Math.exp(-z)); }

	// The features both fits read. years falls back to the fit's median age when DefiLlama gives no day.
	function features(r, M) {
		var years = r.age === null ? M.medianYears : r.age / 365;
		var c7 = r.c7 === null ? M.market7d : r.c7;
		// Carry: one more week of the row's 7-day change beyond the market's, held to +/-25%.
		var carry = clamp(1 + (c7 - M.market7d) / 100, 0.75, 1.25);
		return {
			years: years,
			ly: Math.log(years + 0.25),
			lt: Math.log10(r.tvl * carry),
			lc: Math.log10(Math.max(1, r.chains.length)),
			g7: clamp(c7, -50, 50) / 100,
			carry: carry
		};
	}

	// Launch value: what a token would be worth at launch if the record stayed as it is, from the curve
	// fitted on traded peers (log10 market cap on log10 TVL plus every term the held-out tests kept).
	function launchParts(f, cat, M) {
		var v = M.value, parts = [['Curve base at $100M TVL', v.b0 + v.size * 8]];
		parts.push(['Size, log TVL with carry', v.size * (f.lt - 8)]);
		if (v.years) parts.push(['Years listed, log', v.years * f.ly]);
		if (v.chains) parts.push(['Chain count, log', v.chains * f.lc]);
		if (v.growth) parts.push(['7-day growth premium', v.growth * f.g7]);
		if (v.cat) parts.push(['Category effect (' + (cat || 'none') + ')', v.cat[cat || '-'] || 0]);
		return parts;
	}

	// Share of peers of this profile that record a token, at an age in years.
	function tokenShare(f, years, cat, M) {
		var o = M.odds;
		var z = o.b0 + o.age * Math.log(years + 0.25) + (o.size || 0) * f.lt + (o.growth || 0) * f.g7 + (o.catShare || 0) * (M.catLogit[cat || '-'] || 0);
		return sig(z);
	}

	// Launch odds: the chance a protocol with no token after its age records one in the next horizon,
	// (F(age + h) - F(age)) / (1 - F(age)) on the peers' curve F. Longer with no token moves it.
	function launchOdds(f, cat, M) {
		var now = tokenShare(f, f.years, cat, M);
		var later = tokenShare(f, f.years + M.horizonYears, cat, M);
		var odds = (later - now) / Math.max(1e-6, 1 - now);
		return { now: now, later: later, odds: clamp(odds * (M.haircut || 1), 0.02, 0.95) };
	}

	function impliedValue(r, M) {
		var f = features(r, M);
		var parts = launchParts(f, r.category, M);
		var logV = 0;
		for (var i = 0; i < parts.length; i++) logV += parts[i][1];
		var launch = Math.pow(10, logV);
		var o = launchOdds(f, r.category, M);
		var odds = o.odds * (r.group === 'offlist' ? M.parentHaircut : 1);
		var implied = Math.max(1, Math.round(launch * odds));
		var q = M.value.miss; // held-out residual quantiles, log10
		return {
			f: f, parts: parts, launch: launch, share: o.now, shareLater: o.later, odds: odds, implied: implied,
			p10: launch * Math.pow(10, q.p10) * odds, p25: launch * Math.pow(10, q.p25) * odds,
			p75: launch * Math.pow(10, q.p75) * odds, p90: launch * Math.pow(10, q.p90) * odds
		};
	}

	// valueSplit(): where a row's implied value comes from. Against the median ranked protocol (its TVL, the
	// market's week, the median years with no token, one chain, no category effect, no parent), each of four
	// inputs takes its Shapley share: TVL, the 7-day change, years with no token, and the rest (chain count,
	// category, a recorded parent). impliedValue() runs on all 16 mixes of the row's inputs and the median's,
	// so the median protocol's value plus the four shares is the row's value to the dollar.
	var SPLIT = ['tvl', 'c7', 'age', 'rest'], SHAPLEY = [1 / 4, 1 / 12, 1 / 12, 1 / 4]; // by how many other inputs are the row's own
	function valueSplit(r, M) {
		var f = [], out = {};
		for (var m = 0; m < 16; m++) {
			var x = Object.assign({}, r), y;
			if (!(m & 1)) x.tvl = M.medianTvl;
			if (!(m & 2)) x.c7 = null; // read as the market's week
			if (!(m & 4)) x.age = null; // read as the median years with no token
			if (!(m & 8)) { x.chains = []; x.category = 'median protocol'; x.group = 'early'; } // no fitted effect
			y = impliedValue(x, M); f.push(y.launch * y.odds);
		}
		out.median = f[0]; out.value = f[15];
		SPLIT.forEach(function (k, i) {
			for (var s = 0, b = 1 << i, n = 0; n < 16; n++) if (!(n & b)) s += SHAPLEY[(n & 1) + (n >> 1 & 1) + (n >> 2 & 1) + (n >> 3 & 1)] * (f[n | b] - f[n]);
			out[k] = s;
		});
		return out;
	}

	// The plan: the smallest deposit on the ladder that clears the hourly rate; else the cap if it nets
	// anything; else the smallest, which loses least.
	var LADDER = [1000, 2500, 5000, 10000, 25000, 50000, 100000];
	function farmPlan(r, v, S) {
		if (S.deposit) return planAt(r, v, S.deposit, S);
		var plans = LADDER.map(function (d) { return planAt(r, v, d, S); });
		for (var i = 0; i < plans.length; i++) if (plans[i].verdict === 'FARM') return plans[i];
		var cap = plans[plans.length - 1];
		return cap.net > 0 ? cap : plans[0];
	}

	// One plan at one deposit: steps with their cost and time, then the expected drop against the bill.
	function planAt(r, v, deposit, S) {
		var kind = kindOf(r.category), chain = cheapestChain(r.chains), gas = gasOf(chain);
		var hold = S.holdDays, weeks = Math.max(1, Math.round(hold / 7));
		var age = r.age === null ? 365 : r.age;
		var counted = Math.min(age + hold, 365); // the drop counts dollar-days over a year at most
		// Your share of the dollar-days a drop counts, to 4 significant figures, so the budget line multiplies out to the cent.
		var share = Number(((deposit * hold) / (r.tvl * counted)).toPrecision(4));
		var drop = cents(S.dropShare * v.implied * share);
		var d = money(deposit), steps = [];
		function add(when, text, cost, min, tx) { steps.push({ when: when, text: text, cost: cents(cost), min: min, tx: tx || 0 }); }
		add('Day 0', 'Fund a fresh wallet on ' + chain + ' with ' + d + ' USDC and ' + money(gas * 6) + ' of gas, withdrawn from an exchange (' + chain + ' costs about ' + money(gas) + ' a transaction)', gas, 15, 1);
		add('Day 0', 'Open ' + r.name + ' from defillama.com/protocol/' + r.slug + ', match the contract address against its docs, read what the strategy holds, and never sign an approval from a link sent in a DM', 0, 10);
		add('Day 0', 'Read the ' + r.name + ' audits, withdrawal delay and what backs the position; stop here if there is no audit or exits can be paused', 0, 10);
		if (kind.kyc) add('Day 0', 'Pass the ' + r.name + ' identity checks (1 to 3 days) with the wallet you will hold in', 0, kind.kyc);
		add(kind.kyc ? 'Day 3' : 'Day 0', 'Test the exit: put $100 in and take it out again, which proves withdrawals work; a round trip costs about ' + money(gas * 2), gas * 2, 10, 2);
		add(kind.kyc ? 'Day 3' : 'Day 0', fill(kind.enter, r.name, chain, d) + '.', gas * kind.txIn + deposit * kind.inBps / 1e4, 10 + 5 * kind.txIn, kind.txIn);
		add('Weekly x' + weeks, 'Each week for ' + weeks + ' weeks, ' + kind.weekly + ' from the same wallet so it shows steady use, check TVL against ' + money(r.tvl) + ' today and log your balance and any points ' + r.name + ' shows (' + money(gas) + ' a week)', gas * weeks, 6 * weeks, weeks);
		add('Any day', 'Leave early if TVL drops under ' + money(r.tvl * 0.7) + ' (30% below today), a risk limit is hit, or a token is on record: claim only from a link ' + r.name + ' publishes, never pay to claim', 0, 0);
		add('Day ' + hold, kind.exit + ' and send the USDC back to the exchange. ' + hold + ' days is ' + Math.round(100 * hold / counted) + '% of the ' + counted + ' counted days', gas * kind.txOut + deposit * kind.outBps / 1e4, 10 + 5 * kind.txOut, kind.txOut);
		add('Token day', 'If a token is announced: check eligibility on the ' + r.name + ' site, claim to this wallet in one transaction, then sell or hold by your plan that day', gas, 15, 1);
		add('Each step', 'Log date, transaction hash, amount and dollar value in a sheet: a claim may ask the wallet to prove its history, and a drop is income in many places on the day it lands', 0, 10);
		var bill = 0, min = 0, tx = 0;
		for (var i = 0; i < steps.length; i++) { bill += steps[i].cost; min += steps[i].min; tx += steps[i].tx; }
		bill = cents(bill);
		// Capital charge: what the money would earn in T-bills, less what the position earns itself, plus
		// the strategy's expected loss a year (contract, peg or first-loss risk); never below zero.
		var rate = Math.max(0, S.tbill * 100 - kind.apr + kind.risk);
		var capital = cents(deposit * rate / 100 * hold / 365);
		// Work is billed in tenths of an hour, so net / hours on screen gives the hourly figure exactly.
		var net = cents(drop - bill - capital), hours = Math.max(1, Math.round(min / 6)) / 10, perHour = net / hours;
		var verdict = perHour >= S.rate ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
		add('Budget', money(bill) + ' gas and fees + ' + money(capital) + ' capital charge (T-bill ' + (S.tbill * 100).toFixed(1) + '% - earns ' + kind.apr.toFixed(1) + '% + risk ' + kind.risk.toFixed(1) + '% = ' + rate.toFixed(1) + '% a year) on ' + d + ' for ' + hold + ' days and ' + hours.toFixed(1) + ' h of work (' + min + ' min, billed in tenths), against an expected drop of ' + money(drop) + ' (' + Math.round(S.dropShare * 100) + '% x ' + usd(v.implied) + ' implied x your ' + (share * 100).toPrecision(4) + '% of counted dollar-days). Net ' + money(net) + ' / ' + hours.toFixed(1) + ' h = ' + money(perHour) + ' an hour: ' + verdict + '. Breaks even at a ' + (100 * (bill + capital) / (v.implied * share)).toPrecision(2) + '% drop share', bill + capital, 0, tx);
		return { kind: kind.label, chain: chain, deposit: deposit, hold: hold, counted: counted, share: share, drop: drop, bill: bill,
			capital: capital, rate: rate, net: net, hours: hours, perHour: perHour, verdict: verdict, tx: tx, steps: steps };
	}


	// A route across farms: FARM plans best per hour first while the cash lasts, each started in the first
	// week whose hours still fit its setup plus the weekly upkeep (6 min a farm) of those already running.
	function farmRoute(list, cash, weekHours) {
		var left = cash, load = [], picks = [], c = function (f) { return cents(picks.reduce(function (t, x) { return t + f(x.p); }, 0)); };
		list.filter(function (x) { return x.p.verdict === 'FARM'; }).sort(function (a, b) { return b.p.perHour - a.p.perHour; }).forEach(function (x) {
			if (x.p.deposit > left) return;
			var setup = x.p.steps.reduce(function (t, s) { return t + (/^Day [03]$/.test(s.when) ? s.min : 0); }, 0) / 60, weeks = Math.round(x.p.hold / 7), w = 0;
			while (w < 52 && (load[w] || 0) + setup > weekHours) w++;
			load[w] = (load[w] || 0) + setup;
			for (var k = w + 1; k <= w + weeks; k++) load[k] = (load[k] || 0) + 0.1;
			left -= x.p.deposit; picks.push({ r: x.r, p: x.p, week: w + 1, setup: setup });
		});
		var drop = c(function (p) { return p.drop; }), cost = c(function (p) { return p.bill + p.capital; }), hours = c(function (p) { return p.hours; });
		return { picks: picks, cash: cash, deployed: cash - left, drop: drop, cost: cost, net: cents(drop - cost), hours: hours, perHour: hours ? (drop - cost) / hours : 0,
			weeks: picks.reduce(function (t, x) { return Math.max(t, x.week - 1 + Math.round(x.p.hold / 7)); }, 0), peak: Math.max.apply(null, load.concat(0)) };
	}

	function stepLine(s) {
		return s.when + ': ' + s.text + (s.when === 'Budget' ? '' : ' (cost ' + money(s.cost) + ', ' + s.min + ' min)');
	}

	function cents(x) { return Math.round(x * 100) / 100; }
	function usd(x) { return '$' + Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

	function money(x) {
		var a = Math.abs(x), s = x < 0 ? '-$' : '$';
		if (a >= 1e9) return s + (a / 1e9).toFixed(2) + 'B';
		if (a >= 1e6) return s + (a / 1e6).toFixed(1) + 'M';
		if (a >= 1e5) return s + Math.round(a / 1e3) + 'K';
		if (a >= 1e3) return s + Math.round(a).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
		return s + a.toFixed(2);
	}

	// The cheapest chain the protocol counts TVL on: a plan runs where its transactions cost least.
	function cheapestChain(chains) {
		var best = chains[0] || 'Ethereum';
		for (var i = 1; i < chains.length; i++) if (gasOf(chains[i]) < gasOf(best)) best = chains[i];
		return best;
	}

	// ---- The tables plans read: gas by chain and one archetype per category.
	// Dollars per transaction by chain (Nov 2026 typical, stated assumptions); a chain not named costs 0.15.
	var GAS = { Ethereum: 3.2, Bitcoin: 2.5, Tron: 1.1, BSC: 0.08, Solana: 0.01, Avalanche: 0.05, Polygon: 0.02,
		Base: 0.03, Arbitrum: 0.05, 'OP Mainnet': 0.04, Optimism: 0.04, Linea: 0.05, Ink: 0.03, Unichain: 0.03, Scroll: 0.05,
		Mantle: 0.03, Sonic: 0.02, Hyperliquid: 0.01, 'Hyperliquid L1': 0.01, Sui: 0.01, Aptos: 0.01, TON: 0.03, Bittensor: 0.02,
		Plasma: 0.01, Katana: 0.03, Monad: 0.02, Berachain: 0.03, Stellar: 0.01, Algorand: 0.01, Near: 0.01, Starknet: 0.05 };
	function gasOf(chain) { return GAS[chain] === undefined ? 0.15 : GAS[chain]; }

	// Archetypes: label, earns % a year, risk % a year, KYC minutes, fee bps in, out, transactions in, out, entry, exit, the weekly transaction.
	var KIND = {
		vault: ['Curated vault', 4, 1, 0, 0, 0, 2, 1, 'Approve and deposit {d} USDC into a vault {n} curates on {c}; its share token is your receipt', 'Redeem the vault shares (settles in minutes to a day)', 'make one $10 top-up of the vault'],
		synth: ['Synthetic dollar', 5, 2, 0, 10, 10, 3, 2, 'Mint {d} of the {n} dollar on {c} with USDC at par, then stake it in the {n} staking contract', 'Unstake (mind the cooldown), redeem to USDC', 'make one $10 top-up of the stake'],
		rwa: ['Tokenised asset', 4.5, 1, 45, 0, 30, 2, 1, 'Mint or buy {d} of the {n} yield token on {c} with USDC and hold it, not lent out', 'Redeem at net asset value (queues take days) or sell under a 0.3% discount', 'make one $10 top-up of the holding'],
		lend: ['Supply and borrow', 3.5, 1, 0, 0, 0, 3, 3, 'Supply {d} USDC to {n} on {c}, borrow 30% of it in ETH and keep it in the wallet (health factor near 3)', 'Repay the borrow, withdraw the supply', 'make one $10 repay or top-up to hold the health factor'],
		cdp: ['Mint against collateral', 0, 1.5, 0, 0, 5, 3, 3, 'Lock {d} of ETH or a stable in {n} on {c}, mint its stable at a 250% ratio and hold it', 'Repay the minted stable, unlock the collateral', 'make one $10 collateral top-up'],
		dex: ['Liquidity and swaps', 3, 2.5, 0, 5, 5, 3, 2, 'Add {d} to the deepest {n} stable pool on {c} (swap half at 0.05%) and make one swap a week', 'Remove the liquidity, swap back to USDC', 'make the one swap'],
		perp: ['Trade volume', 0, 3, 0, 25, 5, 2, 1, 'Deposit {d} USDC margin on {n} on {c}, run a hedged 1x position rolled weekly (about 0.25% in fees over the hold)', 'Close positions, withdraw the margin', 'roll the hedge once'],
		restake: ['Restake', 2.5, 1.5, 0, 0, 0, 2, 2, 'Deposit {d} of the asset {n} accepts (ETH, BTC or its native coin) in its restaking vault on {c}', 'Queue the withdrawal (unbonding takes days), then claim it', 'make one $10 top-up of the vault'],
		chain: ['Use the network', 0, 2, 0, 10, 10, 4, 2, 'Bridge {d} to {n} through its canonical route and keep it working in its largest native app', 'Bridge back through the same route', 'make one swap in its largest app'],
		cover: ['Underwrite cover', 6, 5, 0, 0, 0, 2, 2, 'Deposit {d} as cover capital in the {n} pool on {c} (you take first loss on the cover it sells)', 'Request withdrawal (cover pools lock for days), then claim', 'make one $10 top-up of the cover capital'],
		gov: ['Lock and vote', 0, 1, 0, 0, 0, 3, 2, 'Lock {d} of the asset {n} accepts on {c} and cast every weekly vote it offers', 'Unlock at the end of the lock', 'cast the weekly vote']
	};
	var KIND_OF = {};
	[['vault', 'Risk Curators|Onchain Capital Allocator|Yield Aggregator|Liquidity Manager|Options Vault|Leveraged Farming|Farm|Indexes'],
		['synth', 'Yield|Basis Trading|Stablecoin Wrapper|Dual-Token Stablecoin|CeDeFi'], ['rwa', 'RWA'], ['lend', 'Lending|Uncollateralized Lending|Interest Rate Derivatives'],
		['cdp', 'CDP|CDP Manager'], ['dex', 'Dexs'], ['perp', 'Derivatives|Prediction Market|OTC Marketplace'], ['cover', 'Insurance'], ['gov', 'Governance Incentives'],
		['restake', 'Restaking|Collateral Markets|Staking Pool|Anchor BTC|Decentralized BTC'], ['chain', 'Chain|Payments|Privacy|Crypto Card Issuer']
	].forEach(function (k) { k[1].split('|').forEach(function (c) { KIND_OF[c] = k[0]; }); });
	function kindOf(cat) {
		var k = KIND[KIND_OF[cat] || 'vault'];
		return { label: k[0], apr: k[1], risk: k[2], kyc: k[3], inBps: k[4], outBps: k[5], txIn: k[6], txOut: k[7], enter: k[8], exit: k[9], weekly: k[10] };
	}
	function fill(t, n, c, d) { return t.replace(/\{n\}/g, n).replace('{c}', c).replace('{d}', d); }

	var api = { features: features, impliedValue: impliedValue, launchOdds: launchOdds, valueSplit: valueSplit, farmPlan: farmPlan, planAt: planAt, farmRoute: farmRoute,
		stepLine: stepLine, money: money, cheapestChain: cheapestChain, gasOf: gasOf, KIND_OF: KIND_OF, LADDER: LADDER };
	if (typeof module === 'object' && module.exports) module.exports = api; else root.Dawn = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
