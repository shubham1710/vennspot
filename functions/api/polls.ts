import type { GroupPoll } from '../../src/types'
import { readGroup, writeGroup } from '../_lib/groups'
import { json, type PagesFunction } from '../_lib/http'
import {
  createPollId,
  emptyVotes,
  isFairness,
  isMood,
  normalizeParticipants,
  normalizeVenues,
  pollExpiry,
  readPoll,
  writePoll,
} from '../_lib/polls'

const isPollId = (value: string) => /^[a-z0-9]{4,16}$/.test(value)

/**
 * POST /api/polls — save the top 5 picks and get a shareable link.
 * GET  /api/polls?id=abc — read the poll and its current tallies.
 */
export const onRequest: PagesFunction = async ({ request, env }) => {
  const url = new URL(request.url)

  if (request.method === 'GET') {
    const id = url.searchParams.get('id') ?? ''
    if (!isPollId(id)) return json({ error: 'A poll id is required.' }, 400)

    const poll = await readPoll(env, id)
    if (!poll) return json({ error: 'This poll has expired or never existed.' }, 404)
    return json({ poll })
  }

  if (request.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return json({ error: 'Send a JSON body.' }, 400)

  const mood = isMood(body.mood) ? body.mood : null
  if (!mood) return json({ error: 'Unknown mood.' }, 400)

  const fairness = isFairness(body.fairness) ? body.fairness : null
  if (!fairness) return json({ error: 'Unknown fairness mode.' }, 400)

  const participants = normalizeParticipants(body.participants)
  if (!participants) return json({ error: 'Send 1–6 valid participants.' }, 400)

  const venues = normalizeVenues(body.venues, participants)
  if (!venues) return json({ error: 'Send 1–5 valid venues.' }, 400)

  const groupId =
    typeof body.groupId === 'string' && /^[a-z0-9]{4,16}$/.test(body.groupId)
      ? body.groupId
      : undefined

  const poll: GroupPoll = {
    id: createPollId(),
    createdAt: new Date().toISOString(),
    expiresAt: pollExpiry(),
    mood,
    fairness,
    participants,
    venues,
    votes: emptyVotes(venues),
    ...(groupId ? { groupId } : {}),
  }

  await writePoll(env, poll)

  // Hang the poll on the shared plan, so anyone opening the /join/:id link
  // sees this vote instead of starting another one.
  if (groupId) {
    const group = await readGroup(env, groupId)
    if (group) await writeGroup(env, { ...group, pollId: poll.id })
  }

  return json({ poll, url: `${url.origin}/poll/${poll.id}` }, 201)
}
