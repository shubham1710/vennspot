import {
  MAX_PARTICIPANTS,
  type FairnessMode,
  type GroupDecision,
  type MeetTimeOption,
  type MoodType,
  type Participant,
} from '@/types'

/** The mutable part of a meetup, shared by the group store and every device. */
export interface PlanSnapshot {
  participants: Participant[]
  mood: MoodType
  fairness: FairnessMode
  metroFriendly: boolean
  meetTime: MeetTimeOption
  /** Optional plan name, e.g. "Friday dinner". */
  title?: string
  /** The spot everyone agreed on, if one is locked in. */
  decision?: GroupDecision | null
}

/** Stable fingerprint of a plan, used to skip no-op syncs and avoid loops. */
export function planSignature(plan: PlanSnapshot): string {
  const people = [...plan.participants]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((person) =>
      [
        person.id,
        person.label,
        person.lat.toFixed(5),
        person.lng.toFixed(5),
        person.profile,
        person.weight,
        person.color,
      ].join(':'),
    )

  return JSON.stringify({
    people,
    mood: plan.mood,
    fairness: plan.fairness,
    metro: plan.metroFriendly,
    meet: plan.meetTime,
    title: plan.title ?? '',
    decision: plan.decision ? [plan.decision.venueId, plan.decision.decidedAt] : null,
  })
}

/**
 * Adds members this browser has not seen yet, keeping local edits intact.
 * Returns the same array when nothing is new, so callers do not re-fetch.
 */
export function mergeGroupParticipants(
  current: Participant[],
  incoming: Participant[],
  blocked: ReadonlySet<string> = new Set(),
): Participant[] {
  const known = new Set(current.map((person) => person.id))
  const missing = incoming.filter(
    (person) => !known.has(person.id) && !blocked.has(person.id),
  )

  if (missing.length === 0) return current
  return [...current, ...missing].slice(0, MAX_PARTICIPANTS)
}

let sequence = 0

/** Id for a person added through an invite link. */
export function newParticipantId(): string {
  sequence += 1
  return `p-${Date.now().toString(36)}-${sequence.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`
}
