import { describe, expect, it } from 'vitest'
import { haversineMeters } from '../../src/lib/geo'
import { findNearestMetro } from '../../src/lib/metro'
import { estimateTransitSeconds } from './transit'

const koramangala = { lat: 12.9352, lng: 77.6245 }
const whitefield = { lat: 12.9698, lng: 77.7499 }

describe('estimateTransitSeconds', () => {
  it('beats walking on a long cross-city trip', () => {
    const walking = haversineMeters(koramangala, whitefield) / 1.25
    const transit = estimateTransitSeconds(koramangala, whitefield)

    expect(transit).toBeGreaterThan(5 * 60)
    expect(transit).toBeLessThan(walking)
  })

  it('treats a short hop as a walk, not a ride', () => {
    const near = { lat: koramangala.lat + 0.004, lng: koramangala.lng + 0.004 }
    expect(estimateTransitSeconds(koramangala, near)).toBeLessThan(10 * 60)
  })

  it('picks a Bengaluru station for a Bengaluru address', () => {
    const nearest = findNearestMetro(koramangala)
    expect(nearest?.city).toBe('Bengaluru')
    expect(nearest?.distanceMeters ?? Infinity).toBeLessThan(5000)
  })

  it('never returns a negative or zero time', () => {
    expect(estimateTransitSeconds(koramangala, koramangala)).toBeGreaterThanOrEqual(60)
  })
})
