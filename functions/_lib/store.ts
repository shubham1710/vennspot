import type { D1DatabaseLike, Env, KvNamespaceLike } from './http'

/** The two operations these Functions need from whichever store is bound. */
export interface DocStore {
  get(key: string): Promise<string | null>
  put(key: string, value: string, ttlSeconds: number): Promise<void>
}

/**
 * Local dev, unit tests and a project without any binding fall back to memory,
 * so the app is fully usable before a database exists.
 */
const memory = new Map<string, { value: string; expiresAt: number }>()

const memoryStore: DocStore = {
  async get(key) {
    const entry = memory.get(key)
    if (!entry) return null
    if (entry.expiresAt <= Date.now()) {
      memory.delete(key)
      return null
    }
    return entry.value
  },
  async put(key, value, ttlSeconds) {
    memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 })
  },
}

const kvStore = (kv: KvNamespaceLike): DocStore => ({
  get: (key) => kv.get(key),
  put: (key, value, ttlSeconds) => kv.put(key, value, { expirationTtl: ttlSeconds }),
})

/**
 * D1 is the shared database: one `docs` row per group or poll, keyed by
 * `group:<id>` / `poll:<id>`, so every device reads the same value and edits
 * survive anything that is not the seven-day expiry.
 */
const d1Store = (db: D1DatabaseLike): DocStore => ({
  async get(key) {
    const row = await db
      .prepare('SELECT value FROM docs WHERE key = ? AND expires_at > ?')
      .bind(key, Date.now())
      .first<{ value: string }>()
    return row?.value ?? null
  },
  async put(key, value, ttlSeconds) {
    await db
      .prepare(
        `INSERT INTO docs (key, value, expires_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           expires_at = excluded.expires_at`,
      )
      .bind(key, value, Date.now() + ttlSeconds * 1000)
      .run()
  },
})

/** D1 first, then the old KV namespace, then memory for dev and tests. */
export function docStore(env: Env): DocStore {
  if (env.DB) return d1Store(env.DB)
  const kv = env.GROUPS ?? env.POLLS
  return kv ? kvStore(kv) : memoryStore
}
