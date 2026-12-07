import { ExternalLink, MapPin } from 'lucide-react'
import { formatDistance, formatDuration, formatReviewCount } from '@/lib/geo'
import { isMetroNearby } from '@/lib/metro'
import { cn } from '@/lib/utils'
import {
  PROFILE_LABELS,
  type Participant,
  type RankedVenue,
  type TravelProfile,
} from '@/types'
import { Badge } from './ui/badge'

interface VenueCardProps {
  venue: RankedVenue
  rank: number
  participants: Participant[]
  selected: boolean
  /** This is the spot the group locked in. */
  locked?: boolean
  /** Modes whose times are estimates, not live routes. */
  estimated?: TravelProfile[]
  onSelect: () => void
  /** Locks this spot into the shared plan. */
  onLock?: () => void
  /** Hovering previews this spot's pin and lines on the map. */
  onHover?: (hovering: boolean) => void
}

function StatusBadge({ venue }: { venue: RankedVenue }) {
  if (venue.openStatus === 'OPEN') return <Badge variant="success">Open</Badge>
  if (venue.openStatus === 'CLOSES_SOON') {
    return (
      <Badge variant="warning">
        Closing in {formatDuration((venue.closesInMinutes ?? 0) * 60)}
      </Badge>
    )
  }
  if (venue.openStatus === 'CLOSED') return <Badge variant="danger">Closed</Badge>
  return null
}

export function VenueCard({
  venue,
  rank,
  participants,
  selected,
  locked = false,
  estimated = [],
  onSelect,
  onLock,
  onHover,
}: VenueCardProps) {
  const metroNearby = isMetroNearby(venue.nearestMetro)
  const dimmed = venue.openStatus === 'CLOSED'

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={onSelect}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
      className={cn(
        'w-full cursor-pointer rounded-lg border bg-background p-3 text-left transition-all animate-fade-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        locked
          ? 'border-emerald-500/60 ring-1 ring-emerald-500/30'
          : selected
            ? 'border-primary shadow-panel'
            : 'hover:border-foreground/20',
        dimmed && 'opacity-60',
      )}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            'mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md text-xs font-bold',
            rank === 1
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted text-muted-foreground',
          )}
        >
          {rank}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-sm font-semibold leading-tight">{venue.name}</h3>
            <div className="shrink-0 text-right">
              <span className="text-sm font-bold tabular-nums text-primary">
                {venue.weightedScore.toFixed(1)}
              </span>
              <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
                score
              </span>
            </div>
          </div>

          <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
            <MapPin className="h-3 w-3 shrink-0" />
            <span className="truncate">{venue.address}</span>
          </p>

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">
              ⭐ {venue.rating.toFixed(1)} · {formatReviewCount(venue.userRatingCount)} reviews
            </Badge>
            <StatusBadge venue={venue} />
            {typeof venue.priceLevel === 'number' && venue.priceLevel > 0 && (
              <Badge variant="outline">{'₹'.repeat(Math.min(4, venue.priceLevel))}</Badge>
            )}
            {venue.servesVegetarianFood && <Badge variant="success">🌱 Veg</Badge>}
            {metroNearby && venue.nearestMetro && (
              <Badge variant="metro">
                🚇 {formatDistance(venue.nearestMetro.distanceMeters)} from{' '}
                {venue.nearestMetro.name} · {venue.nearestMetro.city}
              </Badge>
            )}
          </div>

          <div className="mt-2 flex flex-wrap gap-1">
            {participants.map((participant) => {
              const seconds = venue.travelTimesSec[participant.id]
              const approx = estimated.includes(participant.profile)
              return (
                <span
                  key={participant.id}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[11px]"
                >
                  <span
                    aria-hidden
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: participant.color }}
                  />
                  {PROFILE_LABELS[participant.profile].emoji} {participant.label}{' '}
                  <span
                    className="font-semibold tabular-nums"
                    title={approx ? 'Estimated, not a live route' : undefined}
                  >
                    {`${approx ? '~' : ''}${formatDuration(seconds)}`}
                  </span>
                </span>
              )
            })}
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 border-t pt-2">
            <p className="text-[10px] text-muted-foreground">
              total {formatDuration(venue.totalTimeSec)} · worst{' '}
              {formatDuration(venue.maxTimeSec)} · fairness {Math.round(venue.fairnessScore)}
              {venue.metroBonus > 0 ? ` · metro +${venue.metroBonus.toFixed(1)}` : ''}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              {onLock && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation()
                    onLock()
                  }}
                  aria-pressed={locked}
                  title={
                    locked ? 'This spot is locked in' : 'Lock this spot into the shared plan'
                  }
                  className={cn(
                    'rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors',
                    locked
                      ? 'border-emerald-500 bg-emerald-500 text-white'
                      : 'border-input text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  {locked ? 'Locked ✓' : 'Lock in'}
                </button>
              )}
              <a
                href={venue.googleMapsUri}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => event.stopPropagation()}
                className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                Maps <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
