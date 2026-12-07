import {
  MAX_PARTICIPANTS,
  PARTICIPANT_COLORS,
  type GroupDecision,
  type GroupInvite,
  type MeetTimeOption,
  type Participant,
  type TravelProfile,
} from '../../src/types'
import { clampNumber, isFiniteNumber, type Env } from './http'

/** Invite links live as long as polls: seven days. */
export const GROUP_TTL_SECONDS = 7 * 24 * 60 * 60

const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
const PROFILES: readonly TravelProfile[] = [
  'driving-car',
  'cycling-regular',
  'foot-walking',
  'transit',
]

/** Short, URL-safe id built from the platform CSPRNG. */
export function createGroupId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(7))
  return Array.from(bytes, (byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join('')
}

interface StoredGroup {
  value: string
  expiresAt: number
}

/**
 * Local development has no KV binding, so groups live in this module's Map for
 * the life of the dev server. Deployed, KV (GROUPS, else POLLS) is used.
 */
const memory = new Map<string, StoredGroup>()

const keyFor = (id: string) => `group:${id}`

const store = (env: Env) => env.GROUPS ?? env.POLLS

export async function readGroup(env: Env, id: string): Promise<GroupInvite | null> {
  const kv = store(env)
  let raw: string | null = null

  if (kv) {
    raw = await kv.get(keyFor(id))
  } else {
    const entry = memory.get(id)
    if (!entry) return null
    if (entry.expiresAt <= Date.now()) {
      memory.delete(id)
      return null
    }
    raw = entry.value
  }

  if (!raw) return null

  try {
    const group = JSON.parse(raw) as GroupInvite
    if (!group?.id || !Array.isArray(group.participants)) return null
    if (new Date(group.expiresAt).getTime() <= Date.now()) return null
    return group
  } catch {
    return null
  }
}

/**
 * Every write renews the 7-day window, so an active plan never expires under
 * the group's feet just because it was created earlier in the week.
 */
export async function writeGroup(env: Env, group: GroupInvite): Promise<void> {
  const stored: GroupInvite = { ...group, expiresAt: groupExpiry() }
  const value = JSON.stringify(stored)
  const kv = store(env)

  if (kv) {
    await kv.put(keyFor(group.id), value, { expirationTtl: GROUP_TTL_SECONDS })
    return
  }

  memory.set(group.id, { value, expiresAt: Date.now() + GROUP_TTL_SECONDS * 1000 })
}

/** Validates one person, including the coordinates a friend shares. */
export function normalizeParticipant(value: unknown, index = 0): Participant | null {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>

  const id = typeof entry.id === 'string' ? entry.id.trim().slice(0, 40) : ''
  const label = typeof entry.label === 'string' ? entry.label.trim().slice(0, 28) : ''
  const lat = entry.lat
  const lng = entry.lng

  if (!id || !label) return null
  if (!isFiniteNumber(lat) || !isFiniteNumber(lng)) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null

  return {
    id,
    label,
    lat,
    lng,
    profile: PROFILES.includes(entry.profile as TravelProfile)
      ? (entry.profile as TravelProfile)
      : 'driving-car',
    weight: isFiniteNumber(entry.weight) ? clampNumber(entry.weight, 0.1, 3) : 1,
    color:
      typeof entry.color === 'string' && /^#[0-9a-f]{6}$/i.test(entry.color)
        ? entry.color
        : PARTICIPANT_COLORS[index % PARTICIPANT_COLORS.length],
  }
}

/** Validates the friends a group is created with (1–6, unique ids). */
export function normalizeParticipants(value: unknown): Participant[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PARTICIPANTS) {
    return null
  }

  const people: Participant[] = []
  for (const [index, raw] of value.entries()) {
    const person = normalizeParticipant(raw, index)
    if (!person) return null
    people.push(person)
  }

  if (new Set(people.map((person) => person.id)).size !== people.length) return null
  return people
}

const MEET_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

/** Validates the "when are we meeting" choice saved with a plan. */
export function normalizeMeetTime(value: unknown): MeetTimeOption {
  if (value && typeof value === 'object') {
    const option = value as { mode?: unknown; value?: unknown }
    if (
      option.mode === 'at' &&
      typeof option.value === 'string' &&
      MEET_TIME_PATTERN.test(option.value)
    ) {
      return { mode: 'at', value: option.value }
    }
  }
  return { mode: 'now' }
}

export function groupExpiry(from: Date = new Date()): string {
  return new Date(from.getTime() + GROUP_TTL_SECONDS * 1000).toISOString()
}

/** Optional plan name, e.g. "Friday dinner". */
export function normalizeTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const title = value.trim().slice(0, 40)
  return title || undefined
}

/**
 * The locked-in spot. Coordinates are optional (a venue shared before the map
 * knows it still resolves by id), but the id and name are required.
 */
export function normalizeDecision(value: unknown): GroupDecision | null {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>

  const venueId = typeof entry.venueId === 'string' ? entry.venueId.trim().slice(0, 200) : ''
  const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 120) : ''
  if (!venueId || !name) return null

  const lat = entry.lat
  const lng = entry.lng
  const decidedAt =
    typeof entry.decidedAt === 'string' && !Number.isNaN(Date.parse(entry.decidedAt))
      ? new Date(entry.decidedAt).toISOString()
      : new Date().toISOString()

  return {
    venueId,
    name,
    decidedAt,
    ...(typeof entry.address === 'string'
      ? { address: entry.address.trim().slice(0, 200) }
      : {}),
    ...(isFiniteNumber(lat) && Math.abs(lat) <= 90 ? { lat } : {}),
    ...(isFiniteNumber(lng) && Math.abs(lng) <= 180 ? { lng } : {}),
  }
}
