/**
 * Per-isolate fixed-window counter.
 *
 * Deliberately in memory. KV is the live plan's storage, and on the Workers
 * free plan every KV write counts against the same 1,000/day allowance, so a
 * search must never spend one. This stops a runaway tab or a hot loop on the
 * isolate answering the request; keeping Google/ORS calls down is the cache's
 * job, not this counter's.
 */
export interface RateRule {
  /** Requests allowed per window. */
  limit: number
  windowSeconds: number
}

export interface RateResult {
  allowed: boolean
  /** Seconds until the window resets. */
  retryAfter: number
}

const memory = new Map<string, { count: number; expiresAt: number }>()

/** Keeps a long-running isolate from collecting expired buckets. */
const MAX_ENTRIES = 512

/** Cloudflare sets these; local dev and tests fall back to one shared bucket. */
export function clientIp(request: Request): string {
  const direct = request.headers.get('cf-connecting-ip')
  if (direct) return direct.trim()

  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()

  return 'local'
}

export function checkRate(
  bucket: string,
  rule: RateRule,
  now: number = Date.now(),
): RateResult {
  const windowMs = rule.windowSeconds * 1000
  const windowKey = Math.floor(now / windowMs)
  const key = `rate:${bucket}:${windowKey}`
  const expiresAt = (windowKey + 1) * windowMs
  const retryAfter = Math.max(1, Math.ceil((expiresAt - now) / 1000))

  const entry = memory.get(key)
  if (!entry || entry.expiresAt <= now) {
    if (memory.size >= MAX_ENTRIES) sweep(now)
    memory.set(key, { count: 1, expiresAt })
    return { allowed: true, retryAfter }
  }

  if (entry.count >= rule.limit) return { allowed: false, retryAfter }
  entry.count += 1
  return { allowed: true, retryAfter }
}

function sweep(now: number): void {
  for (const [key, entry] of memory) {
    if (entry.expiresAt <= now) memory.delete(key)
  }
}

/** Test helper: forget every counter. */
export function resetRateLimits(): void {
  memory.clear()
}
