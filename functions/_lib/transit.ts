import { haversineMeters } from '../../src/lib/geo'
import { findNearestMetro } from '../../src/lib/metro'

/** A stop within this walk is treated as "already there". */
const WALK_SHORT_METERS = 900

/** Average door-to-door speeds: 4.5 km/h walking, ~32 km/h metro incl. stops. */
const WALK_MPS = 1.25
const RIDE_MPS = 8.9

/** Platform wait + entry/exit, in seconds. */
const WAIT_SECONDS = 240
const PLATFORM_SECONDS = 120

/**
 * Free metro estimate: walk to the nearest station, ride, walk from the
 * nearest station to the venue. The static station list has no line topology,
 * so the ride distance is inflated 25% to stand in for interchanges, and the
 * result is capped below driving-and-parking for absurd pairs.
 *
 * This is deliberately conservative — it is shown as an estimate, not a live
 * timetable — but it beats calling a 9 km cross-city trip a 1h 50m walk.
 */
export function estimateTransitSeconds(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
): number {
  const direct = haversineMeters(origin, destination)
  if (direct <= WALK_SHORT_METERS) {
    return Math.max(60, Math.round(direct / WALK_MPS))
  }

  const start = findNearestMetro(origin)
  const end = findNearestMetro(destination)
  if (!start || !end) return Math.max(60, Math.round(direct / WALK_MPS))

  // Same (or adjacent) station: the trip is really a walk, not a ride.
  const rideMeters = haversineMeters(start, end)
  if (rideMeters <= WALK_SHORT_METERS) {
    return Math.max(60, Math.round(direct / WALK_MPS) + PLATFORM_SECONDS)
  }

  const walkSeconds = (start.distanceMeters + end.distanceMeters) / WALK_MPS
  const rideSeconds = (rideMeters * 1.25) / RIDE_MPS
  const total = walkSeconds + rideSeconds + WAIT_SECONDS + PLATFORM_SECONDS

  return Math.max(60, Math.round(Math.min(total, 4 * 3600)))
}
