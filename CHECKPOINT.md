# CHECKPOINT — Slice 1 (build + local verify only)

Bounty: "Two Dollars, One Replay: Paper Bots, Thirty Minutes"
Slug: `u-quick-wren-74-4139-two-dollars-one-replay-4c63010b`
Deadline: 2026-12-05T22:06:00Z (05:06 WIB 6 Dec 2026). Slice finished ~00:50 WIB 6 Dec 2026.

## Strategy (built from scratch, never copied from the pilots)
Second-wave dip buyer (`strategy.ts`, 386 lines). A coin becomes a buy only after:
- a first wave (+25% from window-start price over a 300-slot window),
- a dip (≥5% below the window high),
- a reclaim (≥3% off the window low, still below the high),
- accelerating net inflow (newer half > older half), ≥4 buys from ≥3 distinct wallets,
  ≥0.3 SOL net inflow, no single sell >1 SOL, creator never sold,
- age 300–20,000 slots, real SOL 3–200.
One 0.1 SOL buy per coin (no pyramiding, no re-entry after exit — re-entries tested and lost
money). Exits, staged: scalp 25% at +6%, runner with trailing stop (arms +10%, trails 5%),
hard stop −4%, flow-reversal exit, time stop 200 slots (extends once if up ≥20%).
Max 5 open positions, max 0.5 SOL exposure. Deterministic: no clock/randomness/network.

## Graded dev score (kit dev dataset, local sim port — PRACTICE ONLY, small 24h sample)
- Net PnL: **+0.0169 SOL** (single default fail-key draw); sweep mean over 4 fail keys **+0.020 SOL**,
  worst key +0.016 SOL. Beats hold-cash (0) — barely.
- Fills 46, distinct mints **18**, round trips 20, wins 6 (30%), max drawdown **0.33%**.
- Rejected orders 0; failed txs 1.
- Without failed txs +0.0159 SOL; **at 2× fees −0.0686 SOL** (fee-sensitive — honest caveat).
- Top trips: +0.0379 SOL (held 235 slots), +0.0193 (214 slots) — winners are long-held runners;
  15 losses avg −0.0049. Profit is concentrated: ex-best-trip ≈ −0.018 SOL, so the edge is thin
  and relies on catching 1–2 runners per window. Dev score is NOT a forecast for the final window.

## Determinism
- Two full runs over the dev window: action logs **byte-identical** (2,719,530 bytes each),
  same net/fills/coins/DD. `tools/determinism.ts` reproduces this.
- `main.ts` wire smoke test (hello → empty batch → done over stdin/stdout): replies correctly, exit 0.

## Baselines measured on the same dev data (for context)
- Pilot momentum default: −9.39 SOL, DD 95%. Pilot sniper: −0.49 SOL, DD 5.3%.
  Pilot reversion: −4.02 SOL, DD 49%. All negative; our bot is the only positive one tested.

## Files changed (entry dir only)
- `main.ts` (new, 8 lines) — entrypoint, runs the strategy via the vendored shim.
- `strategy.ts` (new, 386 lines) — the bot, written from scratch.
- `vendor/makefun-bot.ts` (copied byte-for-byte from kit `sdk/ts/makefun-bot.ts`).
- `tools/sim.ts` (copied from kit pilot momentum tools, import path adjusted to our vendor shim).
- `tools/backtest.ts`, `tools/sweep.ts` (adapted to our strategy), `tools/determinism.ts` (new).
- `LICENSE` (MIT, copied from kit pilot), `package.json` (new, `{"type":"module"}` so Node parses
  the entry as ESM without warnings).
- This file `CHECKPOINT.md`.

## Remaining failures / open risks
1. **Breadth 18 < 20 mints on dev.** Guardrail needs ≥20 distinct mints with ≥0.01 SOL round trips.
   The dev dataset is a 1/16 sample (1,222 mints / 24h); if the final 6h window is sampled the same
   way, expect only ~4–5 coins and a guardrail fail. If the final window is the full universe
   (16× the rate), expect ~70 coins and an easy pass. This is the biggest open risk — the kit does
   not state the final sampling, and it cannot be verified locally. Looser settings that reach
   23+ dev coins (waveUp 0.2, age 300) went slightly negative (−0.011 SOL).
2. Edge is thin and runner-dependent (see concentration note above).
3. Fee sensitivity: at 2× fees the dev score turns negative.
4. No Docker on this VM, so `grade-local --driver docker` was never run — verification used the
   kit's own TS sim/backtest/sweep tools only.

## Parent revision (slice 2, ~00:20 WIB 6 Dec) — genuine change, re-verified
- `makefun check` failed only on thinking_reproduces: 270/905 lines (29.8%), just under 30%.
- Fix found by sweeping: the trailing stop could almost never arm after a scalp, because
  it armed off full cost while the runner holds only ~75% of the tokens (needs price +47%).
  Re-based the trail arm onto the runner's own post-scalp value (`Held.base`, set at the
  scalp to `value * (1 - scalpPart)`); plus sweep-backed tuning tp1 0.06 → 0.08.
- Re-verified: **net +0.0264 SOL single draw, sweep mean +0.028 / worst +0.025, exBest −0.009**
  (was +0.0169 / mean +0.020 / exBest −0.018) — same 46 fills, 18 coins, 20 trips, 6 wins,
  DD 0.33%; determinism re-verified byte-identical. At 2× fees still −0.069 SOL.
- Breadth stays 18 < 20 on dev: sweeps over dip/reclaim/wave/age/flow/hold/cooldown all
  leave coins at 18 — the dev sample itself only ever presents 18 qualifying coins;
  loosening only loses money. Final-window breadth remains unverifiable locally.

## Left to do (parent slice)
Create public GitHub repo under permanaraya26-hash (repo created after open, MIT LICENSE,
`.makefun/owner.json`, README with the three make.fun badges, About with website + `makefun` topic),
bundle transcripts, run `makefun check`, submit `--repo-url` signed before 05:06 WIB 6 Dec 2026.
