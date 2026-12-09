# Forward arena (ARENA-02)

Generated 2026-12-09T11:08:12.589Z · **PAPER ONLY** · forward window from 2026-12-09 · interim 2027-03-09 (report only) · verdict 2027-06-07 · extension 2027-12-09 if under 20 trades

Pre-registered in [FORWARD-ARENA.md](FORWARD-ARENA.md) and [specs/ARENA-02.json](specs/ARENA-02.json). Ranked by return so far, marked to market. Benchmarks run over each bot's own window with the same entry costs (0.1% fee + 5 bps). BTC prices: binance BTCUSDT 1d stored by at05-binance-top30.

| # | Bot | Strategy | Role | Feed | Day | Trades (W/L) | Return | Max DD | Avg R | BTC hold | BTC trend | Own coins held | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | at09-binance-top30 | AT-09 | candidate | binance 1d ×30 | 0 | 0 | +0.00% | 0.0% | — | n/a | n/a | n/a | waiting for first bar |
| 2 | at10-binance-btceth | AT-10 | candidate | binance 1d ×2 | 0 | 0 | +0.00% | 0.0% | — | n/a | n/a | n/a | waiting for first bar |

## Checks if judged on the latest closed bar

A bot passes on 2027-06-07 only if all hold on [2026-12-09, 2027-06-07): at least 20 closed trades; return > 0; return above BTC hold, BTC trend (BTC only while above its 200-day average) and its own coins held; max drawdown below 30% and no worse than BTC hold. A drawdown of 30% or more fails a bot at any time. Until the verdict date nothing here is a result.

- **at09-binance-top30** (candidate): no closed forward bar yet
- **at10-binance-btceth** (candidate): no closed forward bar yet

## Roster

- **at09-binance-top30** — AT-09, candidate: weekly TSMOM vote over 1/2/4/8 weeks; Binance 1d, frozen 2026-Q4 top-30, 10 slots. Enters only if its in-sample sanity check passes.
- **at10-binance-btceth** — AT-10, candidate: AT-09 on BTCUSDT + ETHUSDT only; Binance 1d, 2 slots. Enters only if its in-sample sanity check passes.
