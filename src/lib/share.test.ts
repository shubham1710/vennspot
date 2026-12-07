import { describe, expect, it } from 'vitest'
import type { Participant, RankedVenue } from '@/types'
import { buildWhatsAppText, decodeShareState, encodeShareState } from './share'

const person = (overrides: Partial<Participant> = {}): Participant => ({
  id: 'a',
  label: 'Anu',
  lat: 12.9716,
  lng: 77.5946,
  profile: 'driving-car',
  weight: 1,
  color: '#f97316',
  ...overrides,
})

describe('URL state', () => {
  it('round-trips the group and controls', () => {
    const hash = encodeShareState({
      participants: [
        person(),
        person({ label: 'Rahul', lat: 12.9121, lng: 77.6446, profile: 'cycling-regular' }),
        person({ label: 'Priya', lat: 12.9352, lng: 77.6245, profile: 'foot-walking', weight: 2 }),
      ],
      mood: 'FOOD',
      fairness: 'EQUAL_FAIRNESS',
      metroFriendly: true,
      meetTime: { mode: 'at', value: '2026-06-13T19:00' },
      selectedVenueId: 'mock-toit',
    })

    const decoded = decodeShareState(`#${hash}`)
    expect(decoded).not.toBeNull()
    expect(decoded?.participants.map((p) => p.label)).toEqual(['Anu', 'Rahul', 'Priya'])
    expect(decoded?.participants[1]).toMatchObject({
      lat: 12.9121,
      lng: 77.6446,
      profile: 'cycling-regular',
    })
    expect(decoded?.participants[2].weight).toBe(2)
    expect(decoded?.mood).toBe('FOOD')
    expect(decoded?.fairness).toBe('EQUAL_FAIRNESS')
    expect(decoded?.metroFriendly).toBe(true)
    expect(decoded?.meetTime).toEqual({ mode: 'at', value: '2026-06-13T19:00' })
    expect(decoded?.selectedVenueId).toBe('mock-toit')
  })

  it('carries the shared group id so another device joins the same plan', () => {
    const hash = encodeShareState({
      participants: [person()],
      mood: 'CHILL',
      fairness: 'MAJORITY_RULES',
      metroFriendly: false,
      meetTime: { mode: 'now' },
      selectedVenueId: null,
      group: 'k4m9x2p',
    })

    expect(hash).toContain('g=k4m9x2p')
    expect(decodeShareState(`#${hash}`)?.group).toBe('k4m9x2p')
    expect(decodeShareState('#p=12.9,77.6,Anu&g=BAD%20ID')?.group).toBeNull()
    expect(decodeShareState('#p=12.9,77.6,Anu&g=NOTAVALIDGROUPID')?.group).toBeNull()
    expect(decodeShareState('#p=12.9,77.6,Anu')?.group).toBeNull()
  })

  it('keeps labels with commas, emoji and percent signs intact', () => {
    const label = 'Rahul, 🚗 & 50% off'
    const decoded = decodeShareState(
      `#${encodeShareState({
        participants: [person({ label })],
        mood: 'CHILL',
        fairness: 'MAJORITY_RULES',
        metroFriendly: false,
        meetTime: { mode: 'now' },
        selectedVenueId: null,
      })}`,
    )
    expect(decoded?.participants[0].label).toBe(label)
  })

  it('shares nothing before anyone is added', () => {
    expect(
      encodeShareState({
        participants: [],
        mood: 'CHILL',
        fairness: 'MAJORITY_RULES',
        metroFriendly: false,
        meetTime: { mode: 'now' },
        selectedVenueId: null,
      }),
    ).toBe('')
    expect(decodeShareState('')).toBeNull()
    expect(decodeShareState('#m=FOOD')).toBeNull()
  })

  it('drops malformed pins and sanitises unknown values', () => {
    const decoded = decodeShareState('#p=not,a,pin&p=12.9,77.6,Anu,teleport,9&m=PARTY&f=WHATEVER')
    expect(decoded?.participants).toHaveLength(1)
    expect(decoded?.participants[0].profile).toBe('driving-car')
    expect(decoded?.participants[0].weight).toBe(3)
    expect(decoded?.mood).toBe('CHILL')
    expect(decoded?.fairness).toBe('MAJORITY_RULES')
  })

  it('caps a shared group at six people', () => {
    const many = Array.from({ length: 9 }, (_, index) => person({ label: `F${index}` }))
    const decoded = decodeShareState(
      `#${encodeShareState({
        participants: many,
        mood: 'CHILL',
        fairness: 'MAJORITY_RULES',
        metroFriendly: false,
        meetTime: { mode: 'now' },
        selectedVenueId: null,
      })}`,
    )
    expect(decoded?.participants).toHaveLength(6)
  })
})

describe('WhatsApp text', () => {
  const venue: RankedVenue = {
    id: 'v1',
    name: 'Toit Brewpub',
    address: 'Indiranagar, Bengaluru',
    lat: 12.9783,
    lng: 77.637,
    rating: 4.4,
    userRatingCount: 9840,
    googleMapsUri: 'https://www.google.com/maps/search/?api=1&query=12.9783,77.637',
    travelTimesSec: { a: 960, b: 1140 },
    totalTimeSec: 2100,
    maxTimeSec: 1140,
    weightedScore: 88.2,
    fairnessScore: 91,
    ratingScore: 84,
    metroBonus: 0,
    openStatus: 'OPEN',
  }

  it('formats each pick the way the spec shows it', () => {
    const text = buildWhatsAppText({
      venues: [venue],
      participants: [person(), person({ id: 'b', label: 'Rahul', profile: 'cycling-regular' })],
      mood: 'DRINKS',
      fairness: 'MAJORITY_RULES',
      shareUrl: 'https://vennspot.example/#p=abc',
    })

    expect(text).toContain('*Toit Brewpub* (4.4★ · 9.8k reviews)')
    expect(text).toContain('🚗 Anu: 16m | 🛵 Rahul: 19m')
    expect(text).toContain('https://www.google.com/maps/search/?api=1&query=12.9783,77.637')
    expect(text).toContain('Open the live map: https://vennspot.example/#p=abc')
  })

  it('marks estimated modes so a metro guess is not read as a live route', () => {
    const text = buildWhatsAppText({
      venues: [venue],
      participants: [person(), person({ id: 'b', label: 'Rahul', profile: 'transit' })],
      mood: 'DRINKS',
      fairness: 'MAJORITY_RULES',
      shareUrl: '',
      estimated: ['transit'],
    })

    expect(text).toContain('🚇 Rahul: ~19m')
    expect(text).toContain('🚗 Anu: 16m')
  })

  it('is empty when there is nothing to share', () => {
    expect(
      buildWhatsAppText({
        venues: [],
        participants: [person()],
        mood: 'CHILL',
        fairness: 'MAJORITY_RULES',
        shareUrl: '',
      }),
    ).toBe('')
  })
})
