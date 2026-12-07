import { beforeEach, describe, expect, it } from 'vitest'
import { checkRate, resetRateLimits } from './limits'

const rule = { limit: 2, windowSeconds: 60 }

beforeEach(() => resetRateLimits())

describe('checkRate', () => {
  it('allows the limit, then blocks until the next window', () => {
    expect(checkRate('ip-1', rule, 1_000).allowed).toBe(true)
    expect(checkRate('ip-1', rule, 1_001).allowed).toBe(true)

    const blocked = checkRate('ip-1', rule, 1_002)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfter).toBeGreaterThan(0)

    // The next minute is a fresh counter.
    expect(checkRate('ip-1', rule, 61_000).allowed).toBe(true)
  })

  it('counts each bucket separately', () => {
    expect(checkRate('places:ip-1', rule, 1_000).allowed).toBe(true)
    expect(checkRate('matrix:ip-1', rule, 1_000).allowed).toBe(true)
    expect(checkRate('places:ip-1', rule, 1_000).allowed).toBe(true)
    expect(checkRate('places:ip-1', rule, 1_000).allowed).toBe(false)
  })
})
