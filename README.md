# BTC race 24h bot

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Musetrungvu/btc-race-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Musetrungvu/btc-race-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

Slow trend following with a trailing stop for the make.fun BTC race 24h
competition (`btc-race-24h-20261130-0200`). Long only, one position at a
time, paper money only.

## Strategy

- Two EMAs of the 1-minute close: fast 40 bars, slow 150 bars.
- Buy full size when the fast EMA crosses above the slow EMA.
- Sell everything when the fast EMA crosses back below the slow EMA, or
  when the close falls 1.2% below the highest close since entry (trailing
  stop), or when the position is worth 2% less than its cost (hard stop).
- Orders are capped at 100 bps slippage. Exit signals are re-checked every
  bar, so a refused sell is retried while its reason still holds.
- Fully deterministic: float64 EMA math only, no clock, no randomness, no
  network, no files outside the repo.

## Why slow

The dev window is mostly flat (buy-and-hold ends near zero) with a few
sharp 1-2% moves. Fast crossover bots churn: the kit's EMA 8/21 baseline
loses $86 on the dev window over 58 trades. Slow spans trade only a
handful of times, so each trade rides a real move instead of paying the
~26 bps round-trip cost for noise.

## Dev-window result

Graded locally with the kit CLI
(`grade-local --kit <kit> --bot <repo> --driver process`):

- Net PnL: +10.764282 USDC (return +1.08%)
- Trades: 6 (3 round trips), win rate 0.333, 0 rejected orders
- Max drawdown: 0.014034 (1.40%)
- Fees: 2.392934 USDC; net PnL at 2x fees: +8.350280 USDC
- Exposure: 0.575, Sharpe: 0.0141, guardrails met
- Two local executions reproduced byte for byte (L1 regrade)

Nearby spans grade almost identically (EMA 50/135: +10.82, EMA 35/150:
+10.72, EMA 30/150: +10.67, EMA 45/150: +10.52), so the result is a
broad plateau, not a single tuned spike. The trailing stop and the hard
stop never fired on the dev window; they are race-window protection.

## Files

- `main.ts` - the bot (Node 22, standard library only)
- `vendor/makefun-bars.ts` - byte-for-byte copy of the kit's
  `sdk/makefun-bars.ts` shim, speaking agent-fun/bars-replay/v1
- `LICENSE` - MIT

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=h41esm0d&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
