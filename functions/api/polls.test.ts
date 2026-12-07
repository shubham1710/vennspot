import { describe, expect, it } from 'vitest'
import type { Env } from '../_lib/http'
import { POLL_TTL_SECONDS } from '../_lib/polls'
import { onRequest as groups } from './groups'
import { onRequest } from './polls'
import { onRequest as vote } from './polls/vote'

const payload = {
  mood: 'FOOD',
  fairness: 'MAJORITY_RULES',
  participants: [
    { id: 'a', label: 'You', profile: 'driving-car', color: '#f97316' },
    { id: 'b', label: 'Rahul', profile: 'cycling-regular', color: '#0ea5e9' },
  ],
  venues: [
    {
      id: 'v1',
      name: 'Meghana Foods',
      address: 'Koramangala',
      rating: 4.4,
      userRatingCount: 21000,
      googleMapsUri: 'https://www.google.com/maps/search/?api=1&query=12.93,77.62',
      score: 88.2,
      travelTimesSec: { a: 900, b: 1200, stranger: 5 },
    },
    {
      id: 'v2',
      name: 'Truffles',
      address: 'HSR Layout',
      rating: 4.3,
      userRatingCount: 9600,
      googleMapsUri: 'https://www.google.com/maps/search/?api=1&query=12.91,77.64',
      score: 81.5,
      travelTimesSec: { a: 1500, b: 780 },
    },
  ],
}

const post = (url: string, body: unknown) =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

async function create(env: Env = {}) {
  const response = await onRequest({ request: post('http://localhost/api/polls', payload), env })
  return { response, body: (await response.json()) as { poll: any; url: string; error?: string } }
}

const read = async (id: string, env: Env = {}) => {
  const response = await onRequest({
    request: new Request(`http://localhost/api/polls?id=${id}`),
    env,
  })
  return { response, body: (await response.json()) as { poll?: any; error?: string } }
}

const castVote = async (body: unknown, env: Env = {}) => {
  const response = await vote({ request: post('http://localhost/api/polls/vote', body), env })
  return { response, body: (await response.json()) as { poll?: any; error?: string } }
}

describe('/api/polls', () => {
  it('creates a poll with an empty tally and a shareable url', async () => {
    const { response, body } = await create()
    expect(response.status).toBe(201)
    expect(body.poll.id).toMatch(/^[a-z0-9]{7}$/)
    expect(body.url).toBe(`http://localhost/poll/${body.poll.id}`)
    expect(body.poll.votes).toEqual({ v1: { up: 0, veto: 0 }, v2: { up: 0, veto: 0 } })
    // Travel times for people outside the poll are dropped.
    expect(body.poll.venues[0].travelTimesSec).toEqual({ a: 900, b: 1200 })
  })

  it('reads a poll back and records votes', async () => {
    const { body } = await create()
    const id = body.poll.id

    const first = await castVote({ id, venueId: 'v1', vote: 'up' })
    expect(first.response.status).toBe(200)
    expect(first.body.poll.votes.v1).toEqual({ up: 1, veto: 0 })

    await castVote({ id, venueId: 'v1', vote: 'veto' })
    await castVote({ id, venueId: 'v1', vote: 'veto' })

    const stored = await read(id)
    expect(stored.response.status).toBe(200)
    expect(stored.body.poll.votes.v1).toEqual({ up: 1, veto: 2 })
  })

  it('switches and retracts a vote instead of stacking a second one', async () => {
    const { body } = await create()
    const id = body.poll.id

    await castVote({ id, venueId: 'v1', vote: 'up' })

    const switched = await castVote({ id, venueId: 'v1', vote: 'veto', previous: 'up' })
    expect(switched.body.poll.votes.v1).toEqual({ up: 0, veto: 1 })

    const undone = await castVote({ id, venueId: 'v1', vote: null, previous: 'veto' })
    expect(undone.body.poll.votes.v1).toEqual({ up: 0, veto: 0 })

    // A repeat of the same choice is a no-op, not a second vote.
    const repeated = await castVote({ id, venueId: 'v2', vote: 'up', previous: 'up' })
    expect(repeated.body.poll.votes.v2).toEqual({ up: 0, veto: 0 })

    // A stale `previous` never drives the tally below zero.
    const stale = await castVote({ id, venueId: 'v2', vote: null, previous: 'up' })
    expect(stale.body.poll.votes.v2).toEqual({ up: 0, veto: 0 })
  })

  it('hangs a group poll on the shared plan so joiners find it', async () => {
    const plan = {
      mood: 'FOOD',
      fairness: 'MAJORITY_RULES',
      metroFriendly: false,
      meetTime: { mode: 'now' },
      participants: [
        { id: 'a', label: 'You', lat: 12.9716, lng: 77.5946, profile: 'driving-car' },
        { id: 'b', label: 'Rahul', lat: 12.9352, lng: 77.6245, profile: 'cycling-regular' },
      ],
    }
    const created = await groups({ request: post('http://localhost/api/groups', plan), env: {} })
    const groupId = ((await created.json()) as { group: { id: string } }).group.id

    const pollResponse = await onRequest({
      request: post('http://localhost/api/polls', { ...payload, groupId }),
      env: {},
    })
    const poll = ((await pollResponse.json()) as { poll: { id: string } }).poll

    const readBack = await groups({
      request: new Request(`http://localhost/api/groups?id=${groupId}`),
      env: {},
    })
    const group = ((await readBack.json()) as { group: { pollId?: string } }).group
    expect(group.pollId).toBe(poll.id)

    // A later plan sync must not drop the poll again.
    await groups({
      request: new Request(`http://localhost/api/groups`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: groupId, ...plan }),
      }),
      env: {},
    })
    const afterSync = await groups({
      request: new Request(`http://localhost/api/groups?id=${groupId}`),
      env: {},
    })
    expect(((await afterSync.json()) as { group: { pollId?: string } }).group.pollId).toBe(poll.id)
  })

  it('rejects malformed creates', async () => {
    const cases = [
      { ...payload, mood: 'PARTY' },
      { ...payload, fairness: 'LUCKY_DRAW' },
      { ...payload, participants: payload.participants.slice(0, 0) },
      { ...payload, venues: payload.venues.slice(0, 0) },
      { ...payload, venues: Array.from({ length: 6 }, (_, i) => ({ ...payload.venues[0], id: `v${i}` })) },
    ]

    for (const body of cases) {
      const response = await onRequest({ request: post('http://localhost/api/polls', body), env: {} })
      expect(response.status).toBe(400)
    }
  })

  it('404s for unknown polls and 400s for a foreign venue', async () => {
    expect((await read('nothing')).response.status).toBe(404)

    const { body } = await create()
    const foreign = await castVote({ id: body.poll.id, venueId: 'not-here', vote: 'up' })
    expect(foreign.response.status).toBe(400)
    expect((await castVote({ id: body.poll.id, venueId: 'v1', vote: 'maybe' })).response.status).toBe(400)
    expect(
      (await castVote({ id: body.poll.id, venueId: 'v1', vote: 'up', previous: 'maybe' })).response
        .status,
    ).toBe(400)
  })

  it('stores polls in KV with a seven-day TTL when the binding exists', async () => {
    const store = new Map<string, string>()
    const puts: Array<{ key: string; ttl?: number }> = []
    const kv = {
      async get(key: string) {
        return store.get(key) ?? null
      },
      async put(key: string, value: string, options?: { expirationTtl?: number }) {
        store.set(key, value)
        puts.push({ key, ttl: options?.expirationTtl })
      },
    }

    const { body } = await create({ POLLS: kv })
    expect(store.has(`poll:${body.poll.id}`)).toBe(true)
    expect(puts[0]?.ttl).toBe(POLL_TTL_SECONDS)

    const stored = await read(body.poll.id, { POLLS: kv })
    expect(stored.body.poll?.venues).toHaveLength(2)
  })

  it('treats an expired poll as gone even if KV still holds it', async () => {
    const stale = {
      ...payload,
      id: 'stalepoll',
      createdAt: '2020-01-01T00:00:00.000Z',
      expiresAt: '2020-01-08T00:00:00.000Z',
      votes: {},
    }
    const kv = {
      async get() {
        return JSON.stringify(stale)
      },
      async put() {},
    }

    expect((await read('stalepoll', { POLLS: kv })).response.status).toBe(404)
  })
})
