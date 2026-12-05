// Second-wave dip buyer for the pump.fun bonding-curve replay (agent-fun/replay/v2).
//
// Idea, built from scratch: never chase the first spike. A coin only becomes a buy after it
// has shown a first wave (price ran up from its create price), pulled back from its window
// high, and then reclaimed from the dip with fresh net buying from several distinct wallets
// that is accelerating into the second half of the window. One small buy per coin, no
// pyramiding into strength that has already run. Exits are staged: sell half at the first
// take-profit (scalp), let the rest run under a trailing stop, cut the whole position fast
// on a hard stop, a flow reversal, or a time limit. Small stakes, many coins, tight risk.
//
// Deterministic by construction: no clock, no randomness, no I/O; iteration only over
// insertion-ordered maps fed by the batch stream. All money math that decides an order is
// done in lamports (bigint) where the harness counts it; tape statistics use SOL floats
// only for signal thresholds.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Entry lookback window (slots) for the wave/dip/flow signal. */
  window: number;
  /** First wave: window high must be at least this far above the window-start price. */
  minWaveUp: number;
  /** Dip: window low must be at least this far below the window high. */
  minDip: number;
  /** Reclaim: price now must be at least this far above the window low. */
  minReclaim: number;
  /** Price now must still be at most this share of the window high (buy the dip, not the top). */
  maxBelowHigh: number;
  /** Net buy SOL (buys minus sells) over the window. */
  minNetSol: number;
  /** Buy trades in the window. */
  minBuys: number;
  /** Distinct buying wallets in the window. */
  minBuyers: number;
  /** Net inflow in the newer half of the window must beat the older half by this multiple. */
  accel: number;
  /** Breakout: price now must be at least this far above the window high (0 = off). */
  minBreakout: number;
  /** Price now must be at least this share of the window high (0 = off: breakout mode). */
  minNearHigh: number;
  /** Real SOL reserve must have grown at least this much over the window. */
  minRqGrowth: number;
  /** Total buy SOL over the window. */
  minBuySol: number;
  /** Largest single wallet's share of the window's buy SOL, at most. */
  maxBuyerShare: number;
  /** Skip the coin when its creator sold at any point. */
  skipDevSold: boolean;
  /** Slots since the CreateEvent before an entry is allowed. */
  minAge: number;
  /** Slots since the CreateEvent after which a first entry is no longer allowed. */
  maxAge: number;
  /** Real SOL reserve window at entry. */
  minRqSol: number;
  maxRqSol: number;
  /** SOL to put into one position (single buy). */
  stakeSol: number;
  /** Smallest buy worth sending. */
  minBuySol: number;
  /** Slippage on buys (bps); sells always go out at 10000. */
  buySlipBps: number;
  /** First take-profit: sell scalpPart of the position once value is this far over cost. */
  tp1: number;
  /** Share of tokens sold at the first take-profit. */
  scalpPart: number;
  /** Hard stop: exit the whole position when value falls this far under cost. */
  stopLoss: number;
  /** Trailing stop: arms once value is this far over cost; exits on a fall of trail from peak. */
  trailArm: number;
  trail: number;
  /** Exit the whole position when net SOL over exitFlowWindow falls below -exitFlowSol. */
  exitFlowWindow: number;
  exitFlowSol: number;
  /** Exit after this many slots held (unless up at least holdIfUp, which extends once). */
  maxHold: number;
  holdIfUp: number;
  /** Slots to wait after an exit before the same curve may be bought again. */
  cooldown: number;
  /** Most entries per curve over the run. */
  maxEntries: number;
  /** Most SOL at cost across all positions at once (a drawdown guard). */
  maxExposureSol: number;
}

export const DEFAULT_PARAMS: Params = {
  window: 300,
  minWaveUp: 0.25,
  minDip: 0.05,
  minReclaim: 0.03,
  maxBelowHigh: 0.98,
  minNetSol: 0.3,
  minBuys: 4,
  minBuyers: 3,
  accel: 1.0,
  minNearHigh: 0,
  minBreakout: 0,
  minRqGrowth: 0,
  minBuySol: 0,
  maxBuyerShare: 1,
  maxSingleSellSol: 1,
  skipDevSold: true,
  minAge: 300,
  maxAge: 20000,
  minRqSol: 3,
  maxRqSol: 200,
  stakeSol: 0.1,
  minBuySol: 0.01,
  buySlipBps: 1500,
  tp1: 0.08,
  scalpPart: 0.25,
  stopLoss: 0.04,
  trailArm: 0.1,
  trail: 0.05,
  exitFlowWindow: 60,
  exitFlowSol: 0.5,
  maxHold: 200,
  holdIfUp: 0.2,
  cooldown: 120,
  maxEntries: 2,
  maxExposureSol: 0.5,
};

const LAMPORTS = 1e9;
/** Curve fee on a trade: protocol 95 bps + creator 30 bps. */
const CURVE_FEE = 0.0125;

interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  price: number;
  /** Real SOL reserve after this trade. */
  rq: number;
}

interface Tape {
  created: number | null;
  creator: string | null;
  devSold: boolean;
  trades: Trade[];
  entries: number;
  lastExit: number;
}

interface Held {
  opened: number;
  /** Best sell value seen (SOL, curve + tx fees deducted). */
  peakValue: number;
  /** True when the scalp (first take-profit) has been taken. */
  tookScalp: boolean;
  /** True once the whole position is being exited. */
  exiting: boolean;
  /** True once any buy of this position has filled. */
  filled: boolean;
  /** Hold extended once because the position was up at maxHold. */
  extended: boolean;
  /** Tx fees paid on this position's fills (SOL). */
  txPaid: number;
  /** Value basis for the trailing stop after the scalp: the runner's own
      post-scalp value (0 = not set yet, fall back to full cost). The scalp
      sells a quarter of the tokens, so the remaining runner is worth ~75% of
      the pre-scalp value; arming the trail off full cost would need the
      price to rise ~47% and the trail would almost never arm. Re-basing
      onto the runner's own value makes the trailing stop actually fire. */
  base: number;
  /** Close value at the latest batch (SOL). */
  lastValue: number;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  const keep = p.window + 5;

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = { created: null, creator: null, devSold: false, trades: [], entries: 0, lastExit: -1e12 };
      tapes.set(mint, t);
    }
    return t;
  };

  /** Net recorded SOL (buys minus sells) over the last `w` slots of a tape. */
  const flow = (t: Tape, now: number, w: number): number => {
    let net = 0;
    for (let i = t.trades.length - 1; i >= 0; i--) {
      const tr = t.trades[i]!;
      if (tr.slot <= now - w) break;
      net += tr.buy ? tr.sol : -tr.sol;
    }
    return net;
  };

  /** The second-wave entry signal on a tape at slot `now`. */
  const entrySignal = (t: Tape, now: number, rqSol: number): boolean => {
    if (rqSol < p.minRqSol || rqSol > p.maxRqSol) return false;
    if (t.created === null || now - t.created < p.minAge || now - t.created > p.maxAge) return false;
    if (p.skipDevSold && t.devSold) return false;
    const from = now - p.window;
    const mid = now - p.window / 2;
    const lag = now - 10;
    let buySol = 0;
    let sellSol = 0;
    let buys = 0;
    let netOld = 0;
    let netNew = 0;
    let startPrice = -1;
    let startRq = -1;
    let high = 0;
    let highLag = 0;
    let low = Infinity;
    let last = 0;
    let bigSell = 0;
    const byUser = new Map<string, number>();
    for (const tr of t.trades) {
      if (tr.slot <= from) {
        startPrice = tr.price;
        startRq = tr.rq;
        continue;
      }
      if (startPrice < 0) startPrice = tr.price;
      if (startRq < 0) startRq = tr.rq;
      const signed = tr.buy ? tr.sol : -tr.sol;
      if (tr.slot <= mid) netOld += signed;
      else netNew += signed;
      if (tr.buy) {
        buySol += tr.sol;
        buys++;
        byUser.set(tr.user, (byUser.get(tr.user) ?? 0) + tr.sol);
      } else {
        sellSol += tr.sol;
        if (tr.sol > bigSell) bigSell = tr.sol;
      }
      if (tr.price > high) high = tr.price;
      if (tr.slot <= lag && tr.price > highLag) highLag = tr.price;
      if (tr.price < low) low = tr.price;
      last = tr.price;
    }
    if (buys < p.minBuys || byUser.size < p.minBuyers) return false;
    if (buySol < p.minBuySol) return false;
    if (buySol - sellSol < p.minNetSol) return false;
    if (bigSell > p.maxSingleSellSol) return false;
    let top = 0;
    for (const v of byUser.values()) if (v > top) top = v;
    if (buySol > 0 && top > p.maxBuyerShare * buySol) return false;
    if (startRq > 0 && rqSol / startRq - 1 < p.minRqGrowth) return false;
    if (startPrice <= 0 || high <= 0 || low === Infinity || last <= 0) return false;
    // First wave: the window high ran up from where the window started.
    if (high / startPrice - 1 < p.minWaveUp) return false;
    // Dip: the window low fell well below the window high.
    if (low > high * (1 - p.minDip)) return false;
    // Reclaim: price is back up off the low, but still below the high.
    if (last < low * (1 + p.minReclaim)) return false;
    if (last > high * p.maxBelowHigh) return false;
    // Breakout mode: price must sit near the window high.
    if (p.minNearHigh > 0 && last < high * p.minNearHigh) return false;
    // Breakout above the prior high: the second wave confirmed itself (high measured
    // 10 slots back so the current price can actually exceed it).
    if (p.minBreakout > 0 && (highLag <= 0 || last < highLag * (1 + p.minBreakout))) return false;
    // Acceleration: the newer half of the window bought more than the older half.
    if (netNew <= 0 || netNew < p.accel * netOld) return false;
    return true;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const traded = new Set<Pubkey>();
      for (const e of batch.events) {
        if (e.event === 'CreateEvent') {
          const t = tapeOf(e.mint);
          t.created = e.slot;
          t.creator = e.creator;
        } else if (e.event === 'TradeEvent') {
          const t = tapeOf(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          t.trades.push({ slot: e.slot, buy: e.is_buy, sol, user: e.user, price: Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves), rq: Number(e.real_quote_reserves) / LAMPORTS });
          traded.add(e.mint);
          if (!e.is_buy && t.creator !== null && e.user === t.creator) t.devSold = true;
        }
      }
      for (const mint of traded) {
        const t = tapes.get(mint)!;
        let cut = 0;
        while (cut < t.trades.length && t.trades[cut]!.slot <= now - keep) cut++;
        if (cut > 0) t.trades.splice(0, cut);
      }
      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingByMint = new Map<Pubkey, number>();
      for (const po of state.pending.values()) pendingByMint.set(po.order.mint, (pendingByMint.get(po.order.mint) ?? 0) + 1);

      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;

      // Track tx fees paid on our fills, per mint, so the cost basis is honest.
      for (const f of batch.fills) {
        if (f.status === 'filled' && !f.client_id.startsWith('_')) {
          const h = held.get(f.mint);
          if (h !== undefined) h.txPaid += Number(f.tx_fee_lamports) / LAMPORTS;
        }
      }

      // Exits first.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) {
            held.delete(mint);
            const t = tapeOf(mint);
            if (h.filled) t.lastExit = now;
            else t.entries--;
          }
          continue;
        }
        h.filled = true;
        if (curve === undefined || curve.complete) continue;
        const mk = marks.get(mint);
        const vq = mk ? Number(mk.virtual_quote_reserves) : Number(curve.virtual_quote_reserves);
        const vt = mk ? Number(mk.virtual_token_reserves) : Number(curve.virtual_token_reserves);
        const tokens = Number(pos.token_amount);
        const value = ((tokens * vq) / (vt + tokens) / LAMPORTS) * (1 - CURVE_FEE) - tx;
        const cost = Number(pos.cost_lamports) / LAMPORTS + h.txPaid;
        if (value > h.peakValue) h.peakValue = value;
        h.lastValue = value;
        const t = tapeOf(mint);

        // Scalp: sell half once the position is up tp1 over cost.
        if (!h.tookScalp && !h.exiting && cost > 0 && value >= cost * (1 + p.tp1)) {
          const part = (BigInt(pos.token_amount) * BigInt(Math.round(p.scalpPart * 10000))) / 10000n;
          if (part > 0n && part < pos.token_amount) {
            if (orders.length < cap && !pendingByMint.has(mint)) {
              orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: 10_000 });
              h.tookScalp = true;
              // Re-base the trailing stop onto the runner's own post-scalp
              // value: the remaining tokens are worth ~(1 - scalpPart) of
              // the pre-scalp value at the same price.
              h.base = value * (1 - p.scalpPart);
              h.peakValue = 0; // re-arm the trailing stop on the runner from here
              continue;
            }
          }
        }

        let exit = h.exiting;
        if (!exit && cost > 0 && value < cost * (1 - p.stopLoss)) exit = true;
        // Trailing stop, armed off the runner's own base (post-scalp value when
        // a scalp was taken, full cost otherwise), not off full cost after a
        // partial sale — otherwise the arm threshold is unreachable in practice.
        const armBase = h.base > 0 ? h.base : cost;
        if (!exit && h.peakValue >= armBase * (1 + p.trailArm) && value < h.peakValue * (1 - p.trail)) exit = true;
        if (!exit && flow(t, now, p.exitFlowWindow) < -p.exitFlowSol) exit = true;
        if (!exit && now - h.opened > p.maxHold) {
          if (!h.extended && value >= cost * (1 + p.holdIfUp)) h.extended = true;
          else exit = true;
        }
        if (!exit) continue;
        h.exiting = true;
        if (pendingByMint.has(mint)) {
          let sellPending = false;
          for (const po of state.pending.values()) if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
          if (sellPending) continue;
        }
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      }

      // Entries: one small buy per coin, only on coins that traded this batch.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
      let exposure = 0;
      for (const [mint, h] of held) exposure += Math.max(Number(state.positions.get(mint)?.cost_lamports ?? 0n) / LAMPORTS, 0);
      for (const mint of traded) {
        if (orders.length >= cap) break;
        if (slotsLeft <= 0) break;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (held.has(mint) || pendingByMint.has(mint)) continue;
        const t = tapes.get(mint)!;
        if (t.entries >= p.maxEntries || now - t.lastExit < p.cooldown) continue;
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        if (!entrySignal(t, now, rqSol)) continue;
        const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
        let amount = Math.min(capSol, p.stakeSol, p.maxExposureSol - exposure);
        if (amount > free - tx) amount = free - tx;
        if (amount < p.minBuySol) continue;
        const lamports = BigInt(Math.floor(amount * LAMPORTS));
        orders.push({ side: 'buy', mint, quote_lamports: lamports, max_slippage_bps: p.buySlipBps });
        free -= amount + tx;
        exposure += amount;
        held.set(mint, { opened: now, peakValue: 0, tookScalp: false, exiting: false, filled: false, extended: false, txPaid: 0, lastValue: 0, base: 0 });
        t.entries++;
        slotsLeft--;
      }
      return orders;
    },
  };
}
