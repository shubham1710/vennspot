import { describe, expect, it } from 'vitest'
import { readLastPoll, readSession, rememberPoll, writeSession } from './session'

const fakeStore = () => {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

describe('session storage', () => {
  it('round-trips the working hash and invite id', () => {
    const store = fakeStore()
    writeSession({ hash: 'p=12.97,77.6,You&m=FOOD', inviteId: 'abc1234' }, store)

    const session = readSession(store)
    expect(session?.hash).toBe('p=12.97,77.6,You&m=FOOD')
    expect(session?.inviteId).toBe('abc1234')
  })

  it('remembers the last poll without dropping the group', () => {
    const store = fakeStore()
    writeSession({ hash: 'p=12.97,77.6,You', inviteId: 'abc1234' }, store)
    rememberPoll('poll123', store)

    expect(readLastPoll(store)).toBe('poll123')
    expect(readSession(store)?.hash).toBe('p=12.97,77.6,You')
    expect(readSession(store)?.inviteId).toBe('abc1234')
  })

  it('keeps the poll id when the working state changes', () => {
    const store = fakeStore()
    rememberPoll('poll123', store)
    writeSession({ hash: 'p=12.91,77.64,Rahul' }, store)

    expect(readSession(store)?.hash).toBe('p=12.91,77.64,Rahul')
    expect(readLastPoll(store)).toBe('poll123')
  })

  it('ignores junk or missing storage', () => {
    const store = fakeStore()
    store.setItem('vennspot:session:v1', 'not json')
    expect(readSession(store)).toBeNull()
    expect(readSession(null)).toBeNull()
  })
})
