import {
  FAIRNESS_LABELS,
  MAX_PARTICIPANTS,
  MOOD_LABELS,
  PARTICIPANT_COLORS,
  PROFILE_LABELS,
  type FairnessMode,
  type MeetTimeOption,
  type MoodType,
  type Participant,
  type RankedVenue,
  type TravelProfile,
} from '@/types'
import { formatDuration, formatReviewCount } from './geo'

/** Everything the app needs to reopen a shared meeting. */
export interface SharedState {
  participants: Participant[]
  mood: MoodType
  fairness: FairnessMode
  metroFriendly: boolean
  meetTime: MeetTimeOption
  selectedVenueId: string | null
  /** Shared group id: any device opening the link syncs this plan live. */
  group?: string | null
}

const MOOD_VALUES: readonly MoodType[] = ['CHILL', 'DRINKS', 'FUN', 'FOOD']
const FAIRNESS_VALUES: readonly FairnessMode[] = [
  'MAJORITY_RULES',
  'EQUAL_FAIRNESS',
  'CUSTOM_WEIGHTS',
]
const PROFILE_VALUES: readonly TravelProfile[] = [
  'driving-car',
  'cycling-regular',
  'foot-walking',
  'transit',
]

const MAX_LABEL = 28

const pick = <T extends string>(
  value: string | null,
  allowed: readonly T[],
  fallback: T,
): T => (value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback)

const decodeLabel = (raw: string): string => {
  try {
    return decodeURIComponent(raw).trim()
  } catch {
    return ''
  }
}

/** One participant as `lat,lng,label,profile,weight`. */
function encodeParticipant(participant: Participant): string {
  return [
    participant.lat.toFixed(5),
    participant.lng.toFixed(5),
    encodeURIComponent(participant.label.slice(0, MAX_LABEL)),
    participant.profile,
    String(participant.weight),
  ].join(',')
}

function decodeParticipant(raw: string): Omit<Participant, 'id' | 'color'> | null {
  const [latRaw, lngRaw, labelRaw = '', profileRaw = '', weightRaw = '1'] = raw.split(',')
  const lat = Number(latRaw)
  const lng = Number(lngRaw)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null

  const weightValue = Number(weightRaw)
  const weight =
    Number.isFinite(weightValue) && weightValue > 0 ? Math.min(3, weightValue) : 1
  const label = decodeLabel(labelRaw).slice(0, MAX_LABEL)

  return {
    label: label || 'Friend',
    lat,
    lng,
    profile: pick(profileRaw, PROFILE_VALUES, 'driving-car'),
    weight,
  }
}

/**
 * Compact, readable URL state: `#p=lat,lng,label,profile,weight&m=FOOD&...`.
 * Returns '' when there is nobody to share yet.
 */
export function encodeShareState(state: SharedState): string {
  if (state.participants.length === 0) return ''

  const params = new URLSearchParams()
  for (const participant of state.participants.slice(0, MAX_PARTICIPANTS)) {
    params.append('p', encodeParticipant(participant))
  }
  params.set('m', state.mood)
  params.set('f', state.fairness)
  params.set('w', state.meetTime.mode === 'now' ? 'now' : state.meetTime.value)
  if (state.metroFriendly) params.set('metro', '1')
  if (state.selectedVenueId) params.set('v', state.selectedVenueId)
  if (state.group) params.set('g', state.group)
  return params.toString()
}

/** Reads a location hash (with or without `#`); null when it holds no group. */
export function decodeShareState(hash: string): SharedState | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const rawParticipants = params.getAll('p').slice(0, MAX_PARTICIPANTS)
  if (rawParticipants.length === 0) return null

  const participants = rawParticipants
    .map(decodeParticipant)
    .filter((participant): participant is Omit<Participant, 'id' | 'color'> => !!participant)
    .map((participant, index) => ({
      ...participant,
      label: participant.label === 'Friend' ? `Friend ${index + 1}` : participant.label,
      id: `shared-${index}`,
      color: PARTICIPANT_COLORS[index % PARTICIPANT_COLORS.length],
    }))

  if (participants.length === 0) return null

  const venueId = params.get('v')
  const when = params.get('w')
  const meetTime: MeetTimeOption =
    when && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when)
      ? { mode: 'at', value: when }
      : { mode: 'now' }

  const group = params.get('g') ?? ''

  return {
    participants,
    mood: pick(params.get('m'), MOOD_VALUES, 'CHILL'),
    fairness: pick(params.get('f'), FAIRNESS_VALUES, 'MAJORITY_RULES'),
    metroFriendly: params.get('metro') === '1',
    meetTime,
    selectedVenueId: venueId || null,
    group: /^[a-z0-9]{4,16}$/.test(group) ? group : null,
  }
}

export interface WhatsAppTextInput {
  venues: RankedVenue[]
  participants: Participant[]
  mood: MoodType
  fairness: FairnessMode
  shareUrl: string
  /** Modes whose times are estimates; they get a `~` prefix. */
  estimated?: TravelProfile[]
}

/** The copy-paste block from the spec, wrapped in WhatsApp's `*bold*` markup. */
export function buildWhatsAppText({
  venues,
  participants,
  mood,
  fairness,
  shareUrl,
  estimated = [],
}: WhatsAppTextInput): string {
  if (venues.length === 0 || participants.length === 0) return ''

  const lines = [
    '*VennSpot — fairest spot to meet*',
    `${participants.length} people · ${MOOD_LABELS[mood].emoji} ${MOOD_LABELS[mood].label} · ${FAIRNESS_LABELS[fairness].label}`,
    '',
  ]

  venues.forEach((venue, index) => {
    const times = participants
      .map((participant) => {
        const seconds = venue.travelTimesSec[participant.id]
        if (seconds === undefined) return null
        const approx = estimated.includes(participant.profile) ? '~' : ''
        return `${PROFILE_LABELS[participant.profile].emoji} ${participant.label}: ${approx}${formatDuration(seconds)}`
      })
      .filter((entry): entry is string => !!entry)
      .join(' | ')

    lines.push(
      `${index + 1}. 📍 *${venue.name}* (${venue.rating.toFixed(1)}★ · ${formatReviewCount(venue.userRatingCount)} reviews)`,
    )
    if (times) lines.push(times)
    lines.push(`🗺️ ${venue.googleMapsUri}`, '')
  })

  if (shareUrl) lines.push(`Open the live map: ${shareUrl}`)
  return lines.join('\n').trim()
}
