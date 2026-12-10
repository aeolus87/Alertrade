# Forward arena (ARENA-01)

Generated 2026-12-10T05:15:41.316Z · **PAPER ONLY** · forward window from 2026-12-09 · interim 2027-03-09 (report only) · verdict 2027-06-07 · extension 2027-12-09 if under 20 trades

Pre-registered in [FORWARD-ARENA.md](FORWARD-ARENA.md) and [specs/ARENA-01.json](specs/ARENA-01.json). Ranked by return so far, marked to market. Benchmarks run over each bot's own window with the same entry costs (0.1% fee + 5 bps). BTC prices: binance BTCUSDT 1d stored by at05-binance-top30.

| # | Bot | Strategy | Role | Feed | Day | Trades (W/L) | Return | Max DD | Avg R | BTC hold | BTC trend | Own coins held | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | at05-binance-top30 | AT-05 | candidate | binance 1d ×30 | 1/180 | 0 (0/0) | +0.00% | 0.0% | — | +6.40% | +0.00% | +1.35% | RUNNING |
| 2 | at01b-binance-top30 | AT-01B | candidate | binance 1d ×30 | 1/180 | 0 (0/0) | +0.00% | 0.0% | — | +6.40% | +0.00% | +1.35% | RUNNING |
| 3 | at03-binance-top30 | AT-03 | candidate | binance 1d ×30 | 1/180 | 0 (0/0) | +0.00% | 0.0% | — | +6.40% | +0.00% | +1.35% | RUNNING |
| 4 | at01-mexc-majors | AT-01 | control | mexc 1d ×10 | 1/180 | 0 (0/0) | +0.00% | 0.0% | — | +6.40% | +0.00% | +3.31% | RUNNING |
| 5 | base3-mexc-majors | BASE-3 | control | mexc 1d ×10 | 1/180 | 0 (0/0) | +0.00% | 0.0% | — | +6.40% | +0.00% | +3.31% | RUNNING |
| 6 | pa14-mexc-majors | PA-14 | control | mexc 1d ×10 | 1/180 | 0 (0/0) | +0.00% | 0.0% | — | +6.40% | +0.00% | +3.31% | RUNNING |
| 7 | team01-mexc-majors | TEAM-01 | control | mexc 1h ×10 | 1/180 | 0 (0/0) | +0.00% | 0.0% | — | n/a | n/a | +2.98% | RUNNING |

## Checks if judged on the latest closed bar

A bot passes on 2027-06-07 only if all hold on [2026-12-09, 2027-06-07): at least 20 closed trades; return > 0; return above BTC hold, BTC trend (BTC only while above its 200-day average) and its own coins held; max drawdown below 30% and no worse than BTC hold. A drawdown of 30% or more fails a bot at any time. Until the verdict date nothing here is a result.

- **at05-binance-top30** (candidate): trades 0 < 20; return 0.00% not > 0; return 0.00% not > BTC hold 6.40%; return 0.00% not > BTC trend 0.00%; return 0.00% not > own coins held 1.35%
- **at01b-binance-top30** (candidate): trades 0 < 20; return 0.00% not > 0; return 0.00% not > BTC hold 6.40%; return 0.00% not > BTC trend 0.00%; return 0.00% not > own coins held 1.35%
- **at03-binance-top30** (candidate): trades 0 < 20; return 0.00% not > 0; return 0.00% not > BTC hold 6.40%; return 0.00% not > BTC trend 0.00%; return 0.00% not > own coins held 1.35%
- **at01-mexc-majors** (control): trades 0 < 20; return 0.00% not > 0; return 0.00% not > BTC hold 6.40%; return 0.00% not > BTC trend 0.00%; return 0.00% not > own coins held 3.31%
- **base3-mexc-majors** (control): trades 0 < 20; return 0.00% not > 0; return 0.00% not > BTC hold 6.40%; return 0.00% not > BTC trend 0.00%; return 0.00% not > own coins held 3.31%
- **pa14-mexc-majors** (control): trades 0 < 20; return 0.00% not > 0; return 0.00% not > BTC hold 6.40%; return 0.00% not > BTC trend 0.00%; return 0.00% not > own coins held 3.31%
- **team01-mexc-majors** (control): trades 0 < 20; return 0.00% not > 0; BTC hold unavailable; BTC trend unavailable; return 0.00% not > own coins held 2.98% (trades from 2026-12-09T03:00Z)

## Roster

- **at05-binance-top30** — AT-05, candidate: weekly time-series momentum; best in-sample score (+0.72R, every IS gate passed), OOS +0.18R but FAIL on the 50%-of-IS ratio (R-0030). Spec params, 10 slots, Binance, frozen 2026-Q4 top-30.
- **at01b-binance-top30** — AT-01B, candidate: trend-regime breakout, 10 slots; IS PASS (R-0023), OOS FAIL -0.08R (R-0024). Spec params, Binance, frozen 2026-Q4 top-30.
- **at03-binance-top30** — AT-03, candidate: AT-01B plus a BTC-above-200-day-average entry filter; IS PASS (R-0026), OOS FAIL -0.08R (R-0027). Spec params, Binance, frozen 2026-Q4 top-30.
- **at01-mexc-majors** — AT-01, control: already running since 2026-12-09; AT-01 failed Stage 1 on trade count only (R-0022). MEXC majors, 5 slots.
- **base3-mexc-majors** — BASE-3, control: already running since 2026-12-09; EMA 50/200 trend baseline, failed Stage 1. MEXC majors, 5 slots.
- **pa14-mexc-majors** — PA-14, control: already running since 2026-12-09; 200-day-high breakout, failed Stage 1 and neighbourhood. MEXC majors, 5 slots.
- **team01-mexc-majors** — TEAM-01, control: already running since 2026-12-09; the team's 1h strategy, the weakest in-sample (-0.39R). MEXC majors, 5 slots.
