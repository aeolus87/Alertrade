import { useState } from 'react'
import { cryptoIconUrl } from '@/utils/crypto-icon'

type Props = {
  baseAsset: string
  size?: number
  className?: string
}

export function CryptoIcon({ baseAsset, size = 28, className = '' }: Props) {
  const [failed, setFailed] = useState(false)
  const initials = baseAsset.slice(0, 2).toUpperCase()

  if (failed) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-neutral-800 text-[10px] font-semibold text-neutral-400 ${className}`}
        style={{ width: size, height: size }}
        aria-hidden
      >
        {initials}
      </span>
    )
  }

  return (
    <img
      src={cryptoIconUrl(baseAsset)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={`shrink-0 rounded-full bg-neutral-900 ${className}`}
      onError={() => setFailed(true)}
    />
  )
}
