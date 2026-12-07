import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetCache } from '../_lib/cache'
import type { Env, PagesFunction } from '../_lib/http'
import { resetRateLimits } from '../_lib/limits'
import { onRequest as places, PLACES_FIELD_MASK } from './places'
import { onRequest as matrix } from './matrix'

const call = (handler: PagesFunction, request: Request, env: Env = {}) =>
  handler({ request, env, params: {} })

const placesRequest = (overrides: Record<string, string> = {}) => {
  const url = new URL('https://vennspot.test/api/places')
  const params = {
    lat: '12.9716',
    lng: '77.5946',
    radiusKm: '4',
    mood: 'CHILL',
    ...overrides,
  }
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  return new Request(url)
}

const matrixRequest = (body: unknown) =>
  new Request('https://vennspot.test/api/matrix', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const group = {
  participants: [
    { id: 'a', lat: 12.9784, lng: 77.6408, profile: 'driving-car' },
    { id: 'b', lat: 12.9121, lng: 77.6446, profile: 'foot-walking' },
  ],
  venues: [
    { id: 'v1', lat: 12.95, lng: 77.62 },
    { id: 'v2', lat: 12.93, lng: 77.6 },
  ],
}

afterEach(() => {
  vi.unstubAllGlobals()
  resetCache()
  resetRateLimits()
})

describe('/api/places', () => {
  it('serves sample venues when no key is configured', async () => {
    const response = await call(places, placesRequest())
    const body = (await response.json()) as { venues: Array<Record<string, unknown>>; source: string }

    expect(response.status).toBe(200)
    expect(body.source).toBe('mock')
    expect(body.venues.length).toBeGreaterThan(0)
    for (const venue of body.venues) {
      expect(typeof venue.id).toBe('string')
      expect(typeof venue.lat).toBe('number')
      expect(typeof venue.lng).toBe('number')
    }
  })

  it('rejects bad coordinates and unknown moods', async () => {
    expect((await call(places, placesRequest({ lat: 'nope' }))).status).toBe(400)
    expect((await call(places, placesRequest({ mood: 'NIGHTMARE' }))).status).toBe(400)
  })

  it('maps a Google Places response and sends the strict field mask', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            places: [
              {
                id: 'ChIJ123',
                displayName: { text: 'Third Wave Coffee' },
                formattedAddress: 'Indiranagar, Bengaluru',
                location: { latitude: 12.9718, longitude: 77.6412 },
                rating: 4.3,
                userRatingCount: 4210,
                currentOpeningHours: { openNow: true },
                regularOpeningHours: {
                  periods: [
                    { open: { day: 1, hour: 7, minute: 0 }, close: { day: 1, hour: 23, minute: 0 } },
                  ],
                },
                googleMapsUri: 'https://maps.google.com/?cid=1',
                primaryType: 'cafe',
              },
              { id: 'no-location', displayName: { text: 'Dropped' } },
            ],
          }),
          { status: 200 },
        ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const response = await call(places, placesRequest(), { GOOGLE_PLACES_API_KEY: 'key-1' })
    const body = (await response.json()) as {
      venues: Array<{ name: string; lat: number; regularOpeningHours?: { periods: unknown[] } }>
      source: string
    }

    expect(body.source).toBe('google')
    expect(body.venues).toHaveLength(1)
    expect(body.venues[0].name).toBe('Third Wave Coffee')
    expect(body.venues[0].lat).toBeCloseTo(12.9718)
    expect(body.venues[0].regularOpeningHours?.periods).toHaveLength(1)

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const headers = new Headers(init.headers)
    expect(headers.get('X-Goog-Api-Key')).toBe('key-1')
    expect(headers.get('X-Goog-FieldMask')).toBe(PLACES_FIELD_MASK)
    expect(JSON.parse(String(init.body))).toMatchObject({
      includedTypes: ['park', 'cafe', 'botanical_garden', 'book_store'],
      maxResultCount: 20,
      rankPreference: 'POPULARITY',
    })
  })

  it('drops places Google matched through a secondary type', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              places: [
                {
                  id: 'hotel-1',
                  displayName: { text: 'The Leela Palace' },
                  location: { latitude: 12.96, longitude: 77.64 },
                  rating: 4.6,
                  userRatingCount: 37000,
                  primaryType: 'hotel',
                },
                {
                  id: 'resto-1',
                  displayName: { text: 'Meghana Foods' },
                  location: { latitude: 12.95, longitude: 77.6 },
                  rating: 4.3,
                  userRatingCount: 22000,
                  primaryType: 'south_indian_restaurant',
                },
              ],
            }),
            { status: 200 },
          ),
      ),
    )

    const response = await call(places, placesRequest({ mood: 'FOOD' }), {
      GOOGLE_PLACES_API_KEY: 'key-1',
    })
    const body = (await response.json()) as { venues: Array<{ name: string }>; source: string }

    expect(body.source).toBe('google')
    expect(body.venues.map((venue) => venue.name)).toEqual(['Meghana Foods'])
  })

  it('reports an upstream failure as 502', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 403 })))
    const response = await call(places, placesRequest(), { GOOGLE_PLACES_API_KEY: 'bad' })
    expect(response.status).toBe(502)
    expect(((await response.json()) as { error: string }).error).toContain('Google Places')
  })

  it('serves a repeated search from cache without calling Google again', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            places: [
              {
                id: 'cache-1',
                displayName: { text: 'Dyu Art Cafe' },
                location: { latitude: 12.9337, longitude: 77.6245 },
                rating: 4.4,
                userRatingCount: 3600,
                primaryType: 'cafe',
                priceLevel: 'PRICE_LEVEL_MODERATE',
                servesVegetarianFood: true,
              },
            ],
          }),
          { status: 200 },
        ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const env = { GOOGLE_PLACES_API_KEY: 'key-1' }
    const first = await call(places, placesRequest(), env)
    const second = await call(places, placesRequest(), env)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(((await second.json()) as { source: string }).source).toBe('cache')
    const venue = ((await first.json()) as {
      venues: Array<{ priceLevel?: number; servesVegetarianFood?: boolean }>
    }).venues[0]
    expect(venue.priceLevel).toBe(2)
    expect(venue.servesVegetarianFood).toBe(true)
  })
})

describe('/api/matrix', () => {
  it('serves straight-line times in mock mode', async () => {
    const response = await call(matrix, matrixRequest(group))
    const body = (await response.json()) as {
      travelTimes: Record<string, Record<string, number>>
      source: string
    }

    expect(body.source).toBe('mock')
    expect(Object.keys(body.travelTimes)).toEqual(['v1', 'v2'])
    expect(body.travelTimes.v1.a).toBeGreaterThan(0)
    expect(body.travelTimes.v2.b).toBeGreaterThan(body.travelTimes.v1.b)
  })

  it('makes one ORS call per transport mode and maps durations', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      const durations = url.endsWith('driving-car') ? [[120, 240]] : [[600, null]]
      return new Response(JSON.stringify({ durations }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const response = await call(matrix, matrixRequest(group), { ORS_API_KEY: 'ors-1' })
    const body = (await response.json()) as {
      travelTimes: Record<string, Record<string, number>>
      source: string
      estimated: string[]
    }

    expect(response.status).toBe(200)
    expect(body.source).toBe('ors')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(body.travelTimes.v1).toEqual({ a: 120, b: 600 })
    expect(body.travelTimes.v2.a).toBe(240)
    // A null leg is filled with a labelled estimate instead of a hole.
    expect(body.travelTimes.v2.b).toBeGreaterThan(0)
    expect(body.estimated).toEqual(['foot-walking'])

    const [drivingUrl, drivingInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(drivingUrl).toBe(
      'https://api.heigit.org/openrouteservice/v2/matrix/driving-car',
    )
    expect(new Headers(drivingInit.headers).get('authorization')).toBe('ors-1')
    expect(JSON.parse(String(drivingInit.body))).toEqual({
      locations: [
        [77.6408, 12.9784],
        [77.62, 12.95],
        [77.6, 12.93],
      ],
      sources: [0],
      destinations: [1, 2],
      metrics: ['duration'],
      units: 'm',
    })
  })

  it('rejects malformed payloads', async () => {
    expect((await call(matrix, matrixRequest({ participants: [], venues: [] }))).status).toBe(400)
    expect(
      (
        await call(
          matrix,
          matrixRequest({ participants: [{ id: 'a', lat: 1, lng: 1, profile: 'teleport' }], venues: group.venues }),
        )
      ).status,
    ).toBe(400)
  })

  it('falls back to labelled estimates instead of failing when ORS is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('quota', { status: 429 })))
    const response = await call(matrix, matrixRequest(group), { ORS_API_KEY: 'spent' })

    const body = (await response.json()) as {
      travelTimes: Record<string, Record<string, number>>
      source: string
      estimated: string[]
    }

    // A routing outage must not blank the app.
    expect(response.status).toBe(200)
    expect(body.source).toBe('estimate')
    expect([...body.estimated].sort()).toEqual(['driving-car', 'foot-walking'])
    expect(body.travelTimes.v1.a).toBeGreaterThan(0)
  })

  it('estimates metro trips without calling ORS', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const response = await call(
      matrix,
      matrixRequest({
        participants: [{ id: 'm', lat: 12.9352, lng: 77.6245, profile: 'transit' }],
        venues: [{ id: 'w', lat: 12.9698, lng: 77.7499 }],
      }),
      { ORS_API_KEY: 'ors-1' },
    )
    const body = (await response.json()) as {
      travelTimes: Record<string, Record<string, number>>
      source: string
      estimated: string[]
    }

    expect(response.status).toBe(200)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(body.travelTimes.w.m).toBeGreaterThan(10 * 60)
    // Metro is always an estimate, so the client can label it.
    expect(body.estimated).toEqual(['transit'])
  })
})

describe('quota guards', () => {
  it('never reads or writes the shared plan KV for search traffic', async () => {
    const get = vi.fn(async () => null)
    const put = vi.fn(async () => {})
    const kv = { get, put }
    const env = { GROUPS: kv, POLLS: kv, GOOGLE_PLACES_API_KEY: 'key-1', ORS_API_KEY: 'ors-1' }

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (input: RequestInfo | URL) =>
          new Response(
            String(input).includes('places') ? JSON.stringify({ places: [] }) : JSON.stringify({ durations: [[600]] }),
            { status: 200 },
          ),
      ),
    )

    await call(places, placesRequest(), env)
    await call(matrix, matrixRequest(group), env)

    expect(get).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
  })
})
