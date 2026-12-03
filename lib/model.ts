// The Token Launch Radar model: one sealed DefiLlama snapshot in, one ranked board out.
//
// This is the entry's own model, carried over from its first build and adapted to the kit's
// snapshot schema (the ten snake_case fields of input/README.md) and to the gate's board.json
// row shape (rules: slug, name, rank, implied_value_usd, farm_steps, extra keys allowed).
//
//   1. Classify every protocol: has-token (a pricing comparable), pre-token candidate, or
//      derivative (a wrapped / staked / bridged product of a protocol that already trades,
//      judged by the house's own watchlist rule: category, name words, exchange prefixes,
//      version markers; the snapshot carries no parentProtocol field, so that test is the
//      list's, not ours).
//   2. Price a launch by a log-log fit on the comparables: log10(mcap) = a + b * log10(tvl),
//      per category when the category has >= 8 comparables, otherwise the global fit. The
//      residual spread gives an 80% implied-value interval.
//   3. Launch odds (a token launch within ~18 months) from a transparent logistic heuristic
//      whose every factor is printed on the row, so a reader can audit each number.
//   4. expected_value = implied_value x launch_odds. The board ranks by implied value (the
//      gate's order); expected value rides on the row and drives the farm / watch / skip
//      verdict and the dashboard's own sorting.
//   5. A costed farm plan per protocol (steps with USD costs and time), from its category.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

// ---------------------------------------------------------------- classification

/** A protocol records no token when all three token fields are null: the snapshot's own test. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** A protocol the fit can price against: it records a token with a market cap and a TVL. */
export function isComparable(p: SnapshotProtocol): boolean {
  return !isPreToken(p) && (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0;
}

const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/**
 * Why a pre-token protocol is a wrapped, staked or bridged product of one that already trades,
 * or null. Mirrors the house's watchlist rule, which is the only derivative test the snapshot's
 * ten fields support (parentProtocol is not among them).
 */
export function derivativeReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return `${p.category} product: a wrapped, staked or bridged claim on an underlying that already trades`;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'its name carries wrapped / staked / staking: a product of an underlying that already trades';
  for (const ex of EXCHANGE_PREFIXES) if (p.name.startsWith(ex)) return `its name begins with the exchange ${ex}: an exchange's own product, not a launch candidate`;
  if (VERSIONED.test(p.name)) return 'its name ends in a version marker: a later pool of a protocol, not a launch of its own';
  return null;
}

// ---------------------------------------------------------------- the pricing fit

export interface FitStats {
  n: number;
  intercept: number;
  slope: number;
  r2: number;
  residualStd: number;
}

function round(x: number, dp: number): number {
  const f = Math.pow(10, dp);
  return Math.round(x * f) / f;
}

function ols(xs: number[], ys: number[]): FitStats {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = my - slope * mx;
  let ssRes = 0;
  for (let i = 0; i < n; i++) ssRes += (ys[i]! - (intercept + slope * xs[i]!)) ** 2;
  const r2 = syy === 0 ? 0 : 1 - ssRes / syy;
  const residualStd = n > 2 ? Math.sqrt(ssRes / (n - 2)) : 0.5;
  return { n, intercept: round(intercept, 4), slope: round(slope, 4), r2: round(r2, 4), residualStd: round(residualStd, 4) };
}

function fitFor(comps: SnapshotProtocol[]): { global: FitStats; perCategory: Map<string, FitStats> } {
  const global = ols(comps.map((p) => Math.log10(p.tvl_usd)), comps.map((p) => Math.log10(p.mcap_usd!)));
  const perCategory = new Map<string, FitStats>();
  const byCat = new Map<string, SnapshotProtocol[]>();
  for (const p of comps) {
    const key = p.category ?? '(none)';
    const arr = byCat.get(key) ?? [];
    arr.push(p);
    byCat.set(key, arr);
  }
  for (const [cat, arr] of byCat) {
    if (arr.length >= 8) perCategory.set(cat, ols(arr.map((p) => Math.log10(p.tvl_usd)), arr.map((p) => Math.log10(p.mcap_usd!))));
  }
  return { global, perCategory };
}

// ---------------------------------------------------------------- launch odds

const CATEGORY_LAUNCH_PRIOR: Record<string, number> = {
  Dexs: 0.5,
  Lending: 0.45,
  Derivatives: 0.45,
  Bridge: 0.4,
  CDP: 0.4,
  Yield: 0.3,
  Options: 0.3,
  Payments: 0.25,
  Insurance: 0.1,
  Services: 0.1,
};

const DAY_MS = 86_400_000;

/** Whole days from listed_at to as_of, or null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The logistic launch-odds heuristic, every factor printed for the row. */
export function launchOdds(p: SnapshotProtocol, age: number | null): { odds: number; factors: Record<string, number> } {
  const factors: Record<string, number> = {};
  let z = -1.7;
  factors.base = -1.7;
  const tvlTerm = 0.55 * Math.log10(Math.max(p.tvl_usd, 1) / 1e7);
  factors.tvlScale = round(tvlTerm, 3);
  z += tvlTerm;
  if (p.chains.length >= 3) {
    factors.multiChain = 0.35;
    z += 0.35;
  }
  const prior = CATEGORY_LAUNCH_PRIOR[p.category ?? ''] ?? 0.2;
  factors.categoryPrior = prior;
  z += prior;
  if (age !== null) {
    const ageYears = age / 365.25;
    if (ageYears >= 2) {
      factors.seasoned = 0.25;
      z += 0.25;
    } else if (ageYears < 0.25) {
      factors.brandNew = -0.35;
      z += -0.35;
    }
  }
  if (p.tvl_usd < 1e6) {
    factors.subScale = -0.4;
    z += -0.4;
  }
  const odds = 1 / (1 + Math.exp(-z));
  return { odds: round(Math.min(0.9, Math.max(0.02, odds)), 4), factors };
}

// ---------------------------------------------------------------- farm plans

type FarmTemplate = Array<[string, string, number, string]>;

const FARM_TEMPLATES: Record<string, FarmTemplate> = {
  Dexs: [
    ['Create a wallet & fund gas', 'One wallet per chain the protocol runs on; keep a small gas float.', 15, 'once'],
    ['Provide liquidity to a core pair', 'Deposit into the highest-volume stable or blue-chip pair; avoid exotic pairs.', 40, 'once'],
    ['Trade modest, real volume', 'A few genuine swaps a week so activity looks like a user, not a bot.', 25, 'weekly'],
    ['Vote / lock if governance opens', 'If a points or governance program appears, participate early.', 5, 'monthly'],
  ],
  Lending: [
    ['Create a wallet & fund gas', 'One wallet per chain; keep a gas float separate from supplied funds.', 15, 'once'],
    ['Supply a blue-chip asset', 'Supply ETH or a major stablecoin to the main market.', 30, 'once'],
    ['Borrow conservatively', 'Borrow at under 40% LTV only if points reward it; watch the health factor.', 10, 'weekly check'],
    ['Repay & rotate monthly', 'Cycle positions monthly so activity spans time, not one day.', 10, 'monthly'],
  ],
  Bridge: [
    ['Create wallets on both sides', 'Fund gas on origin and destination chains.', 20, 'once'],
    ['Bridge real transfers', 'Move funds you actually need across, both directions, over several weeks.', 30, 'weekly'],
    ['Use routed / intent routes', "Prefer the protocol's flagship route when bridging.", 10, 'weekly'],
  ],
};
const DEFAULT_TEMPLATE: FarmTemplate = [
  ['Create a wallet & fund gas', 'One wallet per chain the protocol runs on; keep a small gas float.', 15, 'once'],
  ['Use the core product genuinely', "Make the protocol's main action (deposit, trade, insure, pay) with modest size.", 35, 'weekly'],
  ['Repeat across several weeks', 'Spread activity over time; one-day bursts are usually filtered out.', 10, 'weekly'],
  ['Join the points / quests program if one opens', 'Register early; early cohorts are usually weighted most.', 5, 'once'],
];

export interface FarmPlan {
  steps: string[];
  estCostUsd: number;
  expectedRewardUsd: number;
  verdict: 'farm' | 'watch' | 'skip';
  rationale: string;
}

/** A protocol's farm plan: the template's steps as gate strings (action, detail, cost, time). */
export function farmPlan(p: SnapshotProtocol, expectedValue: number, odds: number): FarmPlan {
  // 'Bridge' itself is a derivative category and never reaches the board; a cross-chain
  // bridge that is a launch candidate of its own gets the bridge plan, not the default.
  const templateKey = p.category === 'Cross Chain Bridge' ? 'Bridge' : (p.category ?? '');
  const tpl = FARM_TEMPLATES[templateKey] ?? DEFAULT_TEMPLATE;
  const steps = tpl.map(([action, detail, cost, frequency]) => `${action}: ${detail} Cost: about $${cost}. Time: ${frequency}.`);
  const estCostUsd = tpl.reduce((a, s) => a + s[2], 0);
  // Assumption, printed on the row: an active, genuine early user captures roughly 0.1% of a
  // launch's expected value in an airdrop / points conversion. Deliberately conservative.
  const expectedRewardUsd = Math.round(expectedValue * 0.001);
  let verdict: FarmPlan['verdict'];
  if (odds >= 0.35 && p.tvl_usd >= 5e6 && expectedRewardUsd > 3 * estCostUsd) verdict = 'farm';
  else if (odds >= 0.18 || p.tvl_usd >= 1e6) verdict = 'watch';
  else verdict = 'skip';
  const rationale =
    verdict === 'farm'
      ? `Odds ${(odds * 100).toFixed(0)}% and $${fmt(expectedRewardUsd)} expected user reward vs $${estCostUsd} cost: worth active farming.`
      : verdict === 'watch'
        ? 'Real candidate, but reward/cost is not yet decisive: use it lightly and re-check when a points program appears.'
        : 'Low odds or sub-scale TVL: expected reward does not cover even cheap activity. Skip unless something changes.';
  return { steps, estCostUsd, expectedRewardUsd, verdict, rationale };
}

export function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

// ---------------------------------------------------------------- the board

/** One row of board.json: the gate's fields, then the model's own, as extra keys. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  model_used: string;
  launch_odds: number;
  odds_factors: Record<string, number>;
  expected_value_usd: number;
  verdict: 'farm' | 'watch' | 'skip';
  farm_steps: string[];
  why: string;
}

export interface LaneEntry {
  slug: string;
  name: string;
  reason: string;
}

/** A live-token protocol for the dashboard's already-trading view. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  totals: {
    snapshot_protocols: number;
    with_token: number;
    comparables: number;
    pre_token_candidates: number;
    derivatives_excluded: number;
    board_rows: number;
    watchlist_size: number;
  };
  model: {
    global_fit: FitStats;
    category_fits: Record<string, FitStats>;
    odds_model: string;
    assumptions: string[];
  };
  verdict_counts: Record<string, number>;
  rows: BoardRow[];
  live: LiveRow[];
  derivatives: LaneEntry[];
}

export const MODEL_VERSION = 'radar-ev-2';
export const LIVE_ROWS = 24;

/** The board and the dashboard's data, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const comparables: SnapshotProtocol[] = [];
  const candidates: SnapshotProtocol[] = [];
  const derivatives: LaneEntry[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) {
      if (isComparable(p)) comparables.push(p);
      continue;
    }
    const reason = derivativeReason(p);
    if (reason !== null) {
      derivatives.push({ slug: p.slug, name: p.name, reason });
      continue;
    }
    candidates.push(p);
  }

  const { global, perCategory } = fitFor(comparables);

  const scored = candidates.map((p) => {
    const fit = perCategory.get(p.category ?? '(none)');
    const used = fit ?? global;
    const implied = Math.pow(10, used.intercept + used.slope * Math.log10(Math.max(p.tvl_usd, 1)));
    const spread = Math.pow(10, 1.28 * used.residualStd);
    const age = ageDays(snapshot.as_of, p.listed_at);
    const { odds, factors } = launchOdds(p, age);
    const expected = implied * odds;
    const plan = farmPlan(p, expected, odds);
    const impliedInt = Math.max(1, Math.round(implied));
    const row: Omit<BoardRow, 'rank'> = {
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: [...p.chains].sort(),
      tvl_usd: Math.round(p.tvl_usd),
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token',
      age_days: age,
      implied_value_usd: impliedInt,
      implied_low_usd: Math.max(1, Math.round(implied / spread)),
      implied_high_usd: Math.round(implied * spread),
      model_used: fit ? `category fit (${p.category}, n=${fit.n})` : 'global fit',
      launch_odds: odds,
      odds_factors: factors,
      expected_value_usd: Math.round(expected),
      verdict: plan.verdict,
      farm_steps: plan.steps,
      why: `${p.name} holds $${fmt(Math.round(p.tvl_usd))} TVL and records no token. The ${fit ? p.category : 'global'} log-log fit on ${used.n} token comparables implies a $${fmt(impliedInt)} launch value; at ${(odds * 100).toFixed(0)}% launch odds that is $${fmt(Math.round(expected))} expected. ${plan.rationale}`,
    };
    return { row, impliedInt, expected };
  });
  // The gate's order: rank is implied value, strongest first; expected value, then slug, break ties.
  scored.sort((a, b) => b.impliedInt - a.impliedInt || b.expected - a.expected || (a.row.slug < b.row.slug ? -1 : a.row.slug > b.row.slug ? 1 : 0));
  const board: BoardRow[] = scored.map((s, i) => ({ rank: i + 1, ...s.row }));

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: Math.round(p.tvl_usd), mcap_usd: p.mcap_usd, change_7d: p.change_7d }));

  const verdictCounts: Record<string, number> = {};
  for (const r of board) verdictCounts[r.verdict] = (verdictCounts[r.verdict] ?? 0) + 1;

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    totals: {
      snapshot_protocols: snapshot.protocols.length,
      with_token: snapshot.protocols.filter((p) => !isPreToken(p)).length,
      comparables: comparables.length,
      pre_token_candidates: candidates.length,
      derivatives_excluded: derivatives.length,
      board_rows: board.length,
      watchlist_size: snapshot.watchlist.length,
    },
    model: {
      global_fit: global,
      category_fits: Object.fromEntries(perCategory),
      odds_model: 'logistic heuristic over TVL scale, multi-chain presence, category launch prior and protocol age; every factor is printed per row in odds_factors',
      assumptions: [
        "A protocol records no token when the snapshot's gecko_id, symbol and mcap_usd are all null.",
        'Wrapped / staked / bridged products of a traded underlying are excluded by the house watchlist rule (category, name words, exchange prefixes, version markers); the snapshot carries no parentProtocol field.',
        'Implied value = the log-log TVL->mcap fit of token comparables (category fit when n>=8, else global); the interval is +/-1.28 residual std (~80%).',
        'Launch odds are a heuristic for a launch within ~18 months, not a measured probability.',
        'Farm reward assumption: an active genuine early user captures ~0.1% of expected launch value; costs are gas + fees estimates in USD.',
        'The board ranks by implied value; expected value (implied x odds) drives the verdict and is the dashboard default sort within a reader\u2019s own view.',
      ],
    },
    verdict_counts: verdictCounts,
    rows: board,
    live,
    derivatives: derivatives.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)),
  };
  return { board, radar };
}

// ---------------------------------------------------------------- the gate, mirrored

/** Why a board is not one the gate will take, or null: the seven checks' board-side rows, mirrored. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!known.has(r.slug)) return `row ${r.rank} names ${r.slug}, which the snapshot does not list`;
    if (seen.has(r.slug)) return `slug ${r.slug} appears twice`;
    seen.add(r.slug);
    if (typeof r.name !== 'string' || r.name.length === 0) return `row ${r.rank} has an empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `row ${r.rank} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters once trimmed`;
    }
  }
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `row ${byRank[i]!.rank} outranks row ${byRank[i - 1]!.rank} on implied value`;
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) return 'all rows share the same implied value: a board that ranks nothing by value is not a ranking';
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
