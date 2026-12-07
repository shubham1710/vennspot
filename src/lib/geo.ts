export interface LatLng {
  lat: number
  lng: number
}

const EARTH_RADIUS_M = 6371008.8

const toRad = (deg: number) => (deg * Math.PI) / 180

/** Great-circle distance in metres. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Weighted geographic centroid of a set of points. */
export function weightedCentroid(
  points: Array<LatLng & { weight?: number }>,
): LatLng {
  if (points.length === 0) return { lat: 0, lng: 0 }
  let latSum = 0
  let lngSum = 0
  let totalWeight = 0
  for (const point of points) {
    const weight = point.weight && point.weight > 0 ? point.weight : 1
    latSum += point.lat * weight
    lngSum += point.lng * weight
    totalWeight += weight
  }
  return { lat: latSum / totalWeight, lng: lngSum / totalWeight }
}

/** Largest distance between any two points, in kilometres (0 for 0–1 points). */
export function groupSpreadKm(points: LatLng[]): number {
  let spread = 0
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      spread = Math.max(spread, haversineMeters(points[i], points[j]))
    }
  }
  return spread / 1000
}

/** Dynamic search radius: 3 km for a tight group, up to 6 km for a spread-out one. */
export function searchRadiusKm(points: LatLng[]): number {
  if (points.length < 2) return 3
  const radius = 1 + groupSpreadKm(points) / 2
  return Math.min(6, Math.max(3, radius))
}

/** Average speed used by the mock matrix, in km/h. */
export const PROFILE_SPEEDS_KMH = {
  'driving-car': 21,
  'cycling-regular': 13,
  'foot-walking': 4.6,
  transit: 22,
} as const

/** "14m", "1h 05m" */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  const totalMinutes = Math.round(seconds / 60)
  if (totalMinutes < 1) return '1m'
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes === 0 ? `${hours}h` : `${hours}h ${String(minutes).padStart(2, '0')}m`
}

/** "450 m", "2.4 km" */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—'
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`
  return `${(meters / 1000).toFixed(1)} km`
}

/** "1.2k", "18k" */
export function formatReviewCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0'
  if (count < 1000) return String(Math.round(count))
  if (count < 10000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `${Math.round(count / 1000)}k`
}
