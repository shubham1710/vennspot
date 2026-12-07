export type MoodType = 'CHILL' | 'DRINKS' | 'FUN' | 'FOOD'
/** How much a spot may cost: cheap = ₹, mid = up to ₹₹. */
export type BudgetFilter = 'any' | 'cheap' | 'mid'
export type FairnessMode = 'MAJORITY_RULES' | 'EQUAL_FAIRNESS' | 'CUSTOM_WEIGHTS'
export type TravelProfile = 'driving-car' | 'cycling-regular' | 'foot-walking' | 'transit'
/** Either "right now" or a specific local date and time from the picker. */
export type MeetTimeOption =
  | { mode: 'now' }
  | { mode: 'at'; value: string }

export interface Participant {
  id: string
  label: string
  lat: number
  lng: number
  profile: TravelProfile
  weight: number
  color: string
}

export interface Venue {
  id: string
  name: string
  address: string
  lat: number
  lng: number
  rating: number
  userRatingCount: number
  openNow?: boolean
  regularOpeningHours?: {
    periods?: Array<{
      open: { day: number; hour: number; minute: number }
      close?: { day: number; hour: number; minute: number }
    }>
  }
  googleMapsUri: string
  primaryType?: string
  /** Google's price band, 0 (free) to 4 (very expensive); absent when unknown. */
  priceLevel?: number
  /** Google's `servesVegetarianFood` flag; absent when the place has no data. */
  servesVegetarianFood?: boolean
  nearestMetro?: {
    name: string
    /** City / metro area the station belongs to. */
    city: string
    distanceMeters: number
  }
}

export type OpenStatus = 'OPEN' | 'CLOSES_SOON' | 'CLOSED' | 'UNKNOWN'

export interface RankedVenue extends Venue {
  travelTimesSec: Record<string, number>
  totalTimeSec: number
  maxTimeSec: number
  weightedScore: number
  /** Fairness sub-score (0–100) before rating/metro blending. */
  fairnessScore: number
  /** Bayesian-adjusted rating sub-score (0–100). */
  ratingScore: number
  /** Metro bonus actually applied (0–8). */
  metroBonus: number
  openStatus: OpenStatus
  closesInMinutes?: number
}

/** A friend inside a stored poll — no coordinates, just what the vote page shows. */
export interface PollPerson {
  id: string
  label: string
  profile: TravelProfile
  color: string
}

/** The snapshot of a ranked venue saved with a poll. */
export interface PollVenue {
  id: string
  name: string
  address: string
  rating: number
  userRatingCount: number
  googleMapsUri: string
  score: number
  travelTimesSec: Record<string, number>
}

export interface PollVote {
  up: number
  veto: number
}

/**
 * A shared meetup group: friends open `/join/:id` and add their own location.
 * Every device that opens the group link syncs this whole plan.
 */
/** The spot the group actually agreed on, carried by the shared plan. */
export interface GroupDecision {
  venueId: string
  name: string
  address?: string
  lat?: number
  lng?: number
  decidedAt: string
}

/**
 * A shared meetup group: friends open `/join/:id` and add their own location.
 * Every device that opens the group link syncs this whole plan.
 */
export interface GroupInvite {
  id: string
  createdAt: string
  expiresAt: string
  /** Optional human name for this plan, e.g. "Friday dinner". */
  title?: string
  mood: MoodType
  fairness: FairnessMode
  metroFriendly: boolean
  meetTime: MeetTimeOption
  participants: Participant[]
  /** The agreed spot, once someone locks one in. */
  decision?: GroupDecision | null
  /** The group's vote & veto poll, so every joiner finds the same one. */
  pollId?: string
}

/** Stored under `/api/polls` for 7 days; anyone with the link can vote. */
export interface GroupPoll {
  id: string
  createdAt: string
  expiresAt: string
  mood: MoodType
  fairness: FairnessMode
  participants: PollPerson[]
  venues: PollVenue[]
  votes: Record<string, PollVote>
  /** The live plan this poll belongs to, so a winner can be locked into it. */
  groupId?: string
}

export const MOOD_TYPES: Record<MoodType, string[]> = {
  CHILL: ['park', 'cafe', 'botanical_garden', 'book_store'],
  DRINKS: ['bar', 'pub', 'night_club'],
  FUN: ['bowling_alley', 'amusement_center', 'video_arcade'],
  FOOD: ['restaurant', 'bakery', 'ice_cream_shop'],
}

export const MOOD_LABELS: Record<MoodType, { label: string; emoji: string }> = {
  CHILL: { label: 'Chill', emoji: '🌿' },
  DRINKS: { label: 'Drinks', emoji: '🍸' },
  FUN: { label: 'Fun', emoji: '🎳' },
  FOOD: { label: 'Food', emoji: '🍜' },
}

export const FAIRNESS_LABELS: Record<
  FairnessMode,
  { label: string; hint: string }
> = {
  MAJORITY_RULES: {
    label: 'Majority Rules',
    hint: 'Most people travel less. With two people, both trips are balanced.',
  },
  EQUAL_FAIRNESS: {
    label: 'Equal Fairness',
    hint: 'Minimises the worst commute, so nobody draws the long straw.',
  },
  CUSTOM_WEIGHTS: {
    label: 'Custom Weights',
    hint: 'Doubles travel-time cost for anyone you mark as priority.',
  },
}

export const PROFILE_LABELS: Record<
  TravelProfile,
  { label: string; short: string; emoji: string }
> = {
  'driving-car': { label: 'Car', short: 'Car', emoji: '🚗' },
  'cycling-regular': { label: 'Bike / Scooter', short: 'Bike', emoji: '🛵' },
  'foot-walking': { label: 'Walk', short: 'Walk', emoji: '🚶' },
  transit: { label: 'Metro', short: 'Metro', emoji: '🚇' },
}

export const PARTICIPANT_COLORS = [
  '#f97316',
  '#0ea5e9',
  '#a855f7',
  '#10b981',
  '#ef4444',
  '#eab308',
]

export const MAX_PARTICIPANTS = 6
export const MIN_PARTICIPANTS = 2

/** Bengaluru city centre — the map's initial view. */
export const DEFAULT_CENTER = { lat: 12.9716, lng: 77.5946 }

export function defaultParticipant(id: string, index: number): Participant {
  return {
    id,
    label: `Friend ${index + 1}`,
    lat: DEFAULT_CENTER.lat,
    lng: DEFAULT_CENTER.lng,
    profile: 'driving-car',
    weight: 1,
    color: PARTICIPANT_COLORS[index % PARTICIPANT_COLORS.length],
  }
}
