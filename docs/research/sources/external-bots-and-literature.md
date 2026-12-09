# What existing trading bots and the research literature say works (2026-12-09)

**Question:** among existing crypto trading bots and published research, which strategies or designs have real evidence of working, and which of them can we test?

**Method:** web search of academic papers, competition results, open-source bot communities and vendor material. These are search summaries: the papers' own tables were not read in full. Every number below is attributed to its source and should be checked against the original before relying on it.

## Findings by design

### 1. LLM / "AI" bots: no evidence of an edge, and they cannot be backtested honestly

- **Nof1 Alpha Arena, Season 1** (2025-10-18 → 11-03): six LLMs traded $10k each on Hyperliquid crypto perpetuals.
  - Qwen3 Max finished at about +22%, and DeepSeek at about +5%.
  - Claude Sonnet 4.5 (−31%), Grok 4 (−45%), Gemini 2.5 Pro (−57%) and GPT-5 (−63%) lost.
  - One tracker counts 31 of 38 AI accounts losing money across the seasons. No Season 2 had been published as of 2026-11.
  - Two weeks and one market regime is far too small a sample to rank models; Nof1 itself reportedly says so.
- **Why we cannot test them:** an LLM has seen historical prices and news in training, so any backtest leaks the future. Only forward paper trading is a valid test.

### 2. Grid and DCA bots (Pionex, 3Commas, …): popular, but no independent evidence

- No independent or peer-reviewed study was found. The evidence is vendor material, affiliate reviews, and short personal tests run in a single uptrend.
- Reviewers note that vendor backtesters overstate profits (immediate fills).
- The risk profile follows from the design:
  - **Grid:** a grid earns in ranges and loses when the market trends away from it. That makes it a short-volatility strategy.
  - **DCA with safety orders:** it averages down without a stop, a martingale whose losses arrive rarely but in size.
- Our engine requires a stop on every trade and allows one position per coin, so either design needs new simulation work. Given the lack of evidence, they are not a priority.

### 3. Funding-rate carry (spot long + perpetual short): the best-documented edge, but shrinking

- **BIS working paper (Schmeling, Schrimpf, Todorov):** average annualized carry of about 7% across exchanges, April 2019 → July 2024. It is limited by spot and margin constraints.
- **He & Manela, perpetual futures:** deviations from no-arbitrage prices are larger than in currency markets but shrink over time, and the trade is not risk-free.
- **Christin et al.:** in-sample Sharpe ratios of 7–10, from the early, inefficient years.
- **2026:** news and analyst sources put BTC funding and basis at about 3–5% annualized, below short-term US Treasury yields. There was also a record stretch of negative funding, which pays the other side.
- It is market-neutral. Its risks are exchange, liquidation and basis risk, not direction.
- **Testable with:** Binance funding-rate history, which is public but not in our data yet, plus a separate simulator, because this is not a bar-signal strategy.

### 4. Time-series momentum: the strongest directional evidence

- **Liu & Tsyvinski, _Risks and Returns of Cryptocurrency_ (Review of Financial Studies, 2021):** momentum and investor attention consistently explain crypto returns. BTC returns persist at weekly horizons.
- **Liu, Tsyvinski & Wu (NBER), _Common Risk Factors in Cryptocurrency_:** 1–4 week momentum strategies earn about 2.5–4.1% per week in excess returns, gross and in their sample.
- **Han, Kang & Ryu:** evidence for **time-series momentum is strong; for cross-sectional momentum, weak.** Time-series momentum is concentrated in bull markets, and altcoins tend to follow BTC.
- **Other studies:** BTC returns persist for 1–8 weeks, then partly reverse. A 2026 paper also finds time-series momentum beating cross-sectional momentum.

### 5. Cross-sectional momentum (relative strength): weak evidence

The literature is mixed to weak, especially once small and illiquid coins are excluded. That matches our AT-04 run (R-0028): 97% of its net R came from its 10 best trades.

### 6. ML bots (FreqAI and similar): no verified results

Only self-published backtests and short paper-trading claims were found. Community maintainers say most strategies perform badly or inconsistently live.

## What we test, and why

| Design | Evidence | Testable now? | Decision |
| --- | --- | --- | --- |
| Time-series momentum | strongest directional evidence (peer-reviewed) | yes, on `binance-top30-pit` daily | **tested as AT-05:** IS pass; OOS +0.18R (positive, but 25% of IS, so FAIL) |
| Funding-rate carry | best-documented, but about 3–5% in 2026 | needs funding-rate data and a new simulator | next, if approved (new data download) |
| Cross-sectional momentum | weak | done (AT-04) | dead (neighbourhood; lottery) |
| Grid / DCA | none independent | needs engine work | not a priority |
| LLM bots | negative so far; backtests invalid | forward only | not testable on history |
| ML (FreqAI) | none verified | heavy overfitting risk | not a priority |

## Sources

- Alpha Arena: [briefs.co](https://www.briefs.co/news/qwen3-max-tops-alpha-arena-season-1-most-models-lost-money/), [tradingagentstack.com](https://tradingagentstack.com/alpha-arena-results/), [traderank.ai](https://www.traderank.ai/alpha-arena-leaderboard)
- Carry: [BIS WP 1087](https://www.bis.org/publ/work1087.pdf), [He & Manela, arXiv 2212.06888](https://arxiv.org/abs/2212.06888), [Christin et al.](https://www.andrew.cmu.edu/user/azj/files/CarryTrade.v1.0.pdf), [MDPI fragmented markets](https://www.mdpi.com/2227-7390/14/2/346), [The Block on Sygnum, 2026-11](https://theblock.co/news/markets/2026-11-19-sygnum-bitcoin-carry-trades-beating-treasury-bills-2027-443547), [Decrypt on negative funding](https://decrypt.co/366768/bitcoins-81k-rally-comes-amid-66-day-negative-funding-streak-heres-why)
- Momentum: [Liu & Tsyvinski, NBER w24877](https://www.nber.org/papers/w24877), [Liu, Tsyvinski & Wu, NBER w25882](https://www.nber.org/papers/w25882.pdf), [Han, Kang & Ryu](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf), [VoxEU summary](https://cepr.org/voxeu/columns/risks-and-returns-cryptocurrencies)
- Grid/DCA: [Cointelegraph guide](https://cointelegraph.com/news/guide-crypto-trading-bots-strategies-performance), [3Commas blog](https://3commas.io/blog/ai-trading-bot-performance-analysis)
- FreqAI: [nateemma/strategies](https://github.com/nateemma/strategies)
