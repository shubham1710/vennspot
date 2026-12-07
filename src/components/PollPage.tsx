import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, ExternalLink, MapPin } from 'lucide-react'
import { decideGroupVenue, fetchPoll, submitVote } from '@/lib/api'
import { formatDuration, formatReviewCount } from '@/lib/geo'
import {
  leadingVenue,
  readMyVotes,
  saveMyVote,
  voteCount,
  type VoteKind,
} from '@/lib/polls'
import {
  FAIRNESS_LABELS,
  MOOD_LABELS,
  PROFILE_LABELS,
  type GroupPoll,
  type PollVenue,
} from '@/types'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

const REFRESH_MS = 10_000

function Frame({ children, backHref = '/' }: { children: ReactNode; backHref?: string }) {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card/80 px-4 py-2.5 backdrop-blur">
        <a href={backHref} className="flex w-fit items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary text-base font-black text-primary-foreground">
            V
          </div>
          <div>
            <p className="text-base font-semibold leading-tight tracking-tight">VennSpot</p>
            <p className="text-[11px] leading-tight text-muted-foreground">
              The fairest place to meet
            </p>
          </div>
        </a>
      </header>
      <main className="mx-auto w-full max-w-2xl space-y-3 p-3 md:p-4">{children}</main>
    </div>
  )
}

function WinnerBanner({
  poll,
  locked,
  locking,
  onLock,
}: {
  poll: GroupPoll
  locked: boolean
  locking: boolean
  onLock: () => void
}) {
  const leader: PollVenue | undefined = leadingVenue(poll)
  const total = voteCount(poll)
  const leaderVotes = leader ? (poll.votes[leader.id] ?? { up: 0, veto: 0 }) : { up: 0, veto: 0 }

  return (
    <Card className="border-primary/30 bg-accent/40">
      <CardContent className="p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {total > 0 ? 'Leading spot' : 'Top pick, no votes yet'}
        </p>
        <p className="mt-0.5 text-lg font-semibold leading-tight">
          {leader ? leader.name : 'No venues in this poll'}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {total > 0
            ? `👍 ${leaderVotes.up} in · 👎 ${leaderVotes.veto} veto · ${total} vote${
                total === 1 ? '' : 's'
              } so far`
            : 'Share this link with the group and let everyone vote.'}
        </p>

        {poll.groupId && leader && (
          <div className="mt-2">
            {locked ? (
              <p className="text-[11px] font-medium text-emerald-700">
                Locked in the group plan ✓
              </p>
            ) : (
              <Button size="sm" variant="outline" onClick={onLock} disabled={locking}>
                {locking ? 'Locking…' : 'Lock this in the group plan'}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export function PollPage({ pollId }: { pollId: string }) {
  const [poll, setPoll] = useState<GroupPoll | null>(null)
  const [loading, setLoading] = useState(true)
  // Where "Back to VennSpot" goes: the poll's group when it has one.
  const backHref = poll?.groupId ? `/g/${poll.groupId}` : '/'
  const [error, setError] = useState<string | null>(null)
  const [myVotes, setMyVotes] = useState<Record<string, VoteKind>>(() => readMyVotes(pollId))
  const [pending, setPending] = useState<string | null>(null)
  const [locked, setLocked] = useState(false)
  const [locking, setLocking] = useState(false)

  const lockWinner = async () => {
    if (!poll?.groupId) return
    const leader = leadingVenue(poll)
    if (!leader) return

    setLocking(true)
    try {
      await decideGroupVenue(poll.groupId, {
        venueId: leader.id,
        name: leader.name,
        address: leader.address,
      })
      setLocked(true)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not lock this spot.')
    } finally {
      setLocking(false)
    }
  }

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      try {
        const next = await fetchPoll(pollId)
        if (cancelled) return
        setPoll(next)
        setError(null)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load this poll.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, REFRESH_MS)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [pollId])

  const expires = useMemo(() => {
    if (!poll) return ''
    return new Date(poll.expiresAt).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    })
  }, [poll])

  const castVote = async (venueId: string, vote: VoteKind) => {
    if (!poll) return
    const previous = myVotes[venueId] ?? null
    // Tapping your current choice again retracts it; the other one switches it.
    const next = previous === vote ? null : vote
    setPending(venueId)
    try {
      const updated = await submitVote(poll.id, venueId, next, previous)
      setPoll(updated)
      setMyVotes(saveMyVote(pollId, venueId, next))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record your vote.')
    } finally {
      setPending(null)
    }
  }

  if (loading) {
    return (
      <Frame backHref={backHref}>
        <p className="py-10 text-center text-sm text-muted-foreground">Loading poll…</p>
      </Frame>
    )
  }

  if (!poll) {
    return (
      <Frame backHref={backHref}>
        <Card>
          <CardHeader>
            <CardTitle>Poll not found</CardTitle>
            <CardDescription>
              {error ?? 'This poll has expired or never existed.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <a
              href={backHref}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Start a new VennSpot
            </a>
          </CardContent>
        </Card>
      </Frame>
    )
  }

  return (
    <Frame backHref={backHref}>
      <div>
        <a
          href={backHref}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
        >
          <ArrowLeft className="h-3 w-3" /> Back to VennSpot
        </a>
        <h1 className="mt-1 text-lg font-semibold tracking-tight">Vote &amp; veto</h1>
        <p className="text-xs text-muted-foreground">
          {poll.participants.length} people · {MOOD_LABELS[poll.mood].emoji}{' '}
          {MOOD_LABELS[poll.mood].label} · {FAIRNESS_LABELS[poll.fairness].label} · closes {expires}
        </p>
      </div>

      <WinnerBanner poll={poll} locked={locked} locking={locking} onLock={lockWinner} />

      {error && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          {error} The tallies may be a moment out of date.
        </p>
      )}

      {poll.venues.map((venue, index) => {
        const votes = poll.votes[venue.id] ?? { up: 0, veto: 0 }
        const mine = myVotes[venue.id]
        return (
          <Card key={venue.id}>
            <CardContent className="p-3.5">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md bg-muted text-xs font-bold text-muted-foreground">
                  {index + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="truncate text-sm font-semibold leading-tight">{venue.name}</h2>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-primary">
                      {venue.score.toFixed(1)}
                    </span>
                  </div>

                  <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="truncate">{venue.address}</span>
                  </p>

                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline">
                      ⭐ {venue.rating.toFixed(1)} · {formatReviewCount(venue.userRatingCount)}{' '}
                      reviews
                    </Badge>
                    {venue.googleMapsUri && (
                      <a
                        href={venue.googleMapsUri}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                      >
                        Maps <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1">
                    {poll.participants.map((person) => {
                      const seconds = venue.travelTimesSec[person.id]
                      if (seconds === undefined) return null
                      return (
                        <span
                          key={person.id}
                          className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[11px]"
                        >
                          <span
                            aria-hidden
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: person.color }}
                          />
                          {PROFILE_LABELS[person.profile].emoji} {person.label}{' '}
                          <span
                            className="font-semibold tabular-nums"
                            title={
                              person.profile === 'transit'
                                ? 'Estimated, not a live timetable'
                                : undefined
                            }
                          >
                            {`${person.profile === 'transit' ? '~' : ''}${formatDuration(
                              seconds,
                            )}`}
                          </span>
                        </span>
                      )
                    })}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t pt-2">
                    <Button
                      size="sm"
                      variant={mine === 'up' ? 'default' : 'outline'}
                      aria-pressed={mine === 'up'}
                      disabled={pending === venue.id}
                      onClick={() => castVote(venue.id, 'up')}
                    >
                      👍 In <span className="tabular-nums">{votes.up}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant={mine === 'veto' ? 'destructive' : 'outline'}
                      aria-pressed={mine === 'veto'}
                      disabled={pending === venue.id}
                      onClick={() => castVote(venue.id, 'veto')}
                    >
                      👎 Veto <span className="tabular-nums">{votes.veto}</span>
                    </Button>
                    {mine && (
                      <span className="text-[11px] text-muted-foreground">
                        You voted {mine === 'up' ? 'in' : 'veto'} on this one. Tap it again to
                        undo.
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        )
      })}

      <p className="pb-4 text-center text-[10px] text-muted-foreground">
        Tallies refresh every 10 seconds. One vote per spot per browser — tap your vote
        again to undo it, or the other button to switch. Metro times (~) are estimated
        from the nearest stations, not a live timetable.
      </p>
    </Frame>
  )
}
