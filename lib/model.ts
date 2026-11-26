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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

interface Comparable {
  ratio: number;
  category: string;
}

interface Valuation {
  implied: number;
  ageDays: number | null;
  ageFactor: number;
  growthFactor: number;
  categoryRatio: number;
  comparableCount: number;
}

export interface BoardRow extends SnapshotProtocol {
  rank: number;
  token_status: 'records no token';
  age_days: number | null;
  implied_value_usd: number;
  valuation: {
    comparable_market_cap_to_tvl: number;
    comparable_count: number;
    growth_factor: number;
    age_factor: number;
    farm_steps: string[];
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  age_days: number | null;
  implied_value_usd: number;
  comparable_market_cap_to_tvl: number;
  comparable_count: number;
  growth_factor: number;
  age_factor: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_comparable_ratio: number;
  rows: RadarRow[];
  live: Array<{
    slug: string;
    name: string;
    category: string | null;
    chains: string[];
    tvl_usd: number;
    mcap_usd: number | null;
    change_7d: number | null;
  }>;
}

const DAY_MS = 86_400_000;
const MAX_ROWS = 160;
const DEFAULT_RATIO = 0.35;
const PRIOR_WEIGHT = 6;
const EXCHANGE_PREFIXES = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];
const EXCLUDED_CATEGORIES = new Set([
  'bridge', 'canonical bridge', 'liquid staking', 'liquid restaking', 'restaked btc', 'cex',
]);
const VERSIONED = /\s(?:v\d+(?:\.\d+)?|\d+\.\d+)$/i;
const PRODUCT_WORD = /\b(?:wrapped|staked|staking)\b/i;

function median(values: number[]): number {
  if (values.length === 0) return DEFAULT_RATIO;
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle]! : (ordered[middle - 1]! + ordered[middle]!) / 2;
}

function ageAt(asOf: string, listedAt: string | null): number | null {
  if (!listedAt || !/^\d{4}-\d{2}-\d{2}$/.test(listedAt)) return null;
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  const listedMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(asOfMs) || !Number.isFinite(listedMs)) return null;
  return Math.max(0, Math.floor((asOfMs - listedMs) / DAY_MS));
}

function isPreToken(protocol: SnapshotProtocol): boolean {
  return protocol.mcap_usd === null && protocol.gecko_id === null && protocol.symbol === null;
}

function isExcluded(protocol: SnapshotProtocol): boolean {
  const name = protocol.name.trim();
  return EXCLUDED_CATEGORIES.has((protocol.category ?? '').toLowerCase())
    || VERSIONED.test(name)
    || PRODUCT_WORD.test(name)
    || EXCHANGE_PREFIXES.some((prefix) => name.toLowerCase().startsWith(prefix));
}

function comparableSet(protocols: SnapshotProtocol[]): { global: number; byCategory: Map<string, number[]> } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const protocol of protocols) {
    if (protocol.tvl_usd <= 0 || protocol.mcap_usd === null || protocol.mcap_usd <= 0) continue;
    const ratio = Math.min(20, Math.max(0.005, protocol.mcap_usd / protocol.tvl_usd));
    const logRatio = Math.log(ratio);
    all.push(logRatio);
    const category = protocol.category ?? 'Uncategorized';
    const group = byCategory.get(category) ?? [];
    group.push(logRatio);
    byCategory.set(category, group);
  }
  const global = all.length > 0 ? Math.exp(median(all)) : DEFAULT_RATIO;
  return { global, byCategory };
}

function ratioFor(category: string | null, global: number, groups: Map<string, number[]>): { ratio: number; count: number } {
  const peers = groups.get(category ?? 'Uncategorized') ?? [];
  if (peers.length === 0) return { ratio: global, count: 0 };
  const weight = peers.length / (peers.length + PRIOR_WEIGHT);
  const categoryLog = median(peers);
  const shrunkLog = weight * categoryLog + (1 - weight) * Math.log(global);
  return { ratio: Math.exp(shrunkLog), count: peers.length };
}

function valuation(protocol: SnapshotProtocol, snapshot: Snapshot, global: number, groups: Map<string, number[]>): Valuation {
  const ageDays = ageAt(snapshot.as_of, protocol.listed_at);
  const age = ageDays ?? 365;
  const { ratio: categoryRatio, count: comparableCount } = ratioFor(protocol.category, global, groups);
  const weeklyChange = protocol.change_7d ?? 0;
  const growthFactor = Math.exp(Math.max(-30, Math.min(45, weeklyChange)) / 100 * 0.25);
  const ageFactor = 0.72 + 0.28 * Math.exp(-age / 1460);
  const implied = Math.max(1, Math.min(100_000_000_000_000, Math.round(protocol.tvl_usd * categoryRatio * growthFactor * ageFactor)));
  return { implied, ageDays, ageFactor, growthFactor, categoryRatio, comparableCount };
}

function chainName(protocol: SnapshotProtocol): string {
  return protocol.chains[0] ?? 'the protocol’s supported network';
}

function farmPlan(protocol: SnapshotProtocol, ageDays: number | null): string[] {
  const category = (protocol.category ?? '').toLowerCase();
  const name = protocol.name.slice(0, 90);
  const chain = chainName(protocol);
  const capital = protocol.tvl_usd >= 1_000_000_000 ? 100 : protocol.tvl_usd >= 100_000_000 ? 50 : 25;
  const holdDays = ageDays === null ? 30 : ageDays < 180 ? 45 : 30;
  let action = `Make one small, reversible ${name} app interaction on ${chain}`;
  if (category.includes('lend') || category.includes('cdp')) action = `Supply up to $${capital} of an asset you understand to ${name} on ${chain}`;
  else if (category.includes('dex') || category.includes('yield')) action = `Add up to $${capital} of balanced liquidity to ${name} on ${chain}`;
  else if (category.includes('perpetual') || category.includes('derivative')) action = `Use up to $${capital} of collateral for one unleveraged-sized test position in ${name}`;
  else if (category.includes('bridge')) action = `Bridge a test amount first, then at most $${capital} through ${name} to ${chain}`;
  else if (category.includes('staking') || category.includes('restak')) action = `Stake only an amount up to $${capital} that you can leave unavailable in ${name}`;
  else if (category.includes('vault') || category.includes('curator')) action = `Deposit up to $${capital} into a strategy you have read in ${name} on ${chain}`;
  else if (category.includes('stable')) action = `Test a small mint or redemption in ${name} on ${chain} before adding funds`;
  return [
    `Check ${name}'s official documentation and verify the app and contract addresses before connecting a wallet. Cost: $0. Time: 10 minutes.`,
    `Create a separate farming wallet, enable a hardware-backed or offline recovery method, and transfer only the amount you can afford to risk. Cost: wallet/network fees. Time: 10 minutes.`,
    `${action}. Cost: up to $${capital} plus an estimated $2–$10 in network fees. Time: 15–30 minutes.`,
    `If the first interaction settles correctly, repeat one useful action after seven days; avoid wash volume, leverage and transactions made only to inflate activity. Cost: up to $${capital} remains at risk. Time: 10 minutes weekly.`,
    `Review the position and protocol status weekly; unwind promptly if contract, bridge or oracle risks change, otherwise keep only a position you independently want. Cost: exit fees may apply. Time: 5 minutes weekly.`,
    `After ${holdDays} days, check the project's official announcements and rewards page, then claim only through a verified official route; never pay an upfront claim fee. Cost: $0 to check, network fees to transact. Time: 10 minutes.`,
  ];
}

export function parseSnapshot(text: string): Snapshot {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Snapshot must be a JSON object.');
  const value = raw as Record<string, unknown>;
  if (typeof value.as_of !== 'string' || typeof value.source !== 'string' || !Array.isArray(value.protocols) || !Array.isArray(value.watchlist)) {
    throw new Error('Snapshot is missing its date, source, protocols or watchlist.');
  }
  const protocols = value.protocols.map((item, index): SnapshotProtocol => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new Error(`Protocol ${index} is not an object.`);
    const p = item as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new Error(`Protocol ${index} lacks a valid slug, name or TVL.`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((chain): chain is string => typeof chain === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: value.as_of,
    source: value.source,
    floor_usd: typeof value.floor_usd === 'number' && Number.isFinite(value.floor_usd) ? value.floor_usd : 50_000_000,
    protocols,
    watchlist: value.watchlist.filter((slug): slug is string => typeof slug === 'string'),
  };
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { global, byCategory } = comparableSet(snapshot.protocols);
  const index = new Map(snapshot.protocols.map((protocol) => [protocol.slug, protocol]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const protocol = index.get(slug);
    if (protocol) chosen.set(slug, protocol);
  }
  const early = snapshot.protocols
    .filter((protocol) => !chosen.has(protocol.slug) && isPreToken(protocol) && !isExcluded(protocol) && protocol.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug))
    .slice(0, MAX_ROWS);
  for (const protocol of early) chosen.set(protocol.slug, protocol);

  const board = [...chosen.values()]
    .map((protocol) => ({ protocol, estimate: valuation(protocol, snapshot, global, byCategory) }))
    .sort((a, b) => b.estimate.implied - a.estimate.implied || a.protocol.slug.localeCompare(b.protocol.slug))
    .map(({ protocol, estimate }, index): BoardRow => ({
      ...protocol,
      rank: index + 1,
      token_status: 'records no token',
      age_days: estimate.ageDays,
      implied_value_usd: estimate.implied,
      valuation: {
        comparable_market_cap_to_tvl: Number(estimate.categoryRatio.toFixed(4)),
        comparable_count: estimate.comparableCount,
        growth_factor: Number(estimate.growthFactor.toFixed(4)),
        age_factor: Number(estimate.ageFactor.toFixed(4)),
      },
      farm_steps: farmPlan(protocol, estimate.ageDays),
    }));

  const live = snapshot.protocols
    .filter((protocol) => !isPreToken(protocol) && protocol.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      mcap_usd: protocol.mcap_usd,
      change_7d: protocol.change_7d,
    }));

  const rows = board.map((row): RadarRow => ({
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    comparable_market_cap_to_tvl: row.valuation.comparable_market_cap_to_tvl,
    comparable_count: row.valuation.comparable_count,
    growth_factor: row.valuation.growth_factor,
    age_factor: row.valuation.age_factor,
    farm_steps: row.farm_steps,
  }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early.length,
    live_size: live.length,
    global_comparable_ratio: Number(global.toFixed(4)),
    rows,
    live,
  };
  return { board, radar };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4_000) return `board has ${board.length} rows; expected 100–4,000`;
  const slugs = new Set(board.map((row) => row.slug));
  const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
  if (missing.length) return `board misses ${missing.length} watchlist protocols: ${missing.slice(0, 5).join(', ')}`;
  const known = new Set(snapshot.protocols.map((protocol) => protocol.slug));
  const ranks = new Set<number>();
  let previous = Infinity;
  for (const row of board) {
    if (!known.has(row.slug)) return `${row.slug} is not in the snapshot`;
    if (ranks.has(row.rank) || row.rank < 1 || row.rank > board.length) return `rank ${row.rank} is duplicated or out of range`;
    if (row.implied_value_usd > previous) return `${row.slug} rises above a higher-ranked value`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12 || row.farm_steps.some((step) => step.trim().length < 20 || step.trim().length > 600)) {
      return `${row.slug} has invalid farm steps`;
    }
    ranks.add(row.rank);
    previous = row.implied_value_usd;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
