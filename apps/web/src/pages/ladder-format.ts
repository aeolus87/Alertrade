import { formatPrice } from '@/utils/format'

export function fmtAdaptive(n: number): string {
  if (!Number.isFinite(n)) return '—'
  const abs = Math.abs(n)
  let maxDigits = 2
  if (abs > 0 && abs < 0.0001) maxDigits = 8
  else if (abs < 0.01) maxDigits = 6
  else if (abs < 1) maxDigits = 4
  else if (abs >= 1000) maxDigits = 0
  return abs.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: maxDigits })
}

export function fmtUsd(n: number): string {
  if (!Number.isFinite(n)) return '—'
  const sign = n >= 0 ? '' : '-'
  return `${sign}$${fmtAdaptive(Math.abs(n))}`
}

export function fmtLadderPrice(n: number): string {
  if (!Number.isFinite(n)) return '—'
  return formatPrice(n)
}

export function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '—'
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
