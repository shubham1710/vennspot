export interface PlaceResult {
  id: string
  label: string
  detail?: string
  lat: number
  lng: number
}

interface PhotonProperties {
  name?: string
  street?: string
  housenumber?: string
  locality?: string
  district?: string
  city?: string
  county?: string
  state?: string
  country?: string
  osm_id?: number
  osm_type?: string
  osm_key?: string
  osm_value?: string
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] }
  properties?: PhotonProperties
}

interface PhotonResponse {
  features?: PhotonFeature[]
}

const PHOTON_URL = 'https://photon.komoot.io'

function toResult(feature: PhotonFeature, index: number): PlaceResult | null {
  const coordinates = feature.geometry?.coordinates
  if (!coordinates || coordinates.length < 2) return null
  const [lng, lat] = coordinates
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null

  const p = feature.properties ?? {}
  const label =
    p.name ||
    [p.housenumber, p.street].filter(Boolean).join(' ') ||
    p.locality ||
    p.city ||
    'Dropped pin'

  const detailParts = [p.locality, p.district, p.city, p.state]
    .filter((part): part is string => Boolean(part) && part !== p.name)
    .filter((part, i, all) => all.indexOf(part) === i)

  return {
    id: `${p.osm_type ?? 'node'}-${p.osm_id ?? index}-${lat.toFixed(5)}-${lng.toFixed(5)}`,
    label,
    detail: detailParts.slice(0, 2).join(', ') || p.country || undefined,
    lat,
    lng,
  }
}

/** Search-as-you-type against Photon, biased to the current map centre. */
export async function searchPlaces(
  query: string,
  options: { lat?: number; lng?: number; limit?: number; signal?: AbortSignal } = {},
): Promise<PlaceResult[]> {
  const trimmed = query.trim()
  if (trimmed.length < 2) return []

  const params = new URLSearchParams({
    q: trimmed,
    limit: String(options.limit ?? 6),
    lang: 'en',
  })
  if (Number.isFinite(options.lat) && Number.isFinite(options.lng)) {
    params.set('lat', String(options.lat))
    params.set('lon', String(options.lng))
  }

  const response = await fetch(`${PHOTON_URL}/api/?${params.toString()}`, {
    signal: options.signal,
  })
  if (!response.ok) throw new Error(`Photon search failed (${response.status})`)

  const data = (await response.json()) as PhotonResponse
  return (data.features ?? [])
    .map(toResult)
    .filter((result): result is PlaceResult => result !== null)
}

/** Reverse geocode a dropped pin into a short, human label. */
export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    lang: 'en',
    limit: '1',
  })
  const response = await fetch(`${PHOTON_URL}/reverse?${params.toString()}`)
  if (!response.ok) return null

  const data = (await response.json()) as PhotonResponse
  const result = data.features?.map(toResult).find((r): r is PlaceResult => r !== null)
  if (!result) return null

  const short = result.label.split(',')[0].trim()
  return short.length > 26 ? `${short.slice(0, 24)}…` : short
}
