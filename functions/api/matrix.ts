import { mockTravelTimes } from '../../src/lib/mock'
import { PROFILE_SPEEDS_KMH, haversineMeters } from '../../src/lib/geo'
import type { TravelProfile } from '../../src/types'
import { cacheGet, cachePut, hashKey } from '../_lib/cache'
import {
  isFiniteNumber,
  isMockMode,
  json,
  type PagesFunction,
} from '../_lib/http'
import { checkRate, clientIp } from '../_lib/limits'
import { estimateTransitSeconds } from '../_lib/transit'

const ENDPOINT = 'https://api.heigit.org/openrouteservice/v2/matrix'

/** Only modes ORS can route. Metro trips are estimated in this Worker. */
const ROUTED_PROFILES: TravelProfile[] = [
  'driving-car',
  'cycling-regular',
  'foot-walking',
]
const PROFILES: TravelProfile[] = [...ROUTED_PROFILES, 'transit']

const MAX_PARTICIPANTS = 6
const MAX_VENUES = 50

interface Person {
  id: string
  lat: number
  lng: number
  profile: TravelProfile
}

interface VenuePoint {
  id: string
  lat: number
  lng: number
}

export type TravelMatrix = Record<string, Record<string, number>>

/** ORS wants [lng, lat] pairs, not objects. */
const coordinate = (point: { lat: number; lng: number }) => [point.lng, point.lat]

function readPoints(raw: unknown): { people: Person[]; venues: VenuePoint[] } | string {
  const body = raw as {
    participants?: Array<Partial<Person> & { profile?: string }>
    venues?: Array<Partial<VenuePoint>>
  } | null

  const participants = body?.participants
  const venues = body?.venues
  if (!Array.isArray(participants) || participants.length === 0) {
    return 'participants must be a non-empty array.'
  }
  if (participants.length > MAX_PARTICIPANTS) {
    return `At most ${MAX_PARTICIPANTS} participants.`
  }
  if (!Array.isArray(venues) || venues.length === 0) {
    return 'venues must be a non-empty array.'
  }
  if (venues.length > MAX_VENUES) {
    return `At most ${MAX_VENUES} venues.`
  }

  const people: Person[] = []
  for (const participant of participants) {
    if (
      typeof participant?.id !== 'string' ||
      !isFiniteNumber(participant.lat) ||
      !isFiniteNumber(participant.lng)
    ) {
      return 'Each participant needs an id, lat and lng.'
    }
    if (!PROFILES.includes(participant.profile as TravelProfile)) {
      return `Each participant needs a profile of ${PROFILES.join(', ')}.`
    }
    people.push({
      id: participant.id,
      lat: participant.lat,
      lng: participant.lng,
      profile: participant.profile as TravelProfile,
    })
  }

  const points: VenuePoint[] = []
  for (const venue of venues) {
    if (
      typeof venue?.id !== 'string' ||
      !isFiniteNumber(venue.lat) ||
      !isFiniteNumber(venue.lng)
    ) {
      return 'Each venue needs an id, lat and lng.'
    }
    points.push({ id: venue.id, lat: venue.lat, lng: venue.lng })
  }

  return { people, venues: points }
}

/**
 * Straight-line estimate with a road factor: worse than a real route, far
 * better than a blank card when the routing service is down or out of quota.
 */
export function estimateSeconds(person: Person, venue: VenuePoint): number {
  if (person.profile === 'transit') return estimateTransitSeconds(person, venue)

  const speed = PROFILE_SPEEDS_KMH[person.profile] ?? 21
  const metres = haversineMeters(person, venue) * 1.35
  return Math.max(60, Math.round((metres / 1000 / speed) * 3600 * 1.15))
}

export const onRequest: PagesFunction = async ({ request, env }) => {
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return json({ error: 'Body must be JSON.' }, 400)
  }

  const parsed = readPoints(raw)
  if (typeof parsed === 'string') return json({ error: parsed }, 400)

  const { people, venues } = parsed
  const apiKey = env.ORS_API_KEY

  if (isMockMode(env, Boolean(apiKey))) {
    return json({
      travelTimes: mockTravelTimes(people, venues),
      source: 'mock',
      estimated: [],
    })
  }

  const rate = checkRate(`matrix:${clientIp(request)}`, {
    limit: 240,
    windowSeconds: 3600,
  })
  if (!rate.allowed) {
    return json(
      { error: 'Too many searches from this device. Try again in a few minutes.' },
      429,
    )
  }

  const cacheKey = `matrix:v1:${hashKey(
    JSON.stringify({
      people: [...people]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((person) => [person.id, person.lat.toFixed(4), person.lng.toFixed(4), person.profile]),
      venues: [...venues]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((venue) => [venue.id, venue.lat.toFixed(4), venue.lng.toFixed(4)]),
    }),
  )}`
  const cached = await cacheGet<{ travelTimes: TravelMatrix; estimated: TravelProfile[] }>(
    request.url,
    cacheKey,
  )
  if (cached) {
    return json({ ...cached, source: 'cache' })
  }

  const travelTimes: TravelMatrix = {}
  for (const venue of venues) travelTimes[venue.id] = {}

  // Metro trips come from the bundled station list, so they never call out.
  // They are always an estimate, never a live timetable, so they are labelled
  // as such even when every other mode was routed.
  const estimated = new Set<TravelProfile>()
  for (const person of people) {
    if (person.profile !== 'transit') continue
    estimated.add('transit')
    for (const venue of venues) {
      travelTimes[venue.id][person.id] = estimateSeconds(person, venue)
    }
  }

  const groups = new Map<TravelProfile, Person[]>()
  for (const person of people) {
    if (person.profile === 'transit') continue
    groups.set(person.profile, [...(groups.get(person.profile) ?? []), person])
  }

  let usedOrs = false

  const results = await Promise.all(
    [...groups].map(async ([profile, members]) => {
      try {
        const response = await fetch(`${ENDPOINT}/${profile}`, {
          method: 'POST',
          headers: {
            authorization: apiKey as string,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            locations: [...members.map(coordinate), ...venues.map(coordinate)],
            sources: members.map((_, index) => index),
            destinations: venues.map((_, index) => members.length + index),
            metrics: ['duration'],
            units: 'm',
          }),
        })

        if (!response.ok) throw new Error(`ORS ${profile} failed (${response.status})`)

        const data = (await response.json()) as {
          durations?: Array<Array<number | null>>
        }
        return { profile, members, durations: data.durations ?? [], failed: false }
      } catch {
        return { profile, members, durations: [] as Array<Array<number | null>>, failed: true }
      }
    }),
  )

  for (const { profile, members, durations, failed } of results) {
    if (failed) estimated.add(profile)

    members.forEach((member, row) => {
      venues.forEach((venue, column) => {
        const seconds = durations[row]?.[column]
        if (!failed && isFiniteNumber(seconds) && seconds > 0) {
          travelTimes[venue.id][member.id] = Math.round(seconds)
          return
        }
        // Holes and failed modes get a labelled estimate instead of a gap.
        estimated.add(profile)
        travelTimes[venue.id][member.id] = estimateSeconds(member, venue)
      })
    })

    if (!failed) usedOrs = true
  }

  const payload = { travelTimes, estimated: [...estimated] }
  // Only a routed answer is worth caching; a metro trip is recomputed locally
  // in microseconds, and a total outage must be retried on the next search.
  if (usedOrs) await cachePut(request.url, cacheKey, payload, 120)

  return json({
    ...payload,
    source: usedOrs ? 'ors' : 'estimate',
  })
}
