import { json, type PagesFunction } from '../../_lib/http'
import { readPoll, recordVote } from '../../_lib/polls'

/**
 * POST /api/polls/vote — { id, venueId, vote: "up" | "veto" | null, previous? }.
 * Zero-login: the browser remembers its own vote in localStorage, and sends it
 * back as `previous` so a switch or a retraction moves the tally instead of
 * stacking a second vote.
 */
export const onRequest: PagesFunction = async ({ request, env }) => {
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  const venueId = typeof body?.venueId === 'string' ? body.venueId.trim() : ''
  const vote = body?.vote ?? null
  const previous = body?.previous ?? null

  if (!id || !venueId) return json({ error: 'id and venueId are required.' }, 400)
  if (vote !== 'up' && vote !== 'veto' && vote !== null) {
    return json({ error: 'vote must be "up", "veto" or null.' }, 400)
  }
  if (previous !== null && previous !== 'up' && previous !== 'veto') {
    return json({ error: 'previous must be "up", "veto" or null.' }, 400)
  }

  const poll = await readPoll(env, id)
  if (!poll) return json({ error: 'This poll has expired or never existed.' }, 404)
  if (!poll.venues.some((venue) => venue.id === venueId)) {
    return json({ error: 'That venue is not part of this poll.' }, 400)
  }

  return json({ poll: await recordVote(env, poll, venueId, vote, previous) })
}
