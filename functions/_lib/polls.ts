import {
  FAIRNESS_LABELS,
  MAX_PARTICIPANTS,
  MOOD_TYPES,
  PARTICIPANT_COLORS,
  type FairnessMode,
  type GroupPoll,
  type MoodType,
  type PollPerson,
  type PollVenue,
  type PollVote,
  type TravelProfile,
} from '../../src/types'
import { clampNumber, isFiniteNumber, type Env } from './http'
import { docStore } from './store'

/** Seven days, as the spec asks. */
export const POLL_TTL_SECONDS = 7 * 24 * 60 * 60
export const MAX_POLL_VENUES = 5

const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
const PROFILES: readonly TravelProfile[] = [
  'driving-car',
  'cycling-regular',
  'foot-walking',
  'transit',
]

/** Short, URL-safe id built from the platform CSPRNG. */
export function createPollId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(7))
  return Array.from(bytes, (byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join('')
}

const keyFor = (id: string) => `poll:${id}`

export async function readPoll(env: Env, id: string): Promise<GroupPoll | null> {
  const raw = await docStore(env).get(keyFor(id))
  if (!raw) return null

  try {
    const poll = JSON.parse(raw) as GroupPoll
    if (!poll?.id || new Date(poll.expiresAt).getTime() <= Date.now()) return null
    return poll
  } catch {
    return null
  }
}

export async function writePoll(env: Env, poll: GroupPoll): Promise<void> {
  await docStore(env).put(keyFor(poll.id), JSON.stringify(poll), POLL_TTL_SECONDS)
}

export type VoteKind = keyof PollVote

/**
 * KV has no atomic increment, so this is a read-modify-write. That is fine for
 * a casual group vote; two identical clicks in the same instant may collide.
 *
 * `previous` is the choice this browser had already recorded, so switching
 * from 👍 to 👎 — or retracting with `vote: null` — keeps the tally honest.
 */
export async function recordVote(
  env: Env,
  poll: GroupPoll,
  venueId: string,
  vote: VoteKind | null,
  previous: VoteKind | null = null,
): Promise<GroupPoll> {
  // Tapping the same choice twice is a no-op, not a second vote.
  if (previous === vote) return poll

  const current = poll.votes[venueId] ?? { up: 0, veto: 0 }
  const next: PollVote = { ...current }
  if (previous) next[previous] = Math.max(0, next[previous] - 1)
  if (vote) next[vote] += 1

  const updated: GroupPoll = {
    ...poll,
    votes: { ...poll.votes, [venueId]: next },
  }
  await writePoll(env, updated)
  return updated
}

/** Local "now", used by the create route and the tests. */
export function pollExpiry(from: Date = new Date()): string {
  return new Date(from.getTime() + POLL_TTL_SECONDS * 1000).toISOString()
}

export const isMood = (value: unknown): value is MoodType =>
  typeof value === 'string' && value in MOOD_TYPES

export const isFairness = (value: unknown): value is FairnessMode =>
  typeof value === 'string' && value in FAIRNESS_LABELS

/** Validates the friends a poll is shared with. */
export function normalizeParticipants(value: unknown): PollPerson[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PARTICIPANTS) {
    return null
  }

  const people: PollPerson[] = []
  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== 'object') return null
    const entry = raw as Record<string, unknown>
    const id = typeof entry.id === 'string' ? entry.id.trim() : ''
    const label = typeof entry.label === 'string' ? entry.label.trim().slice(0, 28) : ''
    if (!id || !label) return null

    people.push({
      id,
      label,
      profile: PROFILES.includes(entry.profile as TravelProfile)
        ? (entry.profile as TravelProfile)
        : 'driving-car',
      color:
        typeof entry.color === 'string' && /^#[0-9a-f]{6}$/i.test(entry.color)
          ? entry.color
          : PARTICIPANT_COLORS[index % PARTICIPANT_COLORS.length],
    })
  }

  if (new Set(people.map((person) => person.id)).size !== people.length) return null
  return people
}

/** Validates and trims the top-5 snapshot saved with the poll. */
export function normalizeVenues(
  value: unknown,
  participants: PollPerson[],
): PollVenue[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_POLL_VENUES) {
    return null
  }

  const participantIds = new Set(participants.map((person) => person.id))
  const venues: PollVenue[] = []

  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null
    const entry = raw as Record<string, unknown>
    const id = typeof entry.id === 'string' ? entry.id.trim() : ''
    const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 120) : ''
    if (!id || !name) return null

    const rawTimes =
      entry.travelTimesSec && typeof entry.travelTimesSec === 'object'
        ? (entry.travelTimesSec as Record<string, unknown>)
        : {}
    const travelTimesSec: Record<string, number> = {}
    for (const [participantId, seconds] of Object.entries(rawTimes)) {
      if (!participantIds.has(participantId)) continue
      if (!isFiniteNumber(seconds) || seconds < 0) continue
      travelTimesSec[participantId] = Math.min(86_400, Math.round(seconds))
    }

    venues.push({
      id,
      name,
      address: typeof entry.address === 'string' ? entry.address.slice(0, 200) : '',
      rating: clampNumber(isFiniteNumber(entry.rating) ? entry.rating : 0, 0, 5),
      userRatingCount: Math.max(
        0,
        Math.floor(isFiniteNumber(entry.userRatingCount) ? entry.userRatingCount : 0),
      ),
      googleMapsUri:
        typeof entry.googleMapsUri === 'string' && entry.googleMapsUri.startsWith('https://')
          ? entry.googleMapsUri
          : '',
      score: clampNumber(isFiniteNumber(entry.score) ? entry.score : 0, 0, 100),
      travelTimesSec,
    })
  }

  if (new Set(venues.map((venue) => venue.id)).size !== venues.length) return null
  return venues
}

export const emptyVotes = (venues: PollVenue[]): Record<string, PollVote> =>
  Object.fromEntries(venues.map((venue) => [venue.id, { up: 0, veto: 0 }]))
