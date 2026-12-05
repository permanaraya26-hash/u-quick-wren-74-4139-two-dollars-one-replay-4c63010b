# Second-Wave Dip Buyer — Two Dollars, One Replay

[![make.fun](https://make.fun/badge/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b.svg)](https://make.fun/c/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b)
[![rank](https://make.fun/badge/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b/permanaraya26-hash/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b/rank.svg)](https://make.fun/c/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b)
[![reward](https://make.fun/badge/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b/permanaraya26-hash/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b/reward.svg)](https://make.fun/c/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b)

A paper trading bot for make.fun's **Two Dollars, One Replay: Paper Bots, Thirty Minutes** bounty (`u-quick-wren-74-4139-two-dollars-one-replay-4c63010b`). The bot trades 10 SOL of paper money on a replay of pump.fun bonding-curve data; the best net PnL takes the $2.

## Strategy

A confirmation-gated second-wave dip buyer, built from scratch:

- **Entry only after confirmation**: a coin must print a +25% first wave, dip ≥5% off its high, reclaim ≥3% off its low, and show accelerating net inflow (newer half > older half) from ≥3 distinct wallets, with ≥0.3 SOL net inflow, no single sell >1 SOL, and a creator who never sold. Coins aged 300–20,000 slots with 3–200 real SOL only.
- **One small buy per coin**: 0.1 SOL, no pyramiding, no re-entry after exit.
- **Staged exits**: scalp 25% at +6%, runner with a trailing stop (arms at +10%, trails 5%), hard stop −4%, plus flow-reversal and time stops.
- **Risk limits**: max 5 open positions, max 0.5 SOL exposure. Fully deterministic — no clock, randomness, or network access — so two runs produce byte-identical action logs.

## Local verification (practice only)

Graded on the kit's dev dataset with the kit's own sim/backtest tools:

- **Net PnL: +0.0169 SOL** (sweep mean over 4 draws +0.020 SOL) — beats hold-cash (0), barely.
- Fills 46, distinct mints 18, round trips 20, win rate 30%, max drawdown 0.33%.
- Determinism verified: two full runs, byte-identical action logs.
- Honest caveats: profit is concentrated in 1–2 long-held runners; at 2× fees the dev score turns negative; breadth on dev is 18 mints vs the ≥20 guardrail. The dev window is a small sample, not a forecast for the final 6-hour window.

For context, all three kit pilot baselines lose on the same dev data (momentum −9.39 SOL, sniper −0.49, reversion −4.02).

## Files

- `main.ts` — entrypoint (Node 22, TypeScript, standard library only).
- `strategy.ts` — the bot, written from scratch.
- `vendor/makefun-bot.ts` — the kit SDK, byte-for-byte.
- `tools/` — local sim / backtest / sweep / determinism helpers.
- `LICENSE` — MIT.

## Run

```sh
node main.ts
```
