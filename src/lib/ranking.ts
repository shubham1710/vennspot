import type {
  FairnessMode,
  MeetTimeOption,
  OpenStatus,
  Participant,
  RankedVenue,
  Venue,
} from '@/types'
import { METRO_RADIUS_METERS } from './metro'

/* ------------------------------------------------------------------ *
 * Weights & constants
 * ------------------------------------------------------------------ */

/** Composite score = 65% commute fairness + 35% Bayesian rating. */
export const FAIRNESS_WEIGHT = 0.65
export const RATING_WEIGHT = 0.35

/** Bayesian (IMDb-style) prior, so a 5.0★ venue with 3 reviews can't win. */
export const BAYESIAN_PRIOR_MEAN = 4.1
export const BAYESIAN_PRIOR_WEIGHT = 60

/** Maximum metro bonus added to the composite score (0–8 points). */
export const METRO_MAX_BONUS = 8

/** A venue closing sooner than this is flagged "closing soon". */
export const MIN_OPEN_MINUTES = 90

/** How much the spread of travel times counts in Equal Fairness. */
export const EQUAL_FAIRNESS_VARIANCE_PENALTY = 0.25

/** Used only when a matrix call left a hole for one participant. */
export const FALLBACK_TRAVEL_SEC = 30 * 60

const MINUTES_PER_DAY = 1440
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY

export const OPEN_STATUS_MULTIPLIER: Record<OpenStatus, number> = {
  OPEN: 1,
  CLOSES_SOON: 0.9,
  CLOSED: 0.7,
  UNKNOWN: 1,
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

const round1 = (value: number) => Math.round(value * 10) / 10

/* ------------------------------------------------------------------ *
 * Rating
 * ------------------------------------------------------------------ */

/**
 * Bayesian-adjusted rating (0–5). Smooths low review counts toward the
 * prior mean, so 5.0★ from 4 reviews loses to 4.5★ from 5,000.
 */
export function bayesianRating(
  rating: number,
  userRatingCount: number,
  priorMean = BAYESIAN_PRIOR_MEAN,
  priorWeight = BAYESIAN_PRIOR_WEIGHT,
): number {
  const safeRating = Number.isFinite(rating) ? clamp(rating, 0, 5) : 0
  const count = Number.isFinite(userRatingCount) ? Math.max(0, userRatingCount) : 0
  return (
    (count * safeRating + priorWeight * priorMean) / (count + priorWeight)
  )
}

/** Bayesian rating normalised to a 0–100 sub-score. */
export function bayesianScore(
  rating: number,
  userRatingCount: number,
  priorMean = BAYESIAN_PRIOR_MEAN,
  priorWeight = BAYESIAN_PRIOR_WEIGHT,
): number {
  return (bayesianRating(rating, userRatingCount, priorMean, priorWeight) / 5) * 100
}

/* ------------------------------------------------------------------ *
 * Fairness
 * ------------------------------------------------------------------ */

/** Effective per-participant weights for the active fairness mode. */
export function effectiveWeights(
  participants: Participant[],
  mode: FairnessMode,
): number[] {
  return participants.map((participant) =>
    mode === 'CUSTOM_WEIGHTS'
      ? Math.max(0.1, Number.isFinite(participant.weight) ? participant.weight : 1)
      : 1,
  )
}

/**
 * Cost of choosing a venue for this group — lower is better.
 *
 * - MAJORITY_RULES: sum of travel times. A strict majority needs three or
 *   more people, so with exactly two the cost balances both trips instead —
 *   otherwise one person's short hop could outweigh the other's long commute.
 * - EQUAL_FAIRNESS: worst commute plus a small variance penalty, so a group
 *   with one 60-minute outlier cannot be called "fair" by averaging it away.
 * - CUSTOM_WEIGHTS: weighted sum, where a 2x priority person costs double.
 *
 * `times` and `weights` are aligned to the same participants.
 */
export function fairnessCost(
  times: number[],
  mode: FairnessMode,
  weights: number[],
): number {
  if (times.length === 0) return 0

  if (mode === 'EQUAL_FAIRNESS' || (mode === 'MAJORITY_RULES' && times.length === 2)) {
    const worst = Math.max(...times)
    const mean = times.reduce((sum, t) => sum + t, 0) / times.length
    const variance =
      times.reduce((sum, t) => sum + (t - mean) ** 2, 0) / times.length
    return worst + EQUAL_FAIRNESS_VARIANCE_PENALTY * Math.sqrt(variance)
  }

  return times.reduce(
    (sum, t, index) =>
      sum + t * (mode === 'CUSTOM_WEIGHTS' ? (weights[index] ?? 1) : 1),
    0,
  )
}

/**
 * Aligns raw matrix results with participants, filling holes with the worst
 * known time for that venue (so a missing leg never looks like a free trip).
 */
export function resolveTravelTimes(
  times: Record<string, number> | undefined,
  participants: Participant[],
): number[] {
  const known = participants
    .map((participant) => times?.[participant.id])
    .filter(
      (value): value is number =>
        typeof value === 'number' && Number.isFinite(value) && value > 0,
    )
  const fallback = known.length > 0 ? Math.max(...known) : FALLBACK_TRAVEL_SEC

  return participants.map((participant) => {
    const value = times?.[participant.id]
    return typeof value === 'number' && Number.isFinite(value) && value > 0
      ? value
      : fallback
  })
}

/* ------------------------------------------------------------------ *
 * Metro proximity
 * ------------------------------------------------------------------ */

/** Distance-decayed bonus, max +8 points immediately at a station, 0 at 800 m. */
export function metroProximityBonus(
  nearest: { distanceMeters: number } | undefined,
  enabled: boolean,
): number {
  if (!enabled || !nearest) return 0
  if (!Number.isFinite(nearest.distanceMeters)) return 0
  if (nearest.distanceMeters > METRO_RADIUS_METERS) return 0
  const closeness = 1 - Math.max(0, nearest.distanceMeters) / METRO_RADIUS_METERS
  return METRO_MAX_BONUS * clamp(closeness, 0, 1)
}

/* ------------------------------------------------------------------ *
 * Opening hours / "Open When We Meet"
 * ------------------------------------------------------------------ */

type Period = NonNullable<
  NonNullable<Venue['regularOpeningHours']>['periods']
>[number]

export interface OpenStatusResult {
  status: OpenStatus
  closesInMinutes?: number
}

const minuteOfWeek = (day: number, hour: number, minute: number) =>
  ((day % 7) + 7) % 7 * MINUTES_PER_DAY + hour * 60 + minute

/** Weekday * 1440 + minutes, in the browser's local time zone. */
export function dateMinuteOfWeek(date: Date): number {
  return (
    date.getDay() * MINUTES_PER_DAY +
    date.getHours() * 60 +
    date.getMinutes()
  )
}

/** Resolves a meet time into a concrete Date: now, or the picked local time. */
export function meetTimeDate(option: MeetTimeOption, now: Date = new Date()): Date {
  if (option.mode === 'at') {
    const picked = new Date(option.value)
    if (!Number.isNaN(picked.getTime())) {
      picked.setSeconds(0, 0)
      return picked
    }
  }

  const current = new Date(now)
  current.setSeconds(0, 0)
  return current
}

/**
 * Is the venue open at `at`, and will it still be open `minRemainingMinutes`
 * later? Handles overnight periods (Fri 18:00 → Sat 02:00) and weeks with no
 * closing period (open 24 h from the opening time).
 */
export function getOpenStatus(
  venue: Pick<Venue, 'regularOpeningHours'>,
  at: Date,
  minRemainingMinutes = MIN_OPEN_MINUTES,
): OpenStatusResult {
  const periods: Period[] = venue.regularOpeningHours?.periods ?? []
  if (periods.length === 0) return { status: 'UNKNOWN' }

  const current = dateMinuteOfWeek(at)

  for (const period of periods) {
    if (!period?.open) continue
    const open = minuteOfWeek(
      period.open.day,
      period.open.hour,
      period.open.minute,
    )
    const close = period.close
      ? minuteOfWeek(period.close.day, period.close.hour, period.close.minute)
      : open + MINUTES_PER_DAY

    const length =
      close > open ? close - open : close + MINUTES_PER_WEEK - open
    if (length <= 0) continue

    // Check the period as-is, plus one week either side, so a period that
    // started yesterday (or last week) still contains the current moment.
    for (const shift of [-MINUTES_PER_WEEK, 0, MINUTES_PER_WEEK]) {
      const start = open + shift
      if (current >= start && current < start + length) {
        const remaining = start + length - current
        return remaining >= minRemainingMinutes
          ? { status: 'OPEN', closesInMinutes: remaining }
          : { status: 'CLOSES_SOON', closesInMinutes: remaining }
      }
    }
  }

  return { status: 'CLOSED' }
}

/* ------------------------------------------------------------------ *
 * Ranking
 * ------------------------------------------------------------------ */

export type RankableVenue = Venue & {
  travelTimesSec?: Record<string, number>
}

export interface RankVenuesInput {
  venues: RankableVenue[]
  participants: Participant[]
  mode: FairnessMode
  metroFriendly?: boolean
  meetTime?: MeetTimeOption
  now?: Date
}

/**
 * Pure, synchronous ranking — zero network calls. Every control in the UI
 * (fairness mode, priority weights, metro toggle, meet time) just calls this
 * again with new options.
 */
export function rankVenues(input: RankVenuesInput): RankedVenue[] {
  const {
    venues,
    participants,
    mode,
    metroFriendly = false,
    meetTime = { mode: 'now' },
    now = new Date(),
  } = input

  if (venues.length === 0 || participants.length === 0) return []

  const weights = effectiveWeights(participants, mode)
  const meetAt = meetTimeDate(meetTime, now)

  const rows = venues.map((venue) => {
    const times = resolveTravelTimes(venue.travelTimesSec, participants)
    const cost = fairnessCost(times, mode, weights)
    const open = getOpenStatus(venue, meetAt)
    return {
      venue,
      times,
      cost,
      totalTimeSec: times.reduce((sum, t) => sum + t, 0),
      maxTimeSec: Math.max(...times),
      open,
    }
  })

  const bestCost = Math.min(...rows.map((row) => row.cost))

  return rows
    .map((row): RankedVenue => {
      const fairnessScore =
        row.cost <= 0 ? 100 : clamp((bestCost / row.cost) * 100, 0, 100)
      const ratingScore = bayesianScore(
        row.venue.rating,
        row.venue.userRatingCount,
      )
      const metroBonus = metroProximityBonus(row.venue.nearestMetro, metroFriendly)

      const raw =
        FAIRNESS_WEIGHT * fairnessScore +
        RATING_WEIGHT * ratingScore +
        metroBonus
      const weightedScore = round1(
        clamp(raw * OPEN_STATUS_MULTIPLIER[row.open.status], 0, 100),
      )

      const travelTimesSec: Record<string, number> = {}
      participants.forEach((participant, index) => {
        travelTimesSec[participant.id] = Math.round(row.times[index])
      })

      return {
        ...row.venue,
        travelTimesSec,
        totalTimeSec: Math.round(row.totalTimeSec),
        maxTimeSec: Math.round(row.maxTimeSec),
        fairnessScore: round1(fairnessScore),
        ratingScore: round1(ratingScore),
        metroBonus: round1(metroBonus),
        weightedScore,
        openStatus: row.open.status,
        closesInMinutes: row.open.closesInMinutes,
      }
    })
    .sort(
      (a, b) =>
        b.weightedScore - a.weightedScore ||
        a.maxTimeSec - b.maxTimeSec ||
        b.rating - a.rating ||
        a.name.localeCompare(b.name),
    )
}
