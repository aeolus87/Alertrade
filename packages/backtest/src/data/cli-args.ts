/** Argument helpers shared by the data CLI commands (download, check-data). */
import type { Exchange, Interval } from '../types.js'
import { canonicalSymbol } from './source.js'
import { parseExchange } from './sources.js'
import { parseInterval } from './time.js'

/** 'a, b,,c' → ['a', 'b', 'c']; also accepts space-separated lists. */
export function splitList(value: string | undefined): string[] {
  if (!value) return []
  return value
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)]
}

export function parseSymbols(value: string | undefined): string[] {
  return unique(splitList(value).map(canonicalSymbol))
}

export function parseIntervals(value: string | undefined): Interval[] {
  return unique(splitList(value).map(parseInterval))
}

export function parseExchanges(value: string | undefined): Exchange[] {
  return unique(splitList(value).map(parseExchange))
}
