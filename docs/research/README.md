# Strategy research

Everything the team collected for building a strategy-testing bot, sorted and turned into specs a backtester can run.

## Start here

1. [`STRATEGY-CATALOG.md`](STRATEGY-CATALOG.md): every strategy from every source in one ranked list, with what to test first
2. [`BACKTEST-PLAN.md`](BACKTEST-PLAN.md): how we test (engine design, validation gates, build phases)
3. [`thanos-ai-post-analysis.md`](thanos-ai-post-analysis.md): what to copy, and what to distrust, from the "Thanos AI" EA post and all of its comments
4. [`own-strategies.md`](own-strategies.md): strategies we designed ourselves (AT-01 …), same rules as the rest
5. [`REGISTER.md`](REGISTER.md): the log of every hypothesis and test run (empty until the backtester exists)

## Sources (one extraction per document)

| File                                                                             | Source                                                    | What's in it                                                                                           |
| -------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [`sources/team-journal-and-checklist.md`](sources/team-journal-and-checklist.md) | `MW3 KALMADO PROJECT.xlsx` + the team's trading checklist | journal converted in full, issues found, checklist as bot gates, **TEAM-01** (the team's own strategy) |
| [`sources/crypto-part1.md`](sources/crypto-part1.md)                             | _Part 1 to Crypto Trading_ (59-page image PDF)            | `CR-xx` strategy cards                                                                                 |
| [`sources/price-action-secrets.md`](sources/price-action-secrets.md)             | _Price Action Trading Secrets_                            | `PA-xx` strategy cards                                                                                 |
| [`sources/candlestick-bible.md`](sources/candlestick-bible.md)                   | _The Candlestick Trading Bible_                           | candlestick pattern definitions + `CB-xx` strategy cards                                               |
| [`sources/trading-in-the-zone.md`](sources/trading-in-the-zone.md)               | _Trading in the Zone_, Mark Douglas                       | `TZ-xx` principles turned into bot and operator rules (no setups; it's a psychology book)              |
| [`sources/external-bots-and-literature.md`](sources/external-bots-and-literature.md) | web research, 2026-12-09: existing bots and academic papers | what has evidence (time-series momentum, funding carry) and what doesn't (grid/DCA, LLM bots); led to **AT-05** |

> The PDFs come from experienced traders and have nothing to do with the Facebook post. The post is only used for its lessons on **how to test**; the PDFs supply **what to test**.

## How the extractions are written

- In our own words, as engineering specs. The books aren't copied; the originals stay in the team's own files.
- Every strategy uses the same card: context filter → setup → entry → stop → exit → management → parameters → data needed.
- **Testability grade:** **A** = mechanical as written · **B** = mechanical once we pin down vague parts (each assumption is listed under "Our interpretation") · **C** = discretionary, can't be coded without inventing it.
- Where a book is vague we pick a concrete default and label it **(our interpretation)**, so it's always clear what's the author's and what's ours.
