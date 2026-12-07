/**
 * A few minutes of cache is enough to absorb a mood-toggle or a dragged pin
 * without spending another Places or ORS request on the same coordinates.
 *
 * Deliberately not KV: the free plan's 1,000 daily writes belong to the live
 * plan, so searches cache in Cloudflare's Cache API instead (free, per data
 * centre). Local dev and tests fall back to a module-level map.
 */
const memory = new Map<string, { body: string; expiresAt: number }>()

/** Keeps a long-running isolate from growing its copy without bound. */
const MAX_MEMORY_ENTRIES = 200

const edgeCache = (): Cache | null => {
  if (typeof caches === 'undefined') return null
  const cache = (caches as CacheStorage & { default?: Cache }).default
  return cache ?? null
}

/** A synthetic URL on the site's own origin, so Cloudflare will key on it. */
const cacheRequest = (url: string, key: string): Request =>
  new Request(`${new URL(url).origin}/__cache/${key}`)

/** Deterministic 32-bit hash, so a long search stays a short cache URL. */
export function hashKey(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

export async function cacheGet<T>(url: string, key: string): Promise<T | null> {
  const cache = edgeCache()
  if (cache) {
    try {
      const hit = await cache.match(cacheRequest(url, key))
      if (hit) return (await hit.json()) as T
    } catch {
      // Fall through to the in-memory copy.
    }
  }

  const entry = memory.get(key)
  if (!entry || entry.expiresAt <= Date.now()) {
    memory.delete(key)
    return null
  }

  try {
    return JSON.parse(entry.body) as T
  } catch {
    return null
  }
}

export async function cachePut(
  url: string,
  key: string,
  value: unknown,
  ttlSeconds: number,
): Promise<void> {
  const body = JSON.stringify(value)

  if (memory.size >= MAX_MEMORY_ENTRIES) memory.clear()
  memory.set(key, { body, expiresAt: Date.now() + ttlSeconds * 1000 })

  const cache = edgeCache()
  if (!cache) return

  try {
    await cache.put(
      cacheRequest(url, key),
      new Response(body, {
        headers: {
          'content-type': 'application/json',
          'cache-control': `max-age=${Math.max(60, Math.round(ttlSeconds))}`,
        },
      }),
    )
  } catch {
    // A cache write failure must never fail the search.
  }
}

/** Test helper: forget every cached response. */
export function resetCache(): void {
  memory.clear()
}
