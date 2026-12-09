/**
 * Minimal JSON-over-HTTP client for public market-data endpoints: polite per-source throttling,
 * exponential backoff on 429 / 5xx / network errors, and loud failures for everything else.
 */

export const USER_AGENT = 'alertrade-backtest'

export interface HttpClientOptions {
  /** Source name used in error messages, e.g. 'binance'. */
  name: string
  /** Minimum spacing between requests (default 200 ms = at most 5 req/s). */
  minIntervalMs?: number
  /** Retries after the first attempt for retryable failures (default 6). */
  maxRetries?: number
  /** First backoff delay; doubles per retry (default 500 ms). */
  baseDelayMs?: number
  /** Backoff cap (default 30 s). */
  maxDelayMs?: number
  /** Per-request timeout (default 30 s). */
  timeoutMs?: number
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
    readonly body: string,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    const cause = err.cause instanceof Error ? ` (${err.cause.message})` : ''
    return `${err.message}${cause}`
  }
  return String(err)
}

/** Retry-After as seconds or an HTTP date; returns ms or null. */
export function parseRetryAfter(value: string | null, now: number): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed) * 1000
  const at = Date.parse(trimmed)
  return Number.isNaN(at) ? null : Math.max(0, at - now)
}

export class HttpClient {
  readonly name: string
  /** Total HTTP attempts made, retries included. */
  requests = 0
  /** Attempts that failed and were retried. */
  retries = 0

  private readonly minIntervalMs: number
  private readonly maxRetries: number
  private readonly baseDelayMs: number
  private readonly maxDelayMs: number
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number
  private lastRequestAt = Number.NEGATIVE_INFINITY

  constructor(options: HttpClientOptions) {
    this.name = options.name
    this.minIntervalMs = options.minIntervalMs ?? 200
    this.maxRetries = options.maxRetries ?? 6
    this.baseDelayMs = options.baseDelayMs ?? 500
    this.maxDelayMs = options.maxDelayMs ?? 30_000
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
    this.sleep = options.sleep ?? defaultSleep
    this.now = options.now ?? Date.now
  }

  backoffMs(attempt: number): number {
    return Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** attempt)
  }

  /** Reserves the next request slot synchronously, so concurrent callers stay spaced too. */
  private async throttle(): Promise<void> {
    const now = this.now()
    const at = Math.max(now, this.lastRequestAt + this.minIntervalMs)
    this.lastRequestAt = at
    if (at > now) await this.sleep(at - now)
  }

  async getJson(url: string): Promise<unknown> {
    const text = await this.request(url, 'application/json', (res) => res.text())
    try {
      return JSON.parse(text)
    } catch (err) {
      throw new Error(`${this.name}: invalid JSON from ${url}: ${text.slice(0, 200)}`, {
        cause: err,
      })
    }
  }

  /** Body as text (e.g. an S3 XML listing or a .CHECKSUM file), with the same retry policy. */
  async getText(url: string, accept = '*/*'): Promise<string> {
    return this.request(url, accept, (res) => res.text())
  }

  /** Body as bytes (e.g. a .zip from data.binance.vision), with the same retry policy. */
  async getBytes(url: string, accept = '*/*'): Promise<Buffer> {
    return this.request(url, accept, async (res) => Buffer.from(await res.arrayBuffer()))
  }

  /**
   * One GET with throttling and retries: 429 / 5xx / network errors (including a failed body
   * read) back off and retry; any other non-2xx status throws an HttpError at once.
   */
  private async request<T>(
    url: string,
    accept: string,
    read: (res: Response) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      await this.throttle()
      this.requests++
      let status: number
      let body: T | null = null
      let errorText = ''
      let retryAfter: string | null
      try {
        const res = await this.fetchImpl(url, {
          headers: { 'User-Agent': USER_AGENT, Accept: accept },
          signal: AbortSignal.timeout(this.timeoutMs),
        })
        status = res.status
        retryAfter = res.headers.get('retry-after')
        if (status >= 200 && status < 300) body = await read(res)
        else errorText = await res.text()
      } catch (err) {
        if (attempt >= this.maxRetries) {
          throw new Error(
            `${this.name}: network error after ${attempt + 1} attempts for ${url}: ${errorMessage(err)}`,
            {
              cause: err,
            },
          )
        }
        this.retries++
        await this.sleep(this.backoffMs(attempt))
        continue
      }

      if (status >= 200 && status < 300) return body as T

      const retryable = status === 429 || status >= 500
      if (!retryable || attempt >= this.maxRetries) {
        const tries = retryable ? ` after ${attempt + 1} attempts` : ''
        throw new HttpError(
          `${this.name}: HTTP ${status}${tries} for ${url}: ${errorText.slice(0, 300)}`,
          status,
          url,
          errorText,
        )
      }
      this.retries++
      const hinted = parseRetryAfter(retryAfter, this.now()) ?? 0
      await this.sleep(Math.min(this.maxDelayMs * 4, Math.max(hinted, this.backoffMs(attempt))))
    }
  }
}
