import {
  FAIRNESS_LABELS,
  MOOD_TYPES,
  type FairnessMode,
  type GroupDecision,
  type GroupInvite,
  type MoodType,
  type Participant,
} from '../../src/types'
import { json, type PagesFunction } from '../_lib/http'
import {
  createGroupId,
  groupExpiry,
  normalizeDecision,
  normalizeMeetTime,
  normalizeParticipants,
  normalizeTitle,
  readGroup,
  writeGroup,
} from '../_lib/groups'

const isGroupId = (value: string) => /^[a-z0-9]{4,16}$/.test(value)

interface PlanInput {
  title?: string
  mood: MoodType
  fairness: FairnessMode
  metroFriendly: boolean
  meetTime: GroupInvite['meetTime']
  participants: Participant[]
  decision: GroupDecision | null
}

/** Validates the shared plan carried by create (POST) and sync (PUT). */
function readPlan(body: Record<string, unknown>): PlanInput | string {
  const mood =
    typeof body.mood === 'string' && body.mood in MOOD_TYPES
      ? (body.mood as MoodType)
      : null
  if (!mood) return 'Unknown mood.'

  const fairness =
    typeof body.fairness === 'string' && body.fairness in FAIRNESS_LABELS
      ? (body.fairness as FairnessMode)
      : null
  if (!fairness) return 'Unknown fairness mode.'

  const participants = normalizeParticipants(body.participants)
  if (!participants) return 'Send 1–6 valid participants.'

  return {
    title: normalizeTitle(body.title),
    mood,
    fairness,
    metroFriendly: body.metroFriendly === true,
    meetTime: normalizeMeetTime(body.meetTime),
    participants,
    decision: normalizeDecision(body.decision),
  }
}

/**
 * POST /api/groups — save the current plan and get a /join/:id invite link.
 * PUT  /api/groups — replace the shared plan (every device polls this).
 * GET  /api/groups?id=abc — read the plan and everyone who has joined.
 */
export const onRequest: PagesFunction = async ({ request, env }) => {
  const url = new URL(request.url)

  if (request.method === 'GET') {
    const id = url.searchParams.get('id') ?? ''
    if (!isGroupId(id)) return json({ error: 'A group id is required.' }, 400)

    const group = await readGroup(env, id)
    if (!group) return json({ error: 'This invite has expired or never existed.' }, 404)
    return json({ group })
  }

  if (request.method === 'PUT') {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return json({ error: 'Send a JSON body.' }, 400)

    const id = typeof body.id === 'string' ? body.id.trim() : ''
    if (!isGroupId(id)) return json({ error: 'A group id is required.' }, 400)

    const group = await readGroup(env, id)
    if (!group) return json({ error: 'This invite has expired or never existed.' }, 404)

    const plan = readPlan(body)
    if (typeof plan === 'string') return json({ error: plan }, 400)

    const updated: GroupInvite = { ...group, ...plan }
    await writeGroup(env, updated)

    return json({ group: updated })
  }

  if (request.method !== 'POST') return json({ error: 'Use GET, POST or PUT.' }, 405)

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return json({ error: 'Send a JSON body.' }, 400)

  const plan = readPlan(body)
  if (typeof plan === 'string') return json({ error: plan }, 400)

  const group: GroupInvite = {
    id: createGroupId(),
    createdAt: new Date().toISOString(),
    expiresAt: groupExpiry(),
    ...plan,
  }

  await writeGroup(env, group)

  return json({ group, url: `${url.origin}/join/${group.id}` }, 201)
}
