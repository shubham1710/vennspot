import { MOOD_TYPES, type MoodType, type TravelProfile, type Venue } from '../types'
import { haversineMeters, PROFILE_SPEEDS_KMH } from './geo'

/**
 * Deterministic pseudo-random noise so the mock matrix is stable between
 * renders but not a perfect circle of identical times.
 */
function seededNoise(key: string): number {
  let hash = 5381
  for (let i = 0; i < key.length; i += 1) {
    hash = ((hash << 5) + hash + key.charCodeAt(i)) | 0
  }
  const unit = Math.abs(hash % 1000) / 1000
  return unit
}

function weekPeriods(openHour: number, closeHour: number) {
  return {
    periods: Array.from({ length: 7 }, (_, day) => ({
      open: { day, hour: openHour, minute: 0 },
      close: { day, hour: closeHour, minute: 0 },
    })),
  }
}

function mapsUri(lat: number, lng: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}

interface Seed {
  id: string
  name: string
  area: string
  lat: number
  lng: number
  rating: number
  reviews: number
  type: string
  open: number
  close: number
}

const SEEDS: Seed[] = [
  // Chill
  { id: 'cubbon-park', name: 'Cubbon Park', area: 'Kasturba Road', lat: 12.9763, lng: 77.5929, rating: 4.6, reviews: 45000, type: 'park', open: 6, close: 20 },
  { id: 'lalbagh', name: 'Lalbagh Botanical Garden', area: 'Mavalli', lat: 12.9507, lng: 77.5855, rating: 4.5, reviews: 38000, type: 'botanical_garden', open: 6, close: 19 },
  { id: 'blossom-book-house', name: 'Blossom Book House', area: 'Church Street', lat: 12.9754, lng: 77.602, rating: 4.5, reviews: 2100, type: 'book_store', open: 10, close: 21 },
  { id: 'third-wave-indiranagar', name: 'Third Wave Coffee', area: 'Indiranagar', lat: 12.9718, lng: 77.6412, rating: 4.3, reviews: 4210, type: 'cafe', open: 7, close: 23 },
  { id: 'dyu-art-cafe', name: 'Dyu Art Cafe', area: 'Koramangala', lat: 12.9337, lng: 77.6245, rating: 4.4, reviews: 3600, type: 'cafe', open: 9, close: 22 },
  { id: 'third-wave-hsr', name: 'Third Wave Coffee', area: 'HSR Layout', lat: 12.9116, lng: 77.6389, rating: 4.2, reviews: 2800, type: 'cafe', open: 7, close: 23 },
  { id: 'araku-coffee', name: 'Araku Coffee', area: 'Indiranagar', lat: 12.972, lng: 77.641, rating: 4.4, reviews: 1500, type: 'cafe', open: 8, close: 23 },

  // Drinks
  { id: 'toit', name: 'Toit Brewpub', area: 'Indiranagar', lat: 12.9783, lng: 77.637, rating: 4.4, reviews: 9840, type: 'bar', open: 12, close: 23 },
  { id: 'pecos', name: 'Pecos Classic Rock Bar', area: 'Brigade Road', lat: 12.975, lng: 77.603, rating: 4.3, reviews: 5200, type: 'bar', open: 11, close: 23 },
  { id: 'amoeba', name: 'Amoeba Sports Bar', area: 'Church Street', lat: 12.9748, lng: 77.604, rating: 4.2, reviews: 5600, type: 'bar', open: 12, close: 23 },
  { id: 'koramangala-social', name: 'Koramangala Social', area: '7th Block, Koramangala', lat: 12.9345, lng: 77.6244, rating: 4.2, reviews: 8100, type: 'bar', open: 12, close: 23 },
  { id: 'byg-brewski', name: 'Byg Brewski', area: 'Hennur', lat: 13.024, lng: 77.641, rating: 4.4, reviews: 11500, type: 'bar', open: 12, close: 23 },
  { id: 'xu-pumphouse', name: 'XU The Pumphouse', area: 'Domlur', lat: 12.96, lng: 77.638, rating: 4.3, reviews: 4300, type: 'bar', open: 12, close: 23 },
  { id: 'windmills', name: 'Windmills Craftworks', area: 'Whitefield', lat: 12.986, lng: 77.724, rating: 4.5, reviews: 7200, type: 'bar', open: 12, close: 23 },

  // Fun
  { id: 'strike-bowling', name: 'Strike Bowling', area: 'Koramangala', lat: 12.934, lng: 77.61, rating: 4.1, reviews: 1800, type: 'bowling_alley', open: 11, close: 23 },
  { id: 'timezone-forum', name: 'Timezone Forum Mall', area: 'Koramangala', lat: 12.9345, lng: 77.6106, rating: 4.2, reviews: 2400, type: 'video_arcade', open: 11, close: 23 },
  { id: 'blu-o', name: 'Blu O Bowling', area: 'Indiranagar', lat: 12.978, lng: 77.64, rating: 4.2, reviews: 3100, type: 'bowling_alley', open: 11, close: 23 },
  { id: 'play-arena', name: 'Play Arena', area: 'Sarjapur Road', lat: 12.86, lng: 77.67, rating: 4.0, reviews: 2200, type: 'amusement_center', open: 10, close: 22 },
  { id: 'wonderla', name: 'Wonderla', area: 'Mysore Road', lat: 12.833, lng: 77.4, rating: 4.4, reviews: 32000, type: 'amusement_center', open: 11, close: 18 },

  // Food
  { id: 'meghana-koramangala', name: 'Meghana Foods', area: 'Koramangala', lat: 12.9337, lng: 77.6205, rating: 4.4, reviews: 21000, type: 'restaurant', open: 11, close: 23 },
  { id: 'empire-koramangala', name: 'Empire Restaurant', area: 'Koramangala', lat: 12.933, lng: 77.621, rating: 4.1, reviews: 15200, type: 'restaurant', open: 11, close: 23 },
  { id: 'truffles-hsr', name: 'Truffles', area: 'HSR Layout', lat: 12.911, lng: 77.641, rating: 4.3, reviews: 9600, type: 'restaurant', open: 11, close: 23 },
  { id: 'ctr-malleshwaram', name: 'CTR Shri Sagar', area: 'Malleshwaram', lat: 12.996, lng: 77.571, rating: 4.4, reviews: 12300, type: 'restaurant', open: 7, close: 22 },
  { id: 'corner-house', name: 'Corner House Ice Cream', area: 'Jayanagar', lat: 12.938, lng: 77.585, rating: 4.6, reviews: 12800, type: 'ice_cream_shop', open: 11, close: 23 },
]

export const MOCK_VENUES: Venue[] = SEEDS.map((seed, index) => ({
  id: `mock-${seed.id}`,
  name: seed.name,
  address: `${seed.area}, Bengaluru`,
  lat: seed.lat,
  lng: seed.lng,
  rating: seed.rating,
  userRatingCount: seed.reviews,
  regularOpeningHours: weekPeriods(seed.open, seed.close),
  googleMapsUri: mapsUri(seed.lat, seed.lng),
  primaryType: seed.type,
  // Sample price/veg bands so the budget and veg filters are testable in mock mode.
  priceLevel: 1 + (index % 3),
  servesVegetarianFood: index % 2 === 0,
}))

/** Generates plausible venues around any point, so mock mode works outside Bengaluru too. */
function syntheticVenues(
  center: { lat: number; lng: number },
  mood: MoodType,
): Venue[] {
  const type = MOOD_TYPES[mood][0]
  const named = [
    'Sample Cafe',
    'Mock Bistro',
    'Demo Garden',
    'Placeholder Pub',
    'Sample Lounge',
    'Mock Terrace',
  ]
  return named.slice(0, 6).map((name, index) => {
    const angle = (index / 6) * Math.PI * 2
    const distanceKm = 0.6 + index * 0.35
    const lat = center.lat + (Math.sin(angle) * distanceKm) / 110.6
    const lng =
      center.lng + (Math.cos(angle) * distanceKm) / (111.3 * Math.cos(center.lat * (Math.PI / 180)))
    return {
      id: `mock-synthetic-${mood}-${index}`,
      name: `${name} (sample)`,
      address: 'Sample venue · mock mode',
      lat,
      lng,
      rating: 4 + (index % 5) * 0.15,
      userRatingCount: 120 + index * 340,
      regularOpeningHours: weekPeriods(8, 23),
      googleMapsUri: mapsUri(lat, lng),
      primaryType: type,
    }
  })
}

/**
 * Mock of Google Places Nearby Search: mood-matched venues around the search
 * centre, nearest first, capped like `maxResultCount: 15`.
 */
export function mockVenuesFor(
  center: { lat: number; lng: number },
  radiusKm: number,
  mood: MoodType,
  limit = 15,
): Venue[] {
  const moodTypes = MOOD_TYPES[mood]
  const matches = MOCK_VENUES.filter(
    (venue) => venue.primaryType && moodTypes.includes(venue.primaryType),
  )

  const ranked = matches
    .map((venue) => ({ venue, distance: haversineMeters(center, venue) }))
    .sort((a, b) => a.distance - b.distance)

  const nearestDistance = ranked[0]?.distance ?? Number.POSITIVE_INFINITY
  if (nearestDistance > 30_000) {
    return syntheticVenues(center, mood)
  }

  const insideRadius = ranked.filter(({ distance }) => distance <= radiusKm * 1000)
  const chosen = insideRadius.length >= 5 ? insideRadius : ranked.slice(0, 8)
  return chosen.slice(0, limit).map(({ venue }) => ({ ...venue }))
}

/**
 * Mock of the OpenRouteService matrix, shared by the browser and /api/matrix:
 * straight-line distance with a road factor, mode speed and a little
 * deterministic noise.
 */
export function mockTravelTimes(
  participants: Array<{ id: string; lat: number; lng: number; profile: TravelProfile }>,
  venues: Array<{ id: string; lat: number; lng: number }>,
): Record<string, Record<string, number>> {
  const matrix: Record<string, Record<string, number>> = {}

  for (const venue of venues) {
    const perParticipant: Record<string, number> = {}
    for (const participant of participants) {
      const straightLine = haversineMeters(participant, venue)
      const roadDistance = straightLine * 1.35
      const speed = PROFILE_SPEEDS_KMH[participant.profile] ?? 21
      const noise = 1 + seededNoise(`${participant.id}:${venue.id}`) * 0.22
      const seconds = (roadDistance / 1000 / speed) * 3600 * noise + 75
      perParticipant[participant.id] = Math.max(60, Math.round(seconds))
    }
    matrix[venue.id] = perParticipant
  }

  return matrix
}
