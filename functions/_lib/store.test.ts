import { describe, expect, it } from 'vitest'
import type { D1DatabaseLike } from './http'
import { docStore } from './store'

/** Just enough of D1 to exercise the store, with a real row map behind it. */
function fakeD1() {
  const rows = new Map<string, { value: string; expires_at: number }>()

  const db = {
    prepare(query: string) {
      const statement = {
        values: [] as unknown[],
        bind(...values: unknown[]) {
          statement.values = values
          return statement
        },
        async first<T>() {
          const [key, now] = statement.values as [string, number]
          const row = rows.get(key)
          if (!row || row.expires_at <= now) return null
          return { value: row.value } as T
        },
        async run() {
          const [key, value, expiresAt] = statement.values as [string, string, number]
          rows.set(key, { value, expires_at: expiresAt })
          return {}
        },
      }
      // Keep the query text visible for the assertions below.
      return Object.assign(statement, { query })
    },
  }

  return { db: db as unknown as D1DatabaseLike, rows }
}

describe('docStore', () => {
  it('inserts and updates one row per key in D1', async () => {
    const { db, rows } = fakeD1()
    const store = docStore({ DB: db })

    expect(await store.get('group:d1a')).toBeNull()

    await store.put('group:d1a', '{"title":"first"}', 600)
    expect(await store.get('group:d1a')).toBe('{"title":"first"}')

    await store.put('group:d1a', '{"title":"renamed"}', 600)
    expect(await store.get('group:d1a')).toBe('{"title":"renamed"}')
    expect(rows.size).toBe(1)
  })

  it('treats an expired row as missing', async () => {
    const { db, rows } = fakeD1()
    const store = docStore({ DB: db })

    await store.put('group:old', '{"a":1}', -1)
    expect(rows.has('group:old')).toBe(true)
    expect(await store.get('group:old')).toBeNull()
  })

  it('uses D1 before the legacy KV namespace', async () => {
    const { db, rows } = fakeD1()
    let kvReads = 0
    const store = docStore({
      DB: db,
      POLLS: {
        async get() {
          kvReads += 1
          return 'from-kv'
        },
        async put() {
          kvReads += 100
        },
      },
    })

    await store.put('poll:pref', 'from-db', 600)
    expect(await store.get('poll:pref')).toBe('from-db')
    expect(kvReads).toBe(0)
    expect(rows.get('poll:pref')?.value).toBe('from-db')
  })

  it('falls back to KV when no database is bound, and to memory with neither', async () => {
    const kvs = new Map<string, string>()
    const kvStore = docStore({
      POLLS: {
        async get(key) {
          return kvs.get(key) ?? null
        },
        async put(key, value) {
          kvs.set(key, value)
        },
      },
    })
    await kvStore.put('group:kv', 'kv-value', 600)
    expect(kvs.get('group:kv')).toBe('kv-value')

    const memory1 = docStore({})
    await memory1.put('group:mem', 'mem-value', 600)
    expect(await memory1.get('group:mem')).toBe('mem-value')
  })
})
