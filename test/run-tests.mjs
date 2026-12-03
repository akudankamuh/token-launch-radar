// Local tests for the Token Launch Radar. Run: node test/run-tests.mjs
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRadar, boardIssue, derivativeReason, isPreToken, parseSnapshot } from "../lib/model.ts";
import { buildDossier } from "../vendor/makefun-board.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const proto = (over) => ({
  slug: "x", name: "X", category: "Dexs", chains: ["Ethereum"], tvl_usd: 1e8,
  change_7d: 1.5, mcap_usd: null, listed_at: "2024-01-01", gecko_id: null, symbol: null,
  ...over,
});

// 1. Classification
ok("isPreToken: all three token fields null, and only then", () => {
  assert.equal(isPreToken(proto({})), true);
  assert.equal(isPreToken(proto({ gecko_id: "x" })), false);
  assert.equal(isPreToken(proto({ symbol: "X" })), false);
  assert.equal(isPreToken(proto({ mcap_usd: 10 })), false);
});
ok("derivative detection: category, name words, exchange prefix, version marker, plain passes", () => {
  assert.match(derivativeReason(proto({ category: "Liquid Staking" })), /Liquid Staking/);
  assert.match(derivativeReason(proto({ name: "Wrapped Foo" })), /wrapped/);
  assert.match(derivativeReason(proto({ name: "Binance Foo Reserve" })), /Binance/);
  assert.match(derivativeReason(proto({ name: "Foo V2" })), /version marker/);
  assert.equal(derivativeReason(proto({ name: "FreshLend", category: "Lending" })), null);
});

// A gate-sized synthetic snapshot in the official schema: comparables priced at
// exactly mcap = 0.5 * tvl, and 130 pre-token candidates, 5 of them watchlisted.
function fixture() {
  const protocols = [];
  for (let k = 0; k < 20; k++) {
    const tvl = 1e7 * Math.pow(1.6, k % 10);
    protocols.push(proto({ slug: `tok-${k}`, name: `Tok${k}`, tvl_usd: tvl, mcap_usd: 0.5 * tvl, gecko_id: `tok-${k}`, symbol: `T${k}` }));
  }
  const watchlist = [];
  for (let k = 0; k < 130; k++) {
    const tvl = 6e6 * Math.pow(1.035, k);
    const slug = `cand-${k}`;
    protocols.push(proto({ slug, name: `Cand${k}`, tvl_usd: Math.floor(tvl), listed_at: `202${k % 5}-03-04` }));
    if (k % 26 === 0) watchlist.push(slug);
  }
  protocols.sort((a, b) => (a.slug < b.slug ? -1 : 1));
  return { as_of: "2026-11-14", source: "fixture", floor_usd: 50_000_000, protocols, watchlist };
}

// 2. Pricing fit recovers a known relationship
ok("log-log fit recovers mcap = 0.5 * tvl for comparables", () => {
  const snap = fixture();
  const { board } = buildRadar(snap);
  const row = board.find((r) => r.slug === "cand-60");
  assert.ok(row, "candidate row exists");
  const expected = 0.5 * snap.protocols.find((p) => p.slug === "cand-60").tvl_usd;
  assert.ok(Math.abs(row.implied_value_usd - expected) / expected < 0.25, `implied ${row.implied_value_usd} not within 25% of ${expected}`);
});

// 3. Gate shape
ok("board passes the mirrored gate check on the fixture", () => {
  const snap = fixture();
  const { board } = buildRadar(snap);
  assert.equal(boardIssue(board, snap), null);
  assert.ok(board.length >= 100, `got ${board.length}`);
  assert.ok(snap.watchlist.every((s) => board.some((r) => r.slug === s)), "watchlist covered");
});
ok("farm steps are 3-12 strings of 20-600 trimmed chars on every row", () => {
  const { board } = buildRadar(fixture());
  for (const r of board) {
    assert.ok(r.farm_steps.length >= 3 && r.farm_steps.length <= 12);
    for (const s of r.farm_steps) assert.ok(s.trim().length >= 20 && s.trim().length <= 600, s);
  }
});
ok("parseSnapshot refuses a non-snapshot", () => {
  assert.throws(() => parseSnapshot("{}"), /as_of/);
  assert.throws(() => parseSnapshot("not json"), /not JSON/);
});

// 4. Sample snapshot (official schema) builds a valid board
const sample = JSON.parse(fs.readFileSync(path.join(root, "data", "sample-snapshot.json"), "utf8"));
ok("sample snapshot parses and its board passes the gate check", () => {
  const snap = parseSnapshot(JSON.stringify(sample));
  const { board, radar } = buildRadar(snap);
  assert.equal(boardIssue(board, snap), null);
  const t = radar.totals;
  assert.equal(t.with_token + t.pre_token_candidates + t.derivatives_excluded, t.snapshot_protocols);
});

// 5. End to end: the program on the fixture, dossier byte-identical to the library's
ok("main.ts runs on a fixture snapshot and writes a gate-shaped output", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radar-test-"));
  const input = path.join(dir, "snapshot.json");
  const out = path.join(dir, "out");
  fs.writeFileSync(input, JSON.stringify(fixture()));
  const stdout = execFileSync("node", [path.join(root, "main.ts"), "--input", input, "--output", out], { encoding: "utf8" });
  assert.match(stdout, /board 130 rows/);
  const boardFile = JSON.parse(fs.readFileSync(path.join(out, "board.json"), "utf8"));
  assert.equal(boardFile.rows.length, 130);
  const dossier = fs.readFileSync(path.join(out, "dossier.json"));
  const rebuilt = Buffer.from(buildDossier(out, { text_max_bytes: 65536 }));
  assert.ok(dossier.equals(rebuilt), "dossier.json equals buildDossier(output)");
  assert.ok(fs.existsSync(path.join(out, "data.js")));
  assert.equal(fs.readdirSync(path.join(out, "screenshots")).length, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});

console.log(`\n${passed} tests passed`);
