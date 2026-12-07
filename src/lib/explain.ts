import { formatDuration } from './geo'
import type { Participant, RankedVenue } from '@/types'

export interface PickExplanation {
  headline: string
  detail: string
}

/**
 * The winner card currently shows an opaque 0–100 score. This turns the same
 * numbers into one defensible sentence for the group chat: the worst commute,
 * and who the pick actually saves time for versus the runner-up.
 */
export function explainPick(
  ranked: RankedVenue[],
  participants: Participant[],
): PickExplanation | null {
  if (ranked.length === 0 || participants.length === 0) return null

  const top = ranked[0]
  const headline = `Nobody travels more than ${formatDuration(top.maxTimeSec)}`

  const runner = ranked[1]
  if (!runner) {
    return { headline, detail: 'The only spot that matched this search.' }
  }

  let best: { label: string; saving: number } | null = null
  for (const participant of participants) {
    const topSeconds = top.travelTimesSec[participant.id]
    const runnerSeconds = runner.travelTimesSec[participant.id]
    if (typeof topSeconds !== 'number' || typeof runnerSeconds !== 'number') continue

    const saving = runnerSeconds - topSeconds
    if (saving > 0 && (!best || saving > best.saving)) {
      best = { label: participant.label, saving }
    }
  }

  return {
    headline,
    detail: best
      ? `${best.label} saves ${formatDuration(best.saving)} versus ${runner.name}.`
      : `Edges out ${runner.name} on fairness and rating.`,
  }
}
