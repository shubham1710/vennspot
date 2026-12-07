import { useState } from 'react'
import { Crosshair, Share2 } from 'lucide-react'
import type { PlaceResult } from '@/lib/photon'
import { MAX_PARTICIPANTS, MIN_PARTICIPANTS, type Participant } from '@/types'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { CopyButton } from './ui/copy-button'
import { ParticipantCard } from './ParticipantCard'
import { SearchBox } from './SearchBox'

interface ParticipantsSectionProps {
  participants: Participant[]
  bias: { lat: number; lng: number }
  customWeights: boolean
  groupSummary: string
  onAddFromSearch: (result: PlaceResult) => void
  onUseMyLocation: () => void
  onChange: (id: string, patch: Partial<Participant>) => void
  onRemove: (id: string) => void
  invite: { id: string; url: string; expiresAt?: string } | null
  inviteBusy: boolean
  inviteError: string | null
  onCreateInvite: () => void
  /** Shared plan name, editable by anyone in the group. */
  title: string
  onTitleChange: (value: string) => void
  /** Stops syncing this plan on this device, without losing the people. */
  onLeave: () => void
}

/** The live invite link: copy it, or hand it to the phone's share sheet. */
function InviteLink({
  url,
  expiresAt,
  title,
  onTitleChange,
  onLeave,
}: {
  url: string
  expiresAt?: string
  title: string
  onTitleChange: (value: string) => void
  onLeave: () => void
}) {
  const [shared, setShared] = useState(false)

  const share = async () => {
    const payload = {
      title: 'VennSpot — add your location',
      text: 'Add your location so we can find a fair meeting spot:',
      url,
    }

    if (navigator.share) {
      try {
        await navigator.share(payload)
        return
      } catch {
        // Cancelled or unavailable — fall through to copying.
      }
    }

    try {
      await navigator.clipboard.writeText(url)
      setShared(true)
      window.setTimeout(() => setShared(false), 2000)
    } catch {
      // Clipboard blocked: the visible link can still be copied by hand.
    }
  }

  const expiry = expiresAt
    ? new Date(expiresAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : ''

  return (
    <div className="space-y-2 rounded-lg border border-dashed bg-background p-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium text-foreground">Live plan</p>
        {expiry && (
          <span className="text-[10px] text-muted-foreground">expires {expiry}</span>
        )}
      </div>

      <input
        value={title}
        onChange={(event) => onTitleChange(event.target.value)}
        placeholder="Name this plan (e.g. Friday dinner)"
        aria-label="Plan name"
        maxLength={40}
        className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/15"
      />

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Share this link — friends add their own location and show up here automatically. Any
        change keeps the plan alive for another week.
      </p>
      <p className="break-all text-[11px] font-medium text-foreground">{url}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <CopyButton
          value={url}
          label="Copy invite link"
          copiedLabel="Invite link copied"
          variant="outline"
          size="sm"
        />
        <Button size="sm" variant="ghost" onClick={share}>
          <Share2 className="h-3.5 w-3.5" /> {shared ? 'Link copied' : 'Share'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={onLeave}
          title="Stop syncing this plan on this device"
        >
          Stop syncing
        </Button>
      </div>
    </div>
  )
}

export function ParticipantsSection({
  participants,
  bias,
  customWeights,
  groupSummary,
  onAddFromSearch,
  onUseMyLocation,
  onChange,
  onRemove,
  invite,
  inviteBusy,
  inviteError,
  onCreateInvite,
  title,
  onTitleChange,
  onLeave,
}: ParticipantsSectionProps) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Who&apos;s meeting?</CardTitle>
          <span className="text-[11px] font-medium text-muted-foreground">
            {participants.length}/{MAX_PARTICIPANTS}
          </span>
        </div>
        <CardDescription>
          Search a place, use your GPS, or tap the map to drop a pin — then drag any pin to
          fine-tune it.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        <SearchBox bias={bias} onSelect={onAddFromSearch} disabled={participants.length >= MAX_PARTICIPANTS} />

        <Button variant="outline" size="sm" className="w-full" onClick={onUseMyLocation}>
          <Crosshair className="h-3.5 w-3.5" /> Use my location
        </Button>

        {participants.length === 0 ? (
          <div className="rounded-lg border border-dashed p-4 text-center">
            <p className="text-xs text-muted-foreground">
              Add at least {MIN_PARTICIPANTS} people to see fair meeting spots.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {participants.map((participant) => (
              <ParticipantCard
                key={participant.id}
                participant={participant}
                customWeights={customWeights}
                canRemove={participants.length > MIN_PARTICIPANTS}
                onChange={(patch) => onChange(participant.id, patch)}
                onRemove={() => onRemove(participant.id)}
              />
            ))}
          </div>
        )}

        {participants.length > 0 && (
          <p className="text-[11px] text-muted-foreground">{groupSummary}</p>
        )}

        {invite ? (
          <InviteLink
            url={invite.url}
            expiresAt={invite.expiresAt}
            title={title}
            onTitleChange={onTitleChange}
            onLeave={onLeave}
          />
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={onCreateInvite}
            disabled={inviteBusy || participants.length === 0 || participants.length >= MAX_PARTICIPANTS}
          >
            <Share2 className="h-3.5 w-3.5" />
            {inviteBusy ? 'Creating invite…' : 'Invite friends to add their location'}
          </Button>
        )}

        {inviteError && <p className="text-[11px] text-destructive">{inviteError}</p>}
      </CardContent>
    </Card>
  )
}
