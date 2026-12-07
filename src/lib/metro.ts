import stations from '@/data/metro-india.json'
import { haversineMeters } from './geo'

export interface MetroStation {
  name: string
  /** City / metro area, e.g. "Delhi NCR", "Bengaluru". */
  city: string
  lat: number
  lng: number
}

export interface NearestMetro {
  name: string
  city: string
  lat: number
  lng: number
  distanceMeters: number
}

export const METRO_STATIONS: MetroStation[] = stations

/** Badge/boost threshold from the spec. */
export const METRO_RADIUS_METERS = 800

/** Nearest station to a point, regardless of distance. */
export function findNearestMetro(point: { lat: number; lng: number }): NearestMetro | undefined {
  let best: NearestMetro | undefined
  for (const station of METRO_STATIONS) {
    const distance = haversineMeters(point, station)
    if (!best || distance < best.distanceMeters) {
      best = {
        name: station.name,
        city: station.city,
        lat: station.lat,
        lng: station.lng,
        distanceMeters: Math.round(distance),
      }
    }
  }
  return best
}

/** True when the venue is close enough to advertise (and boost) its metro stop. */
export function isMetroNearby(nearest: { distanceMeters: number } | undefined): boolean {
  return !!nearest && nearest.distanceMeters <= METRO_RADIUS_METERS
}
