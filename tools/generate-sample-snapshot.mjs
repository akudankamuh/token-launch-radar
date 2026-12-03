// Generates data/sample-snapshot.json — a SYNTHETIC snapshot in the kit's official
// schema (the ten snake_case fields, as_of / source / floor_usd / protocols / watchlist),
// used to develop and test the radar offline. It is not real DefiLlama data.
// Deterministic (seeded PRNG) so every run produces the same file.
// The file is written compact, on a single line: it is a data fixture the
// tests and the program only ever read through JSON.parse, never by eye,
// and a one-line file keeps the shipped repository lean. The parsed data
// is exactly what the pretty-printed form carried.
// Usage: node tools/generate-sample-snapshot.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261214);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

const CATEGORIES = ["Dexs", "Lending", "Yield", "Bridge", "Liquid Staking", "Derivatives", "CDP", "RWA", "Options", "Payments"];
const CHAINS = ["Ethereum", "Solana", "Base", "Arbitrum", "BSC", "Polygon", "Avalanche", "Sui"];
const WORDS = ["Aero", "Blue", "Core", "Delta", "Echo", "Flux", "Granite", "Harbor", "Ion", "Jade", "Kite", "Lumen", "Mint", "North", "Onyx", "Prime", "Quartz", "Ridge", "Solar", "Tide", "Umbra", "Vault", "Wave", "Yield", "Zen"];
const FLOOR = 50_000_000;

const protocols = [];
for (let i = 0; i < 320; i++) {
  const name = `${pick(WORDS)}${pick(WORDS)} ${i}`;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const tvl_usd = Math.floor(5_000_000 * Math.pow(1.045, i) * (0.7 + rnd() * 0.6));
  const hasToken = rnd() < 0.55;
  const chains = [...new Set([pick(CHAINS), pick(CHAINS), pick(CHAINS)])].slice(0, 1 + Math.floor(rnd() * 3));
  protocols.push({
    slug,
    name,
    category: pick(CATEGORIES),
    chains,
    tvl_usd,
    change_7d: Math.round((rnd() * 40 - 15) * 10000) / 10000,
    mcap_usd: hasToken ? Math.floor(tvl_usd * (0.2 + rnd() * 1.4)) : null,
    listed_at: `202${Math.floor(rnd() * 6)}-0${1 + Math.floor(rnd() * 9)}-1${Math.floor(rnd() * 9)}`,
    gecko_id: hasToken ? slug : null,
    symbol: hasToken ? name.replace(/[^A-Z]/gi, "").slice(0, 4).toUpperCase() || "TOK" : null,
  });
}
protocols.sort((a, b) => (a.slug < b.slug ? -1 : 1));

// The watchlist, by the house rule as input/README.md states it.
const EXCLUDED = new Set(["Bridge", "Canonical Bridge", "Liquid Staking", "Liquid Restaking", "Restaked BTC", "CEX"]);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const watchlist = protocols
  .filter((p) => p.tvl_usd >= FLOOR && p.gecko_id === null && p.symbol === null && !EXCLUDED.has(p.category) && !VERSIONED.test(p.name) && !/\b(wrapped|staked|staking)\b/i.test(p.name))
  .map((p) => p.slug)
  .sort();

const snapshot = {
  as_of: "2026-12-14",
  source: "DefiLlama https://api.llama.fi/protocols, fetched 2026-12-14T00:00:00.000Z (SYNTHETIC FIXTURE - not real data)",
  floor_usd: FLOOR,
  protocols,
  watchlist,
};

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "sample-snapshot.json");
fs.writeFileSync(out, JSON.stringify(snapshot) + "\n");
console.log(`wrote ${out}: ${protocols.length} protocols, watchlist ${watchlist.length}`);
