import { MAX_PARTICIPANTS } from '../../../src/types'
import { json, type PagesFunction } from '../../_lib/http'
import { normalizeParticipant, readGroup, writeGroup } from '../../_lib/groups'

/**
 * POST /api/groups/join — { id, participant: { label, lat, lng, profile } }.
 * Appends the friend to the shared group so every open tab picks them up.
 */
export const onRequest: PagesFunction = async ({ request, env }) => {
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  if (!id) return json({ error: 'A group id is required.' }, 400)

  const group = await readGroup(env, id)
  if (!group) return json({ error: 'This invite has expired or never existed.' }, 404)

  if (group.participants.length >= MAX_PARTICIPANTS) {
    return json({ error: `This group already has ${MAX_PARTICIPANTS} people.` }, 409)
  }

  const participant = normalizeParticipant(body?.participant, group.participants.length)
  if (!participant) {
    return json({ error: 'Send a participant with a valid location.' }, 400)
  }
  if (group.participants.some((person) => person.id === participant.id)) {
    return json({ error: 'That person is already in the group.' }, 409)
  }

  const updated = { ...group, participants: [...group.participants, participant] }
  await writeGroup(env, updated)

  return json({ group: updated })
}
