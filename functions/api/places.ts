import { MOOD_TYPES, type MoodType, type Venue } from '../../src/types'
import { mockVenuesFor } from '../../src/lib/mock'
import { cacheGet, cachePut } from '../_lib/cache'
import {
  clampNumber,
  isFiniteNumber,
  isMockMode,
  json,
  type PagesFunction,
} from '../_lib/http'
import { checkRate, clientIp } from '../_lib/limits'

const ENDPOINT = 'https://places.googleapis.com/v1/places:searchNearby'

/** Strict mask from the spec: only the fields the ranking engine reads. */
export const PLACES_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.rating',
  'places.userRatingCount',
  'places.currentOpeningHours.openNow',
  'places.regularOpeningHours.periods',
  'places.googleMapsUri',
  'places.primaryType',
  'places.priceLevel',
  'places.servesVegetarianFood',
].join(',')

/**
 * Nearby search matches a place when *any* of its types is requested, so a hotel
 * with a restaurant inside or a mall with a cafe comes back too. Keep only
 * venues whose primary type actually belongs to the mood.
 */
const MOOD_PRIMARY_TYPES: Record<MoodType, string[]> = {
  CHILL: [
    'park',
    'cafe',
    'coffee_shop',
    'botanical_garden',
    'book_store',
    'library',
    'tea_house',
    'dessert_shop',
    'ice_cream_shop',
  ],
  DRINKS: [
    'bar',
    'pub',
    'brewpub',
    'brewery',
    'night_club',
    'wine_bar',
    'cocktail_bar',
    'sports_bar',
    'beer_garden',
  ],
  FUN: [
    'bowling_alley',
    'amusement_center',
    'video_arcade',
    'amusement_park',
    'indoor_playground',
    'adventure_sports_center',
    'sports_activity_location',
    'movie_theater',
    'karaoke',
    'zoo',
    'aquarium',
    'water_park',
    'miniature_golf_course',
    'go_karting',
  ],
  FOOD: [
    'restaurant',
    'bakery',
    'cafe',
    'coffee_shop',
    'ice_cream_shop',
    'dessert_shop',
    'meal_takeaway',
    'meal_delivery',
    'sandwich_shop',
    'food_court',
    'tea_house',
    'juice_shop',
  ],
}

/** Exported for tests: does this place really belong to the chosen mood? */
export function isMoodRelevant(mood: MoodType, primaryType?: string): boolean {
  if (!primaryType) return true
  if (mood === 'FOOD' && primaryType.endsWith('_restaurant')) return true
  if (mood === 'DRINKS' && primaryType.endsWith('_bar')) return true
  return MOOD_PRIMARY_TYPES[mood].includes(primaryType)
}

interface GooglePeriod {
  open?: { day?: number; hour?: number; minute?: number }
  close?: { day?: number; hour?: number; minute?: number }
}

interface GooglePlace {
  id?: string
  displayName?: { text?: string }
  formattedAddress?: string
  location?: { latitude?: number; longitude?: number }
  rating?: number
  userRatingCount?: number
  currentOpeningHours?: { openNow?: boolean }
  regularOpeningHours?: { periods?: GooglePeriod[] }
  googleMapsUri?: string
  primaryType?: string
  priceLevel?: string
  servesVegetarianFood?: boolean
}

/** Google's price enum → 0–4, or undefined when the place has no data. */
export const PRICE_LEVELS: Record<string, number> = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
}

type Period = NonNullable<NonNullable<Venue['regularOpeningHours']>['periods']>[number]

const toPeriod = (period: GooglePeriod): Period | null => {
  if (!period.open) return null
  const point = (value: { day?: number; hour?: number; minute?: number }) => ({
    day: value.day ?? 0,
    hour: value.hour ?? 0,
    minute: value.minute ?? 0,
  })
  return {
    open: point(period.open),
    ...(period.close ? { close: point(period.close) } : {}),
  }
}

/** Google Places (New) `Place` → the app's `Venue`. Exported for tests. */
export function parsePlacesResponse(data: unknown): Venue[] {
  const places = (data as { places?: GooglePlace[] } | null)?.places ?? []

  return places.flatMap((place, index): Venue[] => {
    const lat = place.location?.latitude
    const lng = place.location?.longitude
    if (!isFiniteNumber(lat) || !isFiniteNumber(lng)) return []

    const periods = (place.regularOpeningHours?.periods ?? [])
      .map(toPeriod)
      .filter((period): period is Period => period !== null)

    return [
      {
        id: place.id ?? `place-${index}`,
        name: place.displayName?.text ?? 'Unnamed place',
        address: place.formattedAddress ?? '',
        lat,
        lng,
        rating: place.rating ?? 0,
        userRatingCount: place.userRatingCount ?? 0,
        openNow: place.currentOpeningHours?.openNow,
        regularOpeningHours: periods.length > 0 ? { periods } : undefined,
        googleMapsUri:
          place.googleMapsUri ??
          `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
        primaryType: place.primaryType,
        ...(place.priceLevel && place.priceLevel in PRICE_LEVELS
          ? { priceLevel: PRICE_LEVELS[place.priceLevel] }
          : {}),
        ...(typeof place.servesVegetarianFood === 'boolean'
          ? { servesVegetarianFood: place.servesVegetarianFood }
          : {}),
      },
    ]
  })
}

export const onRequest: PagesFunction = async ({ request, env }) => {
  if (request.method !== 'GET') return json({ error: 'Use GET.' }, 405)

  const params = new URL(request.url).searchParams
  const lat = Number(params.get('lat'))
  const lng = Number(params.get('lng'))
  const mood = (params.get('mood') ?? 'CHILL').toUpperCase() as MoodType
  const radiusKm = clampNumber(Number(params.get('radiusKm') ?? 3), 0.5, 10)

  if (
    !isFiniteNumber(lat) ||
    !isFiniteNumber(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return json({ error: 'lat and lng must be valid coordinates.' }, 400)
  }
  if (!(mood in MOOD_TYPES)) {
    return json({ error: `Unknown mood "${mood}".` }, 400)
  }

  const rate = checkRate(`places:${clientIp(request)}`, {
    limit: 120,
    windowSeconds: 3600,
  })
  if (!rate.allowed) {
    return json(
      { error: 'Too many searches from this device. Try again in a few minutes.' },
      429,
    )
  }

  const apiKey = env.GOOGLE_PLACES_API_KEY
  if (isMockMode(env, Boolean(apiKey))) {
    return json({
      venues: mockVenuesFor({ lat, lng }, radiusKm, mood),
      source: 'mock',
    })
  }

  // Same zone + mood within a few minutes is the same search: reuse it.
  const cacheKey = `places:v1:${lat.toFixed(3)}:${lng.toFixed(3)}:${radiusKm.toFixed(2)}:${mood}`
  const cached = await cacheGet<Venue[]>(request.url, cacheKey)
  if (cached) return json({ venues: cached, source: 'cache' })

  let response: Response
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Goog-Api-Key': apiKey as string,
        'X-Goog-FieldMask': PLACES_FIELD_MASK,
      },
      body: JSON.stringify({
        includedTypes: MOOD_TYPES[mood],
        maxResultCount: 20,
        rankPreference: 'POPULARITY',
        locationRestriction: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius: Math.round(radiusKm * 1000),
          },
        },
      }),
    })
  } catch {
    return json({ error: 'Could not reach Google Places.' }, 502)
  }

  if (!response.ok) {
    return json(
      {
        error: `Google Places rejected the request (${response.status}).`,
        detail: (await response.text().catch(() => '')).slice(0, 300),
      },
      502,
    )
  }

  const parsed = parsePlacesResponse(await response.json())
  const relevant = parsed.filter((venue) => isMoodRelevant(mood, venue.primaryType))
  const venues = relevant.length > 0 ? relevant : parsed

  await cachePut(request.url, cacheKey, venues, 300)

  // Never let a strict filter empty the list — fall back to what Google sent.
  return json({ venues, source: 'google' })
}
