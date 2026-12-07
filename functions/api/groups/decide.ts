import { json, type PagesFunction } from '../../_lib/http'
import { normalizeDecision, readGroup, writeGroup } from '../../_lib/groups'

/**
 * POST /api/groups/decide — { id, decision: { venueId, name, lat?, lng? } }.
 * Locks the agreed spot into the shared plan, so a poll winner can be posted
 * back to every phone without sending the whole plan again.
 */
export const onRequest: PagesFunction = async ({ request, env }) => {
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  if (!id) return json({ error: 'A group id is required.' }, 400)

  const group = await readGroup(env, id)
  if (!group) return json({ error: 'This invite has expired or never existed.' }, 404)

  if (body?.decision === null) {
    const cleared = { ...group, decision: null }
    await writeGroup(env, cleared)
    return json({ group: cleared })
  }

  const decision = normalizeDecision(body?.decision)
  if (!decision) {
    return json({ error: 'Send a decision with a venue id and name.' }, 400)
  }

  const updated = { ...group, decision }
  await writeGroup(env, updated)

  return json({ group: updated })
}
