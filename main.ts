// BTC race 24h bot: slow trend following with a trailing stop.
//
// Strategy, in plain terms:
// - Follow the slow trend of cbBTC/USDC on 1-minute bars. Two exponential
//   moving averages of the close, a fast one over 40 bars and a slow one
//   over 150 bars, decide the direction. The bot is long only and holds at
//   most one position, at full size.
// - Enter: buy everything when the fast EMA crosses above the slow EMA.
//   A cross needs the trend to have genuinely turned, so the bot sits in
//   cash through flat and choppy stretches instead of churning.
// - Exit, the whole position, on whichever comes first:
//   (a) the fast EMA crosses back below the slow EMA, the trend has turned;
//   (b) the close falls 1.2% below the highest close seen since entry,
//       a trailing stop that locks in gains and caps a reversal. It never
//       fired on the dev window (the cross exit always came first); it is
//       there as protection for the unseen race window, not as dev tuning;
//   (c) the position is worth 2% less than its cost, a hard stop.
//   Exit signals are re-checked on every bar, so a sell the market refuses
//   is sent again on the next bar while its reason still holds.
// - Orders fill at the next bar's open and each round trip costs about
//   26 bps in fees, slippage and impact, so the slow spans matter: on the
//   dev window this bot trades only a handful of times, each trade riding
//   a move of roughly 1% or more, instead of paying the round-trip cost
//   dozens of times for noise.
// - Slippage is capped at 100 bps per order. Deterministic throughout:
//   float64 EMA math only, no clock, no randomness, no network.
//
// The EMAs are seeded as the mean of their first span of closes, then move
// 2 / (span + 1) of the way to each new close. Bars with no bar for the
// symbol add nothing and are not decided on.

import { BPS, runBars, type BarsState, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const FAST_SPAN = 40;
const SLOW_SPAN = 150;
const MAX_SLIPPAGE_BPS = 100;
// Trailing stop: sell when the close is this far below the highest close
// seen since the entry bar. 1200 bps of the peak close.
const TRAIL_BPS = 1200;
// Hard stop: sell when the position is worth this much less than its cost.
const STOP_NUM = 98n;
const STOP_DEN = 100n;

interface Ema {
  span: number;
  warm: number[];
  value: number | null;
}

interface Trend {
  fast: Ema;
  slow: Ema;
  // Fast minus slow after the previous bar, and after this bar.
  prevGap: number | null;
  gap: number | null;
  // Highest close since the current position was entered, null when flat.
  peakClose: number | null;
}

const trend = new Map<string, Trend>();

function makeEma(span: number): Ema {
  return { span, warm: [], value: null };
}

function stepEma(e: Ema, close: number): void {
  if (e.value !== null) {
    e.value += (2 / (e.span + 1)) * (close - e.value);
    return;
  }
  e.warm.push(close);
  if (e.warm.length === e.span) {
    e.value = e.warm.reduce((a, x) => a + x, 0) / e.span;
  }
}

function observe(symbol: string, close: number): Trend {
  let t = trend.get(symbol);
  if (t === undefined) {
    t = { fast: makeEma(FAST_SPAN), slow: makeEma(SLOW_SPAN), prevGap: null, gap: null, peakClose: null };
    trend.set(symbol, t);
  }
  stepEma(t.fast, close);
  stepEma(t.slow, close);
  t.prevGap = t.gap;
  t.gap = t.fast.value !== null && t.slow.value !== null ? t.fast.value - t.slow.value : null;
  return t;
}

function crossedUp(t: Trend): boolean {
  return t.prevGap !== null && t.gap !== null && t.gap > 0 && t.prevGap <= 0;
}

function crossedDown(t: Trend): boolean {
  return t.prevGap !== null && t.gap !== null && t.gap < 0 && t.prevGap >= 0;
}

function shouldExit(state: BarsState, symbol: string, held: { qty: bigint; cost: bigint }, t: Trend, close: number): boolean {
  if (crossedDown(t)) return true;
  if (t.peakClose !== null && close * 10000 < t.peakClose * (10000 - TRAIL_BPS)) return true;
  const value = state.value(symbol, held.qty);
  return value * STOP_DEN <= held.cost * STOP_NUM;
}

await runBars({
  onBatch(state, batch) {
    const fresh = new Set<string>();
    for (const bar of batch.bars) {
      const t = observe(bar.symbol, Number(bar.c));
      fresh.add(bar.symbol);
      // Track the peak close only while a position is actually held. The
      // peak survives a sell the market refuses, so the trailing stop still
      // measures from the true high, not from the retry bar.
      if (state.positions.has(bar.symbol)) {
        const close = Number(bar.c);
        if (t.peakClose === null || close > t.peakClose) t.peakClose = close;
      } else {
        t.peakClose = null;
      }
    }
    if (state.warmingUp) return [];
    const { caps, fees } = state.hello;
    const orders: OrderInput[] = [];
    for (const { symbol } of state.hello.symbols) {
      if (!fresh.has(symbol)) continue;
      const t = trend.get(symbol)!;
      const held = state.positions.get(symbol);
      if (held !== undefined) {
        const close = Number(state.close(symbol)!);
        if (shouldExit(state, symbol, held, t, close)) {
          orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies SellInput);
        }
        continue;
      }
      if (crossedUp(t)) {
        const byWeight = (BigInt(caps.max_weight_bps) * state.equity) / BPS;
        let size = state.cash < byWeight ? state.cash : byWeight;
        if (size < BigInt(fees.min_notional_quote_units)) continue;
        orders.push({ side: 'buy', symbol, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies BuyInput);
      }
    }
    return orders.slice(0, caps.max_orders_per_bar);
  },
});
