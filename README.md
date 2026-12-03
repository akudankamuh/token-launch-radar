# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/akudankamuh/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/akudankamuh/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Token Launch Radar** reads a sealed snapshot of every protocol DefiLlama
tracks, works out which ones still record no token and are not a wrapped or
staked product of one that trades, ranks them by what their launch would be
worth, and hands in a web dashboard with the board, a detail view for every
protocol, and the steps to farm each one.

## Run it

```sh
# the grader's shape: snapshot at /input/snapshot.json, everything written to /output
node main.ts
# locally:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
node test/run-tests.mjs      # 8 local tests
```

Node 22.18+ (TypeScript runs natively). No dependencies, no network. The
program reads the sealed snapshot (`--input <file|dir>`, default `/input`),
writes `board.json` and `data.js` to the output directory
(`--output`, else `$MAKEFUN_OUTPUT_DIR`, else `/output`), copies
`dashboard/` and `screenshots/` there, and writes `dossier.json` with
`buildDossier` from the kit's `vendor/makefun-board.ts`. It never writes
into its own repository directory. The dashboard renders with no network:
board with filters and sorting, a detail view per protocol at
`#/protocol/<slug>`, a filtered view at `#/board/farm`, the already-trading
set at `#/live`, and the model page at `#/model`.

## Method — every number shows its work

1. **Classify the whole snapshot.** A protocol *records no token* when the
   snapshot's `gecko_id`, `symbol` and `mcap_usd` are all null. Wrapped /
   staked / bridged products of a traded underlying are set aside by the
   house's watchlist rule (category, name words, exchange prefixes, version
   markers; the snapshot carries no `parentProtocol` field). Everything
   else with no token is a candidate; the model's accounting covers every
   protocol in one of the lanes — nothing is silently dropped.
2. **Price the launch.** On the token comparables (a token with a market
   cap), fit `log10(mcap) = a + b·log10(tvl)` — per category when a category
   has ≥8 comparables, otherwise the global fit. A candidate's implied
   value is the fit at its TVL; the interval is ±1.28 residual std (~80%).
3. **Odds of launching (~18 months).** A transparent logistic heuristic over
   TVL scale, multi-chain presence, category launch prior and age. Every
   factor is printed per row (`odds_factors`), so a reader can audit — or
   disagree with — each number. (The first build also scored audits; the
   sealed snapshot carries no audit field, so the factor is gone.)
4. **Rank by implied value** (the gate's order); **expected value** =
   implied value × launch odds rides on every row, drives the verdict, and
   is the dashboard's headline sort after rank.
5. **Costed farm plans.** Category-templated steps with USD cost estimates
   and a stated reward assumption (an active genuine early user captures
   ~0.1% of expected launch value). Verdicts: `farm` / `watch` / `skip`.

On the kit's sealed snapshot (758 protocols, fetched 2026-11-14): 416
record a token, 128 are pricing comparables, 144 derivatives are set aside,
and the board holds 198 rows covering all 40 watchlist protocols —
verdicts 31 farm / 167 watch. The run takes under a second and is
deterministic: two runs write byte-identical `board.json`, `data.js` and
`dossier.json`.

## Layout

- `main.ts` — entrypoint on the kit's run protocol: snapshot → board,
  data.js, dashboard + screenshots copies, dossier.
- `lib/model.ts` — the radar's own model: classification, the log-log
  fits, launch odds, farm plans, the board, and a mirror of the gate's
  board checks (`boardIssue`) the program refuses to hand in a bad board.
- `vendor/makefun-board.ts` — the kit's dossier library, byte for byte;
  the scorer rebuilds `dossier.json` from it and compares bytes.
- `board.json` / `dossier.json` — the outputs of the sealed-snapshot run,
  refreshed at the root; the grader regenerates them into `/output`.
- `dashboard/` — static site (`index.html`, `app.css`, `app.js`), renders
  with no network from the `data.js` the program writes beside it.
- `screenshots/` — board, detail and filtered views of the real
  sealed-snapshot board, rendered in the dashboard's styling via
  `tools/render-screenshots.py` (the build machine had no usable browser
  binary); re-shoot them from a real browser if one is at hand — commands
  are in that file's header.
- `data/sample-snapshot.json` — synthetic fixture in the official schema,
  from `tools/generate-sample-snapshot.mjs` (seeded, deterministic).
  It ships compact on a single line: everything reads it through
  `JSON.parse`, and the generator writes exactly the file committed here.
- `test/run-tests.mjs` — classification, fit-recovery, gate-shape,
  farm-step and end-to-end tests (including dossier byte-equality).

## License

MIT — see `LICENSE`.

---
<sub>Entered on [make.fun](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
