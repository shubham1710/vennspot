import {
  FAIRNESS_LABELS,
  MOOD_LABELS,
  PROFILE_LABELS,
  type FairnessMode,
  type GroupDecision,
  type MoodType,
  type Participant,
  type RankedVenue,
  type TravelProfile,
} from '@/types'
import { explainPick } from '@/lib/explain'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { ResultsActions } from './ResultsActions'
import { VenueCard } from './VenueCard'

interface VenuesSectionProps {
  venues: RankedVenue[]
  participants: Participant[]
  loading: boolean
  mode: FairnessMode
  mood: MoodType
  metroFriendly: boolean
  /** "Open only" is on, so closed spots are already filtered out. */
  openOnly: boolean
  /** Any result filter (open, veg, budget) is active. */
  filtered?: boolean
  /** Modes whose times are estimates: metro always, others when routing failed. */
  estimated?: TravelProfile[]
  /** The spot the group locked in, if any. */
  decision?: GroupDecision | null
  onLock?: (venue: RankedVenue) => void
  onUnlock?: () => void
  selectedVenueId: string | null
  onSelect: (venueId: string) => void
  shareUrl: string
  whatsappText: string
  onHoverVenue?: (venueId: string | null) => void
}

function Skeleton() {
  return (
    <div className="space-y-2" aria-hidden>
      {[0, 1, 2].map((row) => (
        <div key={row} className="animate-pulse rounded-lg border p-3">
          <div className="h-3 w-2/3 rounded bg-muted" />
          <div className="mt-2 h-2.5 w-1/2 rounded bg-muted" />
          <div className="mt-3 flex gap-1">
            <div className="h-4 w-16 rounded-full bg-muted" />
            <div className="h-4 w-20 rounded-full bg-muted" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function VenuesSection({
  venues,
  participants,
  loading,
  mode,
  mood,
  metroFriendly,
  openOnly,
  filtered = false,
  estimated = [],
  decision,
  onLock,
  selectedVenueId,
  onSelect,
  shareUrl,
  whatsappText,
  onHoverVenue,
}: VenuesSectionProps) {
  const explanation = explainPick(venues, participants)
  // Metro is always estimated; the other modes only when routing failed.
  const routedEstimates = estimated.filter((profile) => profile !== 'transit')

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Fair picks</CardTitle>
          <span className="text-[11px] font-medium text-muted-foreground">
            {loading ? 'Searching…' : `${venues.length}${openOnly ? ' open' : ''} spots`}
          </span>
        </div>
        <CardDescription>
          {FAIRNESS_LABELS[mode].hint} {MOOD_LABELS[mood].emoji}{' '}
          {MOOD_LABELS[mood].label.toLowerCase()} picks
          {metroFriendly ? ', metro-friendly only boosted' : ''}
          {openOnly ? ', closed spots hidden' : ''}.
        </CardDescription>
        {explanation && (
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground">{explanation.headline}.</span>{' '}
            {explanation.detail}
          </p>
        )}
        <ResultsActions shareUrl={shareUrl} whatsappText={whatsappText} />
        {estimated.length > 0 && (
          <p className="text-[10px] leading-relaxed text-amber-700">
            {estimated.includes('transit') &&
              'Metro times are estimated from the nearest stations, not a live timetable. '}
            {routedEstimates.length > 0 &&
              `${routedEstimates
                .map((profile) => PROFILE_LABELS[profile].label)
                .join(' and ')} times are straight-line estimates — live routing is unavailable right now.`}
          </p>
        )}
      </CardHeader>

      <CardContent className="space-y-2">
        {loading && <Skeleton />}

        {!loading && participants.length < 2 && (
          <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            Add two or more people to rank meeting spots.
          </p>
        )}

        {!loading && participants.length >= 2 && venues.length === 0 && (
          <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            {filtered
              ? 'No spots match these filters. Turn off Open only or Veg only, raise the budget, or pick a later time.'
              : `No ${MOOD_LABELS[mood].label.toLowerCase()} spots in this search zone. Try another mood, or spread the pins closer together.`}
          </p>
        )}

        {!loading &&
          venues.map((venue, index) => (
            <VenueCard
              key={venue.id}
              venue={venue}
              rank={index + 1}
              participants={participants}
              selected={venue.id === selectedVenueId}
              locked={decision?.venueId === venue.id}
              estimated={estimated}
              onSelect={() => onSelect(venue.id)}
              onLock={() => onLock?.(venue)}
              onHover={(hovering) => onHoverVenue?.(hovering ? venue.id : null)}
            />
          ))}
      </CardContent>
    </Card>
  )
}
