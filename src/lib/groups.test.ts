import { describe, expect, it } from 'vitest'
import { MAX_PARTICIPANTS, type Participant } from '@/types'
import { mergeGroupParticipants, newParticipantId, planSignature } from './groups'

const person = (id: string, label = id): Participant => ({
  id,
  label,
  lat: 12.97,
  lng: 77.6,
  profile: 'driving-car',
  weight: 1,
  color: '#f97316',
})

describe('mergeGroupParticipants', () => {
  it('appends members this browser has not seen', () => {
    const merged = mergeGroupParticipants([person('a')], [person('a'), person('b', 'Priya')])
    expect(merged.map((entry) => entry.id)).toEqual(['a', 'b'])
    expect(merged[1].label).toBe('Priya')
  })

  it('keeps local edits to people already on screen', () => {
    const local = [{ ...person('a'), label: 'Me (edited)' }]
    const merged = mergeGroupParticipants(local, [person('a', 'You')])
    expect(merged[0].label).toBe('Me (edited)')
  })

  it('returns the same array when nothing is new', () => {
    const local = [person('a')]
    expect(mergeGroupParticipants(local, [person('a')])).toBe(local)
  })

  it('does not resurrect someone removed on this device', () => {
    const merged = mergeGroupParticipants([person('a')], [person('a'), person('b')], new Set(['b']))
    expect(merged.map((entry) => entry.id)).toEqual(['a'])
  })

  it('never exceeds the participant cap', () => {
    const local = Array.from({ length: MAX_PARTICIPANTS }, (_, index) => person(`p${index}`))
    const merged = mergeGroupParticipants(local, [person('extra')])
    expect(merged).toHaveLength(MAX_PARTICIPANTS)
  })
})

describe('planSignature', () => {
  const plan = {
    participants: [person('a'), person('b')],
    mood: 'FOOD' as const,
    fairness: 'MAJORITY_RULES' as const,
    metroFriendly: false,
    meetTime: { mode: 'now' as const },
  }

  it('is stable regardless of participant order', () => {
    expect(
      planSignature({ ...plan, participants: [person('b'), person('a')] }),
    ).toBe(planSignature(plan))
  })

  it('changes when the plan changes', () => {
    const base = planSignature(plan)
    expect(planSignature({ ...plan, mood: 'DRINKS' })).not.toBe(base)
    expect(planSignature({ ...plan, metroFriendly: true })).not.toBe(base)
    expect(planSignature({ ...plan, meetTime: { mode: 'at', value: '2026-06-13T19:00' } })).not.toBe(
      base,
    )
    expect(
      planSignature({ ...plan, participants: [person('a'), person('b'), person('c')] }),
    ).not.toBe(base)
  })
})

describe('newParticipantId', () => {
  it('is unique per call', () => {
    const ids = new Set(Array.from({ length: 20 }, () => newParticipantId()))
    expect(ids.size).toBe(20)
  })
})
