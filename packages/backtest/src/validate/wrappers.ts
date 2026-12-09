/** Strategy and config variants used by the robustness gates. */
import type { EngineConfig, Side, Strategy } from '../types.js'

/**
 * The same strategy with signals of the other side dropped (direction ablation). Same id, params
 * and memo, so indicator series and every long (or short) decision are unchanged.
 */
export function onlySide(strategy: Strategy, side: Side): Strategy {
  return {
    ...strategy,
    sides: [side],
    onBar(ctx) {
      const signal = strategy.onBar(ctx)
      return signal !== null && signal.side === side ? signal : null
    },
  }
}

/** Fees (taker and maker) and both slippages multiplied by `factor`. */
export function scaleCosts(config: EngineConfig, factor: number): EngineConfig {
  return {
    risk: { ...config.risk },
    costs: {
      takerFeePct: config.costs.takerFeePct * factor,
      makerFeePct: config.costs.makerFeePct * factor,
      slippageBps: config.costs.slippageBps * factor,
      stopSlippageBps: config.costs.stopSlippageBps * factor,
    },
  }
}
