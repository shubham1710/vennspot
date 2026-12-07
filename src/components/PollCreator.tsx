import { useState } from 'react'
import { ExternalLink, RotateCcw } from 'lucide-react'
import { createPoll } from '@/lib/api'
import { readLastPoll, rememberPoll } from '@/lib/session'
import type { FairnessMode, MoodType, Participant, RankedVenue } from '@/types'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { CopyButton } from './ui/copy-button'

interface PollCreatorProps {
  participants: Participant[]
  venues: RankedVenue[]
  mood: MoodType
  fairness: FairnessMode
  /** The live plan, so the poll's winner can be locked back into it. */
  groupId?: string | null
  /** The poll already attached to the live plan, so joiners land on the same vote. */
  groupPollId?: string | null
}

export function PollCreator({
  participants,
  venues,
  mood,
  fairness,
  groupId,
  groupPollId,
}: PollCreatorProps) {
  const [link, setLink] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastPollId] = useState(() => readLastPoll())

  const pollId = link?.match(/\/poll\/([a-z0-9]{4,16})/)?.[1] ?? groupPollId ?? null
  const pollUrl = pollId ? `${window.location.origin}/poll/${pollId}` : null
  const canCreate = venues.length > 0 && participants.length >= 2

  const create = async () => {
    setCreating(true)
    setError(null)
    try {
      const created = await createPoll({
        participants,
        venues: venues.slice(0, 5),
        mood,
        fairness,
        groupId,
      })
      const id = created.match(/\/poll\/([a-z0-9]{4,16})/)?.[1]
      if (id) rememberPoll(id)
      setLink(created)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the poll.')
    } finally {
      setCreating(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Vote &amp; veto</CardTitle>
        <CardDescription>
          Saves the top 5 picks for 7 days. Everyone on the plan link votes in this one poll — no
          login needed.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-2">
        {pollUrl ? (
          <>
            <p className="text-[11px] text-muted-foreground">
              {link
                ? 'Share this poll with the group.'
                : 'This plan already has a poll. Everyone who opens the invite link lands here.'}
            </p>
            <p className="break-all rounded-md border bg-muted/50 px-2 py-1.5 text-[11px] text-muted-foreground">
              {pollUrl}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <CopyButton
                value={pollUrl}
                label="Copy poll link"
                copiedLabel="Poll link copied"
                variant="outline"
                size="sm"
              />
              <Button size="sm" variant="ghost" onClick={() => window.open(pollUrl, '_blank')}>
                <ExternalLink className="h-3.5 w-3.5" /> Open poll
              </Button>
              <Button size="sm" variant="ghost" disabled={!canCreate || creating} onClick={create}>
                <RotateCcw className="h-3.5 w-3.5" /> {creating ? 'Creating…' : 'Start a new poll'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button size="sm" disabled={!canCreate || creating} onClick={create}>
              {creating ? 'Creating…' : 'Create Group Poll'}
            </Button>

            {lastPollId && (
              <a
                href={`/poll/${lastPollId}`}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                <RotateCcw className="h-3 w-3" /> Open your last poll
              </a>
            )}
          </>
        )}

        {error && <p className="text-[11px] text-destructive">{error}</p>}
      </CardContent>
    </Card>
  )
}
