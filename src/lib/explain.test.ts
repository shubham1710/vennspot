import { describe, expect, it } from 'vitest'
import type { Participant, RankedVenue } from '@/types'
import { explainPick } from './explain'

const person = (id: string, label: string): Participant => ({
  id,
  label,
  lat: 12.97,
  lng: 77.6,
  profile: 'driving-car',
  weight: 1,
  color: '#f97316',
})

const venue = (id: string, name: string, times: Record<string, number>): RankedVenue => {
  const values = Object.values(times)
  return {
    id,
    name,
    address: 'Bengaluru',
    lat: 12.97,
    lng: 77.6,
    rating: 4.4,
    userRatingCount: 1000,
    googleMapsUri: 'https://maps.google.com',
    travelTimesSec: times,
    totalTimeSec: values.reduce((sum, value) => sum + value, 0),
    maxTimeSec: Math.max(...values),
    weightedScore: 80,
    fairnessScore: 90,
    ratingScore: 80,
    metroBonus: 0,
    openStatus: 'OPEN',
  }
}

describe('explainPick', () => {
  it('names the worst commute and who the pick saves time for', () => {
    const explanation = explainPick(
      [
        venue('v1', 'Toit', { a: 900, b: 1080 }),
        venue('v2', 'Pecos', { a: 1500, b: 1320 }),
      ],
      [person('a', 'Anu'), person('b', 'Rahul')],
    )

    expect(explanation?.headline).toBe('Nobody travels more than 18m')
    expect(explanation?.detail).toBe('Anu saves 10m versus Pecos.')
  })

  it('handles a single venue', () => {
    const explanation = explainPick([venue('v1', 'Toit', { a: 600 })], [person('a', 'Anu')])
    expect(explanation?.detail).toBe('The only spot that matched this search.')
  })

  it('returns nothing without venues or people', () => {
    expect(explainPick([], [person('a', 'Anu')])).toBeNull()
    expect(explainPick([venue('v1', 'Toit', { a: 600 })], [])).toBeNull()
  })
})
