import { describe, expect, it } from 'vitest'
import type { Env, PagesFunction } from '../_lib/http'
import { onRequest as groups } from './groups'
import { onRequest as decide } from './groups/decide'
import { onRequest as join } from './groups/join'

const call = (handler: PagesFunction, request: Request, env: Env = {}) =>
  handler({ request, env, params: {} })

const jsonRequest = (path: string, body: unknown, method = 'POST') =>
  new Request(`https://vennspot.test${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  })

const person = (id: string, label: string, lat = 12.97, lng = 77.6) => ({
  id,
  label,
  lat,
  lng,
  profile: 'driving-car',
  weight: 1,
  color: '#f97316',
})

const createGroup = async (participants = [person('a', 'You'), person('b', 'Rahul')]) => {
  const response = await call(
    groups,
    jsonRequest('/api/groups', {
      mood: 'FOOD',
      fairness: 'EQUAL_FAIRNESS',
      metroFriendly: true,
      meetTime: { mode: 'at', value: '2026-06-13T19:00' },
      participants,
    }),
  )
  const body = (await response.json()) as {
    group: { id: string; participants: Array<{ id: string }> }
    url: string
  }
  return { response, body }
}

const readGroup = async (id: string) =>
  call(groups, new Request(`https://vennspot.test/api/groups?id=${id}`))

describe('/api/groups', () => {
  it('creates a group and returns a /join/:id link', async () => {
    const { response, body } = await createGroup()

    expect(response.status).toBe(201)
    expect(body.group.id).toMatch(/^[a-z0-9]{4,16}$/)
    expect(body.url).toBe(`https://vennspot.test/join/${body.group.id}`)
    expect(body.group.participants).toHaveLength(2)
    expect(body.group).toMatchObject({
      mood: 'FOOD',
      fairness: 'EQUAL_FAIRNESS',
      metroFriendly: true,
      meetTime: { mode: 'at', value: '2026-06-13T19:00' },
    })

    const readBack = await call(
      groups,
      new Request(`https://vennspot.test/api/groups?id=${body.group.id}`),
    )
    expect(readBack.status).toBe(200)
    expect(
      ((await readBack.json()) as { group: { participants: unknown[] } }).group.participants,
    ).toHaveLength(2)
  })

  it('appends a friend who adds their location', async () => {
    const { body } = await createGroup()

    const joined = await call(
      join,
      jsonRequest('/api/groups/join', {
        id: body.group.id,
        participant: person('c', 'Priya', 12.9121, 77.6446),
      }),
    )
    expect(joined.status).toBe(200)

    const group = ((await joined.json()) as {
      group: { participants: Array<{ id: string; lat: number }> }
    }).group
    expect(group.participants.map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
    expect(group.participants[2].lat).toBeCloseTo(12.9121)

    const readBack = await call(
      groups,
      new Request(`https://vennspot.test/api/groups?id=${body.group.id}`),
    )
    const stored = ((await readBack.json()) as {
      group: { participants: Array<{ id: string }> }
    }).group
    expect(stored.participants.map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
  })

  it('replaces the shared plan on PUT so other devices get it', async () => {
    const { body } = await createGroup()

    const updated = await call(
      groups,
      jsonRequest(
        '/api/groups',
        {
          id: body.group.id,
          mood: 'DRINKS',
          fairness: 'MAJORITY_RULES',
          metroFriendly: false,
          meetTime: { mode: 'now' },
          participants: [
            person('a', 'You', 12.9, 77.5),
            person('b', 'Rahul', 12.98, 77.64),
            person('c', 'Priya', 12.91, 77.64),
          ],
        },
        'PUT',
      ),
    )
    expect(updated.status).toBe(200)

    const readBack = (await (await readGroup(body.group.id)).json()) as {
      group: {
        mood: string
        fairness: string
        metroFriendly: boolean
        meetTime: unknown
        participants: Array<{ id: string; lat: number }>
      }
    }
    expect(readBack.group).toMatchObject({
      mood: 'DRINKS',
      fairness: 'MAJORITY_RULES',
      metroFriendly: false,
      meetTime: { mode: 'now' },
    })
    expect(readBack.group.participants.map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
    expect(readBack.group.participants[1].lat).toBeCloseTo(12.98)
  })

  it('rejects a PUT for an unknown invite or with a bad plan', async () => {
    const { body } = await createGroup()

    const missing = await call(
      groups,
      jsonRequest(
        '/api/groups',
        {
          id: 'zzzzzzz',
          mood: 'FOOD',
          fairness: 'MAJORITY_RULES',
          participants: [person('a', 'You')],
        },
        'PUT',
      ),
    )
    expect(missing.status).toBe(404)

    const badPlan = await call(
      groups,
      jsonRequest(
        '/api/groups',
        { id: body.group.id, mood: 'PARTY', fairness: 'MAJORITY_RULES', participants: [] },
        'PUT',
      ),
    )
    expect(badPlan.status).toBe(400)

    // The stored plan is untouched by the rejected write.
    const readBack = (await (await readGroup(body.group.id)).json()) as {
      group: { mood: string }
    }
    expect(readBack.group.mood).toBe('FOOD')
  })

  it('locks a decided spot into the shared plan', async () => {
    const { body } = await createGroup()

    const decided = await call(
      decide,
      jsonRequest('/api/groups/decide', {
        id: body.group.id,
        decision: {
          venueId: 'ChIJ-toit',
          name: 'Toit Brewpub',
          address: 'Indiranagar',
          lat: 12.9783,
          lng: 77.637,
        },
      }),
    )
    expect(decided.status).toBe(200)

    const readBack = (await (await readGroup(body.group.id)).json()) as {
      group: { decision: { venueId: string; name: string; lat: number } | null }
    }
    expect(readBack.group.decision?.venueId).toBe('ChIJ-toit')
    expect(readBack.group.decision?.name).toBe('Toit Brewpub')
    expect(readBack.group.decision?.lat).toBeCloseTo(12.9783)

    const cleared = await call(
      decide,
      jsonRequest('/api/groups/decide', { id: body.group.id, decision: null }),
    )
    expect(cleared.status).toBe(200)
    const afterClear = (await (await readGroup(body.group.id)).json()) as {
      group: { decision: unknown }
    }
    expect(afterClear.group.decision).toBeNull()
  })

  it('rejects a decision without a venue, and unknown plans', async () => {
    const { body } = await createGroup()

    const bad = await call(
      decide,
      jsonRequest('/api/groups/decide', { id: body.group.id, decision: { name: 'Nowhere' } }),
    )
    expect(bad.status).toBe(400)

    const missing = await call(
      decide,
      jsonRequest('/api/groups/decide', {
        id: 'zzzzzzz',
        decision: { venueId: 'v1', name: 'Nowhere' },
      }),
    )
    expect(missing.status).toBe(404)
  })

  it('keeps a plan name on the shared group', async () => {
    const { body } = await createGroup()
    const renamed = await call(
      groups,
      jsonRequest(
        '/api/groups',
        {
          id: body.group.id,
          title: 'Friday dinner',
          mood: 'FOOD',
          fairness: 'EQUAL_FAIRNESS',
          metroFriendly: true,
          meetTime: { mode: 'now' },
          participants: [person('a', 'You'), person('b', 'Rahul')],
          decision: null,
        },
        'PUT',
      ),
    )
    expect(renamed.status).toBe(200)
    const readBack = (await (await readGroup(body.group.id)).json()) as {
      group: { title?: string }
    }
    expect(readBack.group.title).toBe('Friday dinner')
  })

  it('stops a seventh person from joining', async () => {
    const { body } = await createGroup(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => person(id, `P ${id}`)),
    )

    const joined = await call(
      join,
      jsonRequest('/api/groups/join', {
        id: body.group.id,
        participant: person('g', 'Extra'),
      }),
    )
    expect(joined.status).toBe(409)
  })

  it('rejects unknown invites and bad payloads', async () => {
    const missing = await call(
      groups,
      new Request('https://vennspot.test/api/groups?id=zzzzzzz'),
    )
    expect(missing.status).toBe(404)

    const badJoin = await call(
      join,
      jsonRequest('/api/groups/join', {
        id: 'zzzzzzz',
        participant: person('c', 'Priya'),
      }),
    )
    expect(badJoin.status).toBe(404)

    const noLocation = await call(
      join,
      jsonRequest('/api/groups/join', {
        id: 'zzzzzzz',
        participant: { id: 'c', label: 'Priya' },
      }),
    )
    expect(noLocation.status).toBe(404)

    const badCreate = await call(
      groups,
      jsonRequest('/api/groups', { mood: 'FOOD', fairness: 'NOPE', participants: [] }),
    )
    expect(badCreate.status).toBe(400)
  })
})
