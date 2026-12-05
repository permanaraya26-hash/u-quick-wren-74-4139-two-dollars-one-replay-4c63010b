// Second-wave dip buyer for "Two Dollars, One Replay: Paper Bots, Thirty Minutes".
// Confirmation-gated second-wave momentum entry, staged exits (scalp half, runner with
// trailing stop), one small buy per coin, max 5 open positions. See strategy.ts.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
