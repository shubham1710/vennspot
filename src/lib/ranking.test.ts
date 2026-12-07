import { describe, expect, it } from 'vitest'
import type { Participant, Venue } from '@/types'
import {
  BAYESIAN_PRIOR_MEAN,
  bayesianRating,
  effectiveWeights,
  fairnessCost,
  getOpenStatus,
  meetTimeDate,
  metroProximityBonus,
  rankVenues,
  resolveTravelTimes,
} from './ranking'

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

const WEDNESDAY_8PM = new Date(2026, 5, 10, 20, 0) // 10 Jun 2026 is a Wednesday

const person = (
  id: string,
  lat: number,
  lng: number,
  overrides: Partial<Participant> = {},
): Participant => ({
  id,
  label: id.toUpperCase(),
  lat,
  lng,
  profile: 'driving-car',
  weight: 1,
  color: '#000000',
  ...overrides,
})

/** 4 friends: three clustered (Indiranagar / Koramangala / HSR), one in Whitefield. */
const group: Participant[] = [
  person('a', 12.9784, 77.6408),
  person('b', 12.9121, 77.6446, { profile: 'cycling-regular' }),
  person('c', 12.9352, 77.6245, { profile: 'foot-walking' }),
  person('d', 12.9698, 77.75),
]

const days = (openHour: number, closeHour: number) => ({
  periods: Array.from({ length: 7 }, (_, day) => ({
    open: { day, hour: openHour, minute: 0 },
    close: { day, hour: closeHour, minute: 0 },
  })),
})

const venue = (
  id: string,
  travelTimesSec: Record<string, number>,
  overrides: Partial<Venue> = {},
): Venue & { travelTimesSec: Record<string, number> } => ({
  id,
  name: id,
  address: 'Bengaluru',
  lat: 12.95,
  lng: 77.62,
  rating: 4.3,
  userRatingCount: 500,
  regularOpeningHours: days(11, 23),
  googleMapsUri: `https://maps.example.com/${id}`,
  travelTimesSec,
  ...overrides,
})

/** 3 nearby + 1 far — the scenario the spec calls out. */
const nearForThree = { a: 200, b: 500, c: 300, d: 3400 }
const compromise = { a: 1600, b: 1500, c: 1500, d: 1300 }
const nearForOutlier = { a: 2600, b: 2900, c: 2700, d: 200 }

/* ------------------------------------------------------------------ *
 * Bayesian rating
 * ------------------------------------------------------------------ */

describe('bayesianRating', () => {
  it('pulls a tiny sample toward the prior', () => {
    const tiny = bayesianRating(5.0, 3)
    expect(tiny).toBeLessThan(4.5)
    expect(tiny).toBeGreaterThan(BAYESIAN_PRIOR_MEAN)
  })

  it('barely moves a large sample', () => {
    expect(bayesianRating(4.6, 5000)).toBeGreaterThan(4.55)
  })

  it('ranks a proven 4.5 above a lucky 5.0 with three reviews', () => {
    expect(bayesianRating(4.5, 2000)).toBeGreaterThan(bayesianRating(5.0, 3))
  })

  it('is robust to junk input', () => {
    expect(Number.isFinite(bayesianRating(Number.NaN, Number.NaN))).toBe(true)
  })
})

/* ------------------------------------------------------------------ *
 * Fairness cost
 * ------------------------------------------------------------------ */

describe('fairnessCost', () => {
  it('sums travel time for a majority-vote group', () => {
    expect(fairnessCost([200, 500, 300, 3400], 'MAJORITY_RULES', [1, 1, 1, 1])).toBe(4400)
  })

  it('balances both trips when a majority group has only two people', () => {
    const cost = fairnessCost([180, 1080], 'MAJORITY_RULES', [1, 1])
    expect(cost).toBeGreaterThanOrEqual(1080)
    // A pure sum (1260) would let one person's short hop pay for the other's long ride.
    expect(cost).toBeLessThan(180 + 1080)
  })

  it('costs the worst commute in equal-fairness mode', () => {
    const spread = fairnessCost([0, 0, 0, 1000], 'EQUAL_FAIRNESS', [1, 1, 1, 1])
    expect(spread).toBeGreaterThan(1000)
    expect(spread).toBeLessThan(1200)
  })

  it('doubles the cost of a priority participant in custom-weights mode', () => {
    const weighted = fairnessCost(
      [200, 500, 300, 3400],
      'CUSTOM_WEIGHTS',
      effectiveWeights([...group.slice(0, 3), { ...group[3], weight: 2 }], 'CUSTOM_WEIGHTS'),
    )
    expect(weighted).toBe(200 + 500 + 300 + 3400 * 2)
  })

  it('ignores stored weights unless the mode is CUSTOM_WEIGHTS', () => {
    const weights = effectiveWeights(
      [{ ...group[0], weight: 2 }],
      'MAJORITY_RULES',
    )
    expect(weights).toEqual([1])
  })
})

/* ------------------------------------------------------------------ *
 * The 3-nearby / 1-far scenario
 * ------------------------------------------------------------------ */

describe('rankVenues — 3 nearby, 1 far', () => {
  const venues = [
    venue('near-for-three', nearForThree),
    venue('compromise', compromise),
    venue('near-for-outlier', nearForOutlier),
  ]

  it('Majority Rules picks the venue that suits the three', () => {
    const ranked = rankVenues({
      venues,
      participants: group,
      mode: 'MAJORITY_RULES',
      now: WEDNESDAY_8PM,
    })
    expect(ranked[0].id).toBe('near-for-three')
    expect(ranked[0].weightedScore).toBeGreaterThan(ranked[1].weightedScore)
  })

  it('Equal Fairness rescues the outlier at some cost to the majority', () => {
    const ranked = rankVenues({
      venues,
      participants: group,
      mode: 'EQUAL_FAIRNESS',
      now: WEDNESDAY_8PM,
    })
    expect(ranked[0].id).toBe('compromise')
    // The venue that was best for the three becomes the worst commute-wise.
    expect(ranked[ranked.length - 1].id).toBe('near-for-three')
  })

  it('Custom Weights shifts toward a 2x priority friend', () => {
    const unweighted = rankVenues({
      venues,
      participants: group,
      mode: 'CUSTOM_WEIGHTS',
      now: WEDNESDAY_8PM,
    })
    expect(unweighted[0].id).toBe('near-for-three')

    const priorityGroup = group.map((p) =>
      p.id === 'd' ? { ...p, weight: 2 } : p,
    )
    const weighted = rankVenues({
      venues,
      participants: priorityGroup,
      mode: 'CUSTOM_WEIGHTS',
      now: WEDNESDAY_8PM,
    })
    expect(weighted[0].id).toBe('compromise')
  })

  it('keeps every score inside 0–100', () => {
    for (const mode of ['MAJORITY_RULES', 'EQUAL_FAIRNESS', 'CUSTOM_WEIGHTS'] as const) {
      const ranked = rankVenues({
        venues,
        participants: group,
        mode,
        now: WEDNESDAY_8PM,
      })
      for (const entry of ranked) {
        expect(entry.weightedScore).toBeGreaterThanOrEqual(0)
        expect(entry.weightedScore).toBeLessThanOrEqual(100)
      }
    }
  })
})

/* ------------------------------------------------------------------ *
 * Two-person groups
 * ------------------------------------------------------------------ */

describe('rankVenues — only two people', () => {
  const pair = [person('a', 12.9784, 77.6408), person('b', 12.9121, 77.6446)]
  const venues = [
    venue('one-sided', { a: 180, b: 1080 }),
    venue('balanced', { a: 720, b: 600 }),
  ]

  it('Majority Rules prefers the balanced spot even though it has a higher total', () => {
    const ranked = rankVenues({
      venues,
      participants: pair,
      mode: 'MAJORITY_RULES',
      now: WEDNESDAY_8PM,
    })

    expect(ranked[0].id).toBe('balanced')
    expect(ranked[0].totalTimeSec).toBeGreaterThan(ranked[1].totalTimeSec)
  })
})

/* ------------------------------------------------------------------ *
 * Metro boost
 * ------------------------------------------------------------------ */

describe('metro proximity', () => {
  const withoutMetro = [
    venue('plain', { a: 900, b: 900, c: 900, d: 900 }, { rating: 4.4 }),
    venue('plain-2', { a: 900, b: 900, c: 900, d: 900 }, { rating: 4.4 }),
  ]

  it('does nothing when the toggle is off', () => {
    const [first, second] = rankVenues({
      venues: withoutMetro,
      participants: group,
      mode: 'MAJORITY_RULES',
      metroFriendly: false,
      now: WEDNESDAY_8PM,
    })
    expect(first.weightedScore).toBe(second.weightedScore)
    expect(metroProximityBonus({ distanceMeters: 100 }, false)).toBe(0)
  })

  it('lifts a venue within 800 m of a station', () => {
    const withMetro = [
      {
        ...withoutMetro[0],
        nearestMetro: { name: 'Indiranagar', city: 'Bengaluru', distanceMeters: 250 },
      },
      {
        ...withoutMetro[1],
        nearestMetro: { name: 'Whitefield', city: 'Bengaluru', distanceMeters: 2400 },
      },
    ]
    const ranked = rankVenues({
      venues: withMetro,
      participants: group,
      mode: 'MAJORITY_RULES',
      metroFriendly: true,
      now: WEDNESDAY_8PM,
    })
    expect(ranked[0].id).toBe('plain')
    expect(ranked[0].metroBonus).toBeGreaterThan(0)
    expect(ranked[1].metroBonus).toBe(0)
  })

  it('decays the bonus with distance inside the radius', () => {
    expect(metroProximityBonus({ distanceMeters: 0 }, true)).toBe(8)
    expect(metroProximityBonus({ distanceMeters: 400 }, true)).toBe(4)
    expect(metroProximityBonus({ distanceMeters: 800 }, true)).toBe(0)
    expect(metroProximityBonus({ distanceMeters: 801 }, true)).toBe(0)
  })
})

/* ------------------------------------------------------------------ *
 * Open When We Meet
 * ------------------------------------------------------------------ */

describe('getOpenStatus', () => {
  const allWeek11To23: Pick<Venue, 'regularOpeningHours'> = {
    regularOpeningHours: days(11, 23),
  }

  it('reports open when hours remain', () => {
    expect(getOpenStatus(allWeek11To23, WEDNESDAY_8PM).status).toBe('OPEN')
  })

  it('flags a venue closing within 90 minutes', () => {
    const result = getOpenStatus(allWeek11To23, new Date(2026, 5, 10, 22, 30))
    expect(result.status).toBe('CLOSES_SOON')
    expect(result.closesInMinutes).toBe(30)
  })

  it('treats exactly 90 minutes left as still open', () => {
    expect(getOpenStatus(allWeek11To23, new Date(2026, 5, 10, 21, 30)).status).toBe(
      'OPEN',
    )
  })

  it('reports closed after hours', () => {
    expect(getOpenStatus(allWeek11To23, new Date(2026, 5, 10, 23, 30)).status).toBe(
      'CLOSED',
    )
  })

  it('understands overnight periods', () => {
    const lateBar: Pick<Venue, 'regularOpeningHours'> = {
      regularOpeningHours: {
        periods: [
          {
            open: { day: 5, hour: 18, minute: 0 },
            close: { day: 6, hour: 2, minute: 0 },
          },
        ],
      },
    }
    expect(getOpenStatus(lateBar, new Date(2026, 5, 12, 19, 0)).status).toBe('OPEN')
    expect(getOpenStatus(lateBar, new Date(2026, 5, 13, 1, 0)).status).toBe(
      'CLOSES_SOON',
    )
    expect(getOpenStatus(lateBar, new Date(2026, 5, 13, 2, 30)).status).toBe('CLOSED')
  })

  it('returns unknown without periods', () => {
    expect(getOpenStatus({}, WEDNESDAY_8PM).status).toBe('UNKNOWN')
  })
})

describe('meetTimeDate', () => {
  it('returns the current moment (to the minute) for "now"', () => {
    const now = new Date(2026, 5, 10, 18, 15)
    expect(meetTimeDate({ mode: 'now' }, now).getTime()).toBe(new Date(now).setSeconds(0, 0))
  })

  it('uses a picked local date and time', () => {
    const target = meetTimeDate({ mode: 'at', value: '2026-06-13T19:30' })
    expect(target.getFullYear()).toBe(2026)
    expect(target.getMonth()).toBe(5)
    expect(target.getDate()).toBe(13)
    expect(target.getHours()).toBe(19)
    expect(target.getMinutes()).toBe(30)
  })

  it('falls back to now for an unreadable pick', () => {
    const now = new Date(2026, 5, 10, 18, 15)
    expect(meetTimeDate({ mode: 'at', value: '' }, now).getTime()).toBe(
      new Date(now).setSeconds(0, 0),
    )
  })
})

describe('rankVenues — open-when-we-meet', () => {
  const openVenue = venue('open', { a: 600, b: 600, c: 600, d: 600 }, {
    regularOpeningHours: days(11, 24),
  })
  const closingSoon = venue('closing-soon', { a: 600, b: 600, c: 600, d: 600 }, {
    regularOpeningHours: days(11, 21),
  })
  const closed = venue('closed', { a: 600, b: 600, c: 600, d: 600 }, {
    regularOpeningHours: days(11, 19),
  })

  it('keeps open venues ahead of closing and closed ones', () => {
    const ranked = rankVenues({
      venues: [closed, closingSoon, openVenue],
      participants: group,
      mode: 'MAJORITY_RULES',
      now: WEDNESDAY_8PM,
    })
    expect(ranked.map((v) => v.id)).toEqual(['open', 'closing-soon', 'closed'])
    expect(ranked[0].openStatus).toBe('OPEN')
    expect(ranked[1].openStatus).toBe('CLOSES_SOON')
    expect(ranked[2].openStatus).toBe('CLOSED')
  })
})

/* ------------------------------------------------------------------ *
 * Robustness
 * ------------------------------------------------------------------ */

describe('rankVenues — edge cases', () => {
  it('returns nothing without venues or participants', () => {
    expect(rankVenues({ venues: [], participants: group, mode: 'MAJORITY_RULES' })).toEqual([])
    expect(
      rankVenues({ venues: [venue('x', nearForThree)], participants: [], mode: 'MAJORITY_RULES' }),
    ).toEqual([])
  })

  it('fills a missing matrix leg with the worst known time instead of zero', () => {
    const times = resolveTravelTimes({ a: 300, b: 600 }, group)
    expect(times).toHaveLength(4)
    expect(times[2]).toBe(600)
    expect(times[3]).toBe(600)
    expect(resolveTravelTimes(undefined, group)).toEqual([1800, 1800, 1800, 1800])
  })

  it('still scores when every leg is missing', () => {
    const ranked = rankVenues({
      venues: [venue('empty-matrix', {})],
      participants: group,
      mode: 'EQUAL_FAIRNESS',
      now: WEDNESDAY_8PM,
    })
    expect(ranked).toHaveLength(1)
    expect(ranked[0].weightedScore).toBeGreaterThan(0)
    expect(ranked[0].totalTimeSec).toBe(7200)
  })
})
