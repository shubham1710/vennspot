import type { GroupPoll, PollVote } from '@/types'

export type VoteKind = 'up' | 'veto'

const keyFor = (pollId: string) => `vennspot:votes:${pollId}`

/** Votes this browser has already cast, so buttons stay one-tap-only. */
export function readMyVotes(pollId: string): Record<string, VoteKind> {
  try {
    const raw = window.localStorage.getItem(keyFor(pollId))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => value === 'up' || value === 'veto'),
    ) as Record<string, VoteKind>
  } catch {
    return {}
  }
}

/** Records this browser's choice; `null` retracts it again. */
export function saveMyVote(
  pollId: string,
  venueId: string,
  vote: VoteKind | null,
): Record<string, VoteKind> {
  const next = { ...readMyVotes(pollId) }
  if (vote) next[venueId] = vote
  else delete next[venueId]
  try {
    window.localStorage.setItem(keyFor(pollId), JSON.stringify(next))
  } catch {
    // Private mode / storage blocked: the vote still counts on the server.
  }
  return next
}

/** Net approval: 👍 minus 👎. */
export const tally = (votes: PollVote | undefined): number =>
  (votes?.up ?? 0) - (votes?.veto ?? 0)

export const voteCount = (poll: GroupPoll): number =>
  Object.values(poll.votes).reduce((sum, votes) => sum + votes.up + votes.veto, 0)

/** Highest net approval, then highest ranked score. */
export function leadingVenue(poll: GroupPoll) {
  return [...poll.venues].sort(
    (a, b) => tally(poll.votes[b.id]) - tally(poll.votes[a.id]) || b.score - a.score,
  )[0]
}
