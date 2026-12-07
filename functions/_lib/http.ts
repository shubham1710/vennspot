/**
 * The slice of the Cloudflare Pages Functions contract these proxies use, so
 * the code type-checks without pulling in @cloudflare/workers-types.
 */
/** The write/read slice of Cloudflare KV these Functions use. */
export interface KvNamespaceLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

/** The slice of D1 these Functions use. */
export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike
  first<T = unknown>(column?: string): Promise<T | null>
  run(): Promise<unknown>
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike
}

export interface Env {
  GOOGLE_PLACES_API_KEY?: string
  ORS_API_KEY?: string
  MOCK_MODE?: string
  /** The real database: every group and poll is one row. Free plan, no login. */
  DB?: D1DatabaseLike
  /** Legacy KV namespaces, still read when DB is not bound. */
  POLLS?: KvNamespaceLike
  GROUPS?: KvNamespaceLike
}

export interface PagesContext<E = Env> {
  request: Request
  env: E
  params?: Record<string, string | string[]>
}

export type PagesFunction<E = Env> = (
  context: PagesContext<E>,
) => Promise<Response> | Response

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })

/**
 * Proxies serve the same sample data the browser uses until a real API key is
 * configured, so local development never needs one. MOCK_MODE=true forces it.
 */
export function isMockMode(env: Env, hasKey: boolean): boolean {
  if ((env.MOCK_MODE ?? '').toLowerCase() === 'true') return true
  return !hasKey
}

export const clampNumber = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
