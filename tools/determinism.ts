// Determinism check: run the strategy twice over the dev window through the local
// engine port, recording every order the bot returns per batch, and compare the two
// action logs byte for byte (the grader requires identical logs across two runs).
// Also prints the dev score for each run.
import { createStrategy, DEFAULT_PARAMS } from '../strategy.ts';
import { loadDataset, makeHello, phaseSeed, simulate } from './sim.ts';

const kit = process.argv[2];
const ds = loadDataset(kit);
const hello = makeHello(phaseSeed('u-quick-wren-74-4139-two-dollars-one-replay-4c63010b', 'dev', ds.sha256));

function runOnce(): { log: string; net: bigint; fills: number; coins: number; dd: number } {
  const bot = createStrategy(DEFAULT_PARAMS);
  const lines: string[] = [];
  const wrapped = {
    onBatch(state: any, batch: any) {
      const orders = (bot as any).onBatch(state, batch);
      lines.push(JSON.stringify({ seq: batch.seq, slot: batch.slot, orders }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
      return orders;
    },
  };
  const r = simulate(ds, hello, wrapped as any);
  return { log: lines.join('\n'), net: r.netPnl, fills: r.fills, coins: r.mints, dd: r.maxDrawdown };
}

const a = runOnce();
const b = runOnce();
console.log(`run1 net ${Number(a.net) / 1e9} SOL fills ${a.fills} coins ${a.coins} dd ${a.dd.toFixed(4)} logBytes ${a.log.length}`);
console.log(`run2 net ${Number(b.net) / 1e9} SOL fills ${b.fills} coins ${b.coins} dd ${b.dd.toFixed(4)} logBytes ${b.log.length}`);
console.log(`action logs byte-identical: ${a.log === b.log}`);
if (a.log !== b.log) process.exit(1);
