import type {
  FairnessMode,
  GroupDecision,
  GroupInvite,
  GroupPoll,
  MeetTimeOption,
  MoodType,
  Participant,
  RankedVenue,
  TravelProfile,
  Venue,
} from '@/types'
import { findNearestMetro } from './metro'
import { mockTravelTimes, mockVenuesFor } from './mock'

/**
 * With VITE_MOCK_MODE=true (the default) the app never leaves the browser.
 * Set it to false to use the Cloudflare Pages Functions in `functions/api`,
 * which themselves serve the same sample data until a key is configured.
 */
export const MOCK_MODE =
  (import.meta.env.VITE_MOCK_MODE ?? 'true').toLowerCase() !== 'false'

export class ApiError extends Error {
  /** HTTP status, so callers can tell "expired" (404) from "offline" (0). */
  readonly status: number

  constructor(message: string, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export interface VenueQuery {
  center: { lat: number; lng: number }
  radiusKm: number
  mood: MoodType
}

export type TravelMatrix = Record<string, Record<string, number>>

/** The matrix plus every mode whose times are estimates, not live routes. */
export interface TravelTimesResult {
  travelTimes: TravelMatrix
  estimated: TravelProfile[]
}

/** Adds the client-side metro badge data (a static JSON lookup, no API call). */
function withNearestMetro(venue: Venue): Venue {
  return { ...venue, nearestMetro: findNearestMetro(venue) }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Prefers the proxy's own message, which names the failing upstream. */
async function failureText(response: Response, endpoint: string): Promise<string> {
  const payload = (await response.json().catch(() => null)) as { error?: string } | null
  return payload?.error ?? `${endpoint} failed (${response.status}).`
}

export async function fetchVenues(query: VenueQuery): Promise<Venue[]> {
  if (MOCK_MODE) {
    await delay(220)
    return mockVenuesFor(query.center, query.radiusKm, query.mood).map(withNearestMetro)
  }

  const params = new URLSearchParams({
    lat: String(query.center.lat),
    lng: String(query.center.lng),
    radiusKm: String(query.radiusKm),
    mood: query.mood,
  })
  const response = await fetch(`/api/places?${params.toString()}`)
  if (!response.ok) {
    throw new ApiError(await failureText(response, '/api/places'), response.status)
  }

  const data = (await response.json()) as { venues?: Venue[] }
  return (data.venues ?? []).map(withNearestMetro)
}

export async function fetchTravelTimes(
  participants: Participant[],
  venues: Venue[],
): Promise<TravelTimesResult> {
  if (MOCK_MODE) {
    await delay(180)
    return { travelTimes: mockTravelTimes(participants, venues), estimated: [] }
  }

  const response = await fetch('/api/matrix', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      participants: participants.map(({ id, lat, lng, profile }) => ({
        id,
        lat,
        lng,
        profile,
      })),
      venues: venues.map(({ id, lat, lng }) => ({ id, lat, lng })),
    }),
  })
  if (!response.ok) {
    throw new ApiError(await failureText(response, '/api/matrix'), response.status)
  }

  const data = (await response.json()) as {
    travelTimes?: TravelMatrix
    estimated?: TravelProfile[]
  }
  return { travelTimes: data.travelTimes ?? {}, estimated: data.estimated ?? [] }
}

/* ------------------------------------------------------------------ *
 * Vote & veto polls (Phase 5)
 * ------------------------------------------------------------------ */

export interface CreatePollInput {
  mood: MoodType
  fairness: FairnessMode
  participants: Participant[]
  venues: RankedVenue[]
  /** The live plan this poll belongs to, so its winner can be locked in. */
  groupId?: string | null
}

/** Saves the top 5 picks server-side and returns the shareable /poll/:id link. */
export async function createPoll(input: CreatePollInput): Promise<string> {
  const response = await fetch('/api/polls', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      mood: input.mood,
      fairness: input.fairness,
      groupId: input.groupId ?? undefined,
      participants: input.participants.map(({ id, label, profile, color }) => ({
        id,
        label,
        profile,
        color,
      })),
      venues: input.venues.slice(0, 5).map((venue) => ({
        id: venue.id,
        name: venue.name,
        address: venue.address,
        rating: venue.rating,
        userRatingCount: venue.userRatingCount,
        googleMapsUri: venue.googleMapsUri,
        score: venue.weightedScore,
        travelTimesSec: venue.travelTimesSec,
      })),
    }),
  })
  if (!response.ok) throw new ApiError(await failureText(response, '/api/polls'))

  const data = (await response.json()) as { url?: string }
  if (!data.url) throw new ApiError('The poll was saved without a link.')
  return data.url
}

export async function fetchPoll(id: string): Promise<GroupPoll> {
  const response = await fetch(`/api/polls?id=${encodeURIComponent(id)}`)
  if (!response.ok) throw new ApiError(await failureText(response, '/api/polls'))

  const data = (await response.json()) as { poll?: GroupPoll }
  if (!data.poll) throw new ApiError('That poll could not be read.')
  return data.poll
}

/**
 * `vote: null` retracts the vote, and `previous` is the choice this browser
 * already had, so switching or undoing updates the tally instead of adding one.
 */
export async function submitVote(
  id: string,
  venueId: string,
  vote: 'up' | 'veto' | null,
  previous: 'up' | 'veto' | null = null,
): Promise<GroupPoll> {
  const response = await fetch('/api/polls/vote', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, venueId, vote, previous }),
  })
  if (!response.ok) throw new ApiError(await failureText(response, '/api/polls/vote'))

  const data = (await response.json()) as { poll?: GroupPoll }
  if (!data.poll) throw new ApiError('The vote was not recorded.')
  return data.poll
}

/* ------------------------------------------------------------------ *
 * Shared group invites (live /join/:id link)
 * ------------------------------------------------------------------ */

/** Everything the shared group stores, so devices can sync the whole plan. */
export interface GroupPlanInput {
  participants: Participant[]
  mood: MoodType
  fairness: FairnessMode
  metroFriendly: boolean
  meetTime: MeetTimeOption
  /** Optional plan name shown to everyone. */
  title?: string
  /** The agreed spot, shared so every phone shows the same answer. */
  decision?: GroupDecision | null
}

const planBody = (input: GroupPlanInput) => ({
  title: input.title ?? '',
  mood: input.mood,
  fairness: input.fairness,
  metroFriendly: input.metroFriendly,
  meetTime: input.meetTime,
  decision: input.decision ?? null,
  participants: input.participants.map(({ id, label, lat, lng, profile, weight, color }) => ({
    id,
    label,
    lat,
    lng,
    profile,
    weight,
    color,
  })),
})

/**
 * Creates the shared plan if this browser does not have one yet, so every
 * plan — not just an explicitly shared invite — lives in the database and
 * every device that opens /g/:id sees the same people, names and settings.
 */
export interface SavedPlanRef {
  id: string
  expiresAt: string
  pollId?: string
}

export async function ensureGroupInvite(
  id: string | null,
  input: GroupPlanInput,
): Promise<SavedPlanRef> {
  if (id) {
    try {
      const saved = await updateGroupInvite(id, input)
      return { id: saved.id, expiresAt: saved.expiresAt, pollId: saved.pollId }
    } catch (err) {
      // A 404 means the seven-day row expired; fall through and recreate it.
      if (!(err instanceof ApiError) || err.status !== 404) throw err
    }
  }
  const created = await createGroupInvite(input)
  return { id: created.id, expiresAt: created.expiresAt }
}

/** Saves the plan server-side and returns the short /join/:id invite. */
export async function createGroupInvite(
  input: GroupPlanInput,
): Promise<{ id: string; url: string; expiresAt: string }> {
  const response = await fetch('/api/groups', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(planBody(input)),
  })
  if (!response.ok) throw new ApiError(await failureText(response, '/api/groups'))

  const data = (await response.json()) as { group?: GroupInvite; url?: string }
  if (!data.group?.id || !data.url) throw new ApiError('The invite was saved without a link.')
  return { id: data.group.id, url: data.url, expiresAt: data.group.expiresAt }
}

export async function fetchGroupInvite(id: string, signal?: AbortSignal): Promise<GroupInvite> {
  const response = await fetch(`/api/groups?id=${encodeURIComponent(id)}`, { signal })
  if (!response.ok) {
    throw new ApiError(await failureText(response, '/api/groups'), response.status)
  }

  const data = (await response.json()) as { group?: GroupInvite }
  if (!data.group) throw new ApiError('That invite could not be read.')
  return data.group
}

/** Replaces the shared plan after a local edit (debounced by the caller). */
export async function updateGroupInvite(
  id: string,
  plan: GroupPlanInput,
): Promise<GroupInvite> {
  const response = await fetch('/api/groups', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, ...planBody(plan) }),
  })
  if (!response.ok) throw new ApiError(await failureText(response, '/api/groups'))

  const data = (await response.json()) as { group?: GroupInvite }
  if (!data.group) throw new ApiError('The shared plan could not be saved.')
  return data.group
}

/** Locks (or clears) the agreed spot in the shared plan. */
export async function decideGroupVenue(
  id: string,
  decision: Omit<GroupDecision, 'decidedAt'> | null,
): Promise<GroupInvite> {
  const response = await fetch('/api/groups/decide', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, decision }),
  })
  if (!response.ok) {
    throw new ApiError(await failureText(response, '/api/groups/decide'), response.status)
  }

  const data = (await response.json()) as { group?: GroupInvite }
  if (!data.group) throw new ApiError('That spot could not be saved.')
  return data.group
}

export async function joinGroupInvite(
  id: string,
  participant: Participant,
): Promise<GroupInvite> {
  const response = await fetch('/api/groups/join', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id,
      participant: {
        id: participant.id,
        label: participant.label,
        lat: participant.lat,
        lng: participant.lng,
        profile: participant.profile,
        weight: participant.weight,
        color: participant.color,
      },
    }),
  })
  if (!response.ok) throw new ApiError(await failureText(response, '/api/groups/join'))

  const data = (await response.json()) as { group?: GroupInvite }
  if (!data.group) throw new ApiError('Your location was not saved.')
  return data.group
}
