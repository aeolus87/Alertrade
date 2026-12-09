/**
 * Pre-registered rule of the `binance-top30-pit` universe (written before any strategy ran on it):
 *
 *  - Candidates: every Binance spot *USDT pair that ever traded, delisted ones included (from the
 *    data.binance.vision archive listing), minus the exclusions below.
 *  - Rebalance: first day (00:00 UTC) of each calendar quarter.
 *  - Members: the top 30 by trailing 90-day USDT quote volume (Σ daily volume × close), using only
 *    daily bars that closed before the rebalance time.
 *  - Eligibility: ≥ 90 days of history at the rebalance date.
 *  - Membership only allows NEW entries for that quarter; open positions are always managed.
 *
 * Implementation choices that the rule leaves open are constants here and are printed in every
 * universe file and report (see `UNIVERSE_RULE`).
 */
import { DAY_MS } from '../data/time.js'

export const UNIVERSE_ID = 'binance-top30-pit'
export const QUOTE_ASSET = 'USDT'

/**
 * Every exclusion of the candidate set, by base asset, in one place. Printed in universe files
 * and validation reports.
 *
 *  - stablecoinsAndFiat: the rule's list (USDC, BUSD, TUSD, USDP/PAX, DAI, FDUSD, UST/USTC, SUSD,
 *    EUR, GBP, AUD, TRY, BRL) plus every other pegged-to-fiat ticker found among Binance's *USDT
 *    pairs (checked against their prices: each trades at ~1 USD, ~1 EUR or ~1 KGS) and the other
 *    fiat tickers Binance has used as quote assets.
 *  - leveragedTokenSuffixes: Binance leveraged tokens (BTCUP, ETHDOWN, BNBBULL, XRPBEAR, …, and the
 *    bare BULL / BEAR). A base counts only when what precedes the suffix is itself a listed base
 *    (or empty), so JUP (Jupiter) and SYRUP (Maple) are not caught.
 *  - wrappedPeggedCommodity: the rule's WBTC, BETH, PAXG, XAUT plus the other wrapped or staked
 *    duplicates of a listed coin (WBETH = wrapped BETH, BNSOL = staked SOL) and other wrapped-coin
 *    tickers, which are not on Binance spot against USDT but are listed for completeness.
 *  - tokenizedEquities: stock / ETF tokens, pegged to non-crypto assets like the commodity tokens:
 *    every *USDT base ending in 'B' whose first Binance spot bar is on or after 2026-06-11 (the
 *    first wave: CRCLB, MUB, NVDAB, SNDKB, TSLAB). The earlier B-ending bases BB (2024-05) and YB
 *    (2025-10) are crypto and stay. These can first be members in 2026-Q4 (90 days of history), so
 *    they do not touch the IS or OOS windows.
 */
export const UNIVERSE_EXCLUSIONS = {
  stablecoinsAndFiat: [
    // named in the rule
    'USDC',
    'BUSD',
    'TUSD',
    'USDP',
    'PAX',
    'DAI',
    'FDUSD',
    'UST',
    'USTC',
    'SUSD',
    'EUR',
    'GBP',
    'AUD',
    'TRY',
    'BRL',
    // other pegged tickers among Binance *USDT pairs
    'AEUR',
    'BFUSD',
    'BKRW',
    'EURI',
    'KGST',
    'RLUSD',
    'RWUSD',
    'U',
    'USD1',
    'USDE',
    'USDS',
    'USDSB',
    'USDSOLD',
    'XUSD',
    // other fiat / stable tickers Binance has used (none is a *USDT base today)
    'ARS',
    'BIDR',
    'BVND',
    'GUSD',
    'HUSD',
    'IDRT',
    'JPY',
    'MXN',
    'NGN',
    'PLN',
    'PYUSD',
    'RON',
    'RUB',
    'UAH',
    'USDJ',
    'VAI',
    'ZAR',
  ],
  leveragedTokenSuffixes: ['UP', 'DOWN', 'BULL', 'BEAR'],
  wrappedPeggedCommodity: [
    'WBTC',
    'BETH',
    'PAXG',
    'XAUT',
    'WBETH',
    'BNSOL',
    'BTCB',
    'CBETH',
    'RENBTC',
    'STETH',
    'WBNB',
    'WETH',
  ],
  tokenizedEquities: [
    // 105 bases, listed 2026-06-11 → 2026-10-28
    'AAOIB',
    'AAPLB',
    'ADBEB',
    'AGPUB',
    'ALABB',
    'AMATB',
    'AMCB',
    'AMDB',
    'AMZNB',
    'APPB',
    'ARMB',
    'ASMLB',
    'ASTSB',
    'AVGOB',
    'AXTIB',
    'BABAB',
    'BBB',
    'BEB',
    'BMNRB',
    'BNCB',
    'BOTB',
    'BRKBB',
    'BSPB',
    'CBRSB',
    'COHRB',
    'COINB',
    'CRCLB',
    'CRDOB',
    'CRMB',
    'CRWDB',
    'CRWVB',
    'CYPHB',
    'DELLB',
    'DJTB',
    'DRAMB',
    'EWYB',
    'FLNCB',
    'FWDIB',
    'GEVB',
    'GLWB',
    'GMEB',
    'GOOGLB',
    'GPROB',
    'GSB',
    'HIMSB',
    'HOODB',
    'HPEB',
    'IBMB',
    'INTCB',
    'INTWB',
    'IRENB',
    'JPMB',
    'KORUB',
    'KSTRB',
    'LITEB',
    'LLYB',
    'MDBB',
    'METAB',
    'MRNAB',
    'MRVLB',
    'MSFTB',
    'MSTRB',
    'MUB',
    'MUUB',
    'MVLLB',
    'NBISB',
    'NFLXB',
    'NOKB',
    'NVDAB',
    'ORCLB',
    'PDDB',
    'PENGB',
    'PLTRB',
    'PYPLB',
    'QCOMB',
    'QNTB',
    'QQQB',
    'RDDTB',
    'RKLBB',
    'SECZB',
    'SHAZB',
    'SKDDB',
    'SKHYB',
    'SKUUB',
    'SMCIB',
    'SMHB',
    'SNDKB',
    'SNXXB',
    'SOXLB',
    'SOXSB',
    'SPCXB',
    'SPYB',
    'SQQQB',
    'STXB',
    'TMFB',
    'TQQQB',
    'TSLAB',
    'TSMB',
    'USARB',
    'USDEB',
    'UVXYB',
    'VSTB',
    'WDCB',
    'WENB',
    'ZMB',
  ] as string[],
} as const

export const UNIVERSE_RULE = {
  id: UNIVERSE_ID,
  exchange: 'binance',
  quote: QUOTE_ASSET,
  interval: '1d',
  topN: 30,
  /** Trailing window of the quote-volume ranking, in daily bars closed before the rebalance. */
  lookbackDays: 90,
  /** A candidate needs its first bar at least this many days before the rebalance. */
  minHistoryDays: 90,
  rebalance: 'first day of each calendar quarter, 00:00 UTC (Jan 1, Apr 1, Jul 1, Oct 1)',
  quoteVolume:
    'Σ (daily base volume × daily close) over the bars that closed in the 90 days before the rebalance',
  /**
   * A stored series is split into separate listings ("segments") wherever more than this many
   * milliseconds pass without a bar (the data-quality gate's longest allowed gap, 3 days). A
   * resumed listing is a new segment: it needs its own 90 days of history to be eligible, its
   * indicators start fresh, and a position open when a segment ends is handled like a delisting.
   * Why: Binance reuses tickers (LUNAUSDT is Terra Classic until 2022-05-13 and Terra 2.0 from
   * 2022-05-31) and resumes long-halted pairs (FTTUSDT, 2022-11 → 2023-09).
   */
  segmentGapMs: 3 * DAY_MS,
  /**
   * At the rebalance a segment must still be trading: its last bar closed before the rebalance
   * must be no more than `segmentGapMs` old (a pair that stopped trading cannot be bought; this is
   * known at the rebalance time, so it is point-in-time).
   */
  aliveWithinMs: 3 * DAY_MS,
  ranking: 'descending quote volume; ties broken by symbol (code-unit order)',
  membership:
    'members may open new entries during the quarter; the gate checks membership at the signal bar close (= when the resulting order can first fill); open positions are always managed',
} as const

const SYMBOL = /^[A-Z0-9]{2,30}$/

export type ExclusionReason =
  | 'not-usdt'
  | 'unsupported-symbol'
  | 'stablecoin-or-fiat'
  | 'leveraged-token'
  | 'wrapped-pegged-commodity'
  | 'tokenized-equity'

export interface CandidateDecision {
  symbol: string
  base: string
  excluded: ExclusionReason | null
}

/**
 * Classify every archive symbol. `symbols` is the full archive listing (any quote asset); bases
 * of other *USDT symbols are used to recognise leveraged tokens.
 */
export function classifyCandidates(symbols: readonly string[]): CandidateDecision[] {
  const usdt = symbols.filter((s) => s.endsWith(QUOTE_ASSET) && s.length > QUOTE_ASSET.length)
  const bases = new Set(usdt.map((s) => s.slice(0, -QUOTE_ASSET.length)))
  const stable = new Set<string>(UNIVERSE_EXCLUSIONS.stablecoinsAndFiat)
  const wrapped = new Set<string>(UNIVERSE_EXCLUSIONS.wrappedPeggedCommodity)
  const equities = new Set<string>(UNIVERSE_EXCLUSIONS.tokenizedEquities)
  const out: CandidateDecision[] = []
  for (const symbol of [...new Set(symbols)].sort()) {
    if (!(symbol.endsWith(QUOTE_ASSET) && symbol.length > QUOTE_ASSET.length)) {
      out.push({ symbol, base: symbol, excluded: 'not-usdt' })
      continue
    }
    const base = symbol.slice(0, -QUOTE_ASSET.length)
    let excluded: ExclusionReason | null = null
    if (!SYMBOL.test(symbol)) excluded = 'unsupported-symbol'
    else if (stable.has(base)) excluded = 'stablecoin-or-fiat'
    else if (isLeveragedToken(base, bases)) excluded = 'leveraged-token'
    else if (wrapped.has(base)) excluded = 'wrapped-pegged-commodity'
    else if (equities.has(base)) excluded = 'tokenized-equity'
    out.push({ symbol, base, excluded })
  }
  return out
}

export function isLeveragedToken(base: string, listedBases: ReadonlySet<string>): boolean {
  for (const suffix of UNIVERSE_EXCLUSIONS.leveragedTokenSuffixes) {
    if (!base.endsWith(suffix)) continue
    const underlying = base.slice(0, -suffix.length)
    if (underlying === '' || listedBases.has(underlying)) return true
  }
  return false
}

/** The *USDT symbols that are universe candidates (exclusions applied). */
export function candidateSymbols(symbols: readonly string[]): string[] {
  return classifyCandidates(symbols)
    .filter((d) => d.excluded === null)
    .map((d) => d.symbol)
}
