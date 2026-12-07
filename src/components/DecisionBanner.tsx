import { CalendarPlus, ExternalLink, Unlock } from 'lucide-react'
import { buildIcs, downloadIcs, meetStart } from '@/lib/calendar'
import type { GroupDecision, MeetTimeOption } from '@/types'
import { Button } from './ui/button'

interface DecisionBannerProps {
  decision: GroupDecision
  /** Plan name, used in the calendar event title. */
  title?: string
  meetTime: MeetTimeOption
  onUnlock: () => void
}

export function DecisionBanner({ decision, title, meetTime, onUnlock }: DecisionBannerProps) {
  const start = meetStart(meetTime)
  const when = start.toLocaleString(undefined, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })

  const mapsUrl =
    typeof decision.lat === 'number' && typeof decision.lng === 'number'
      ? `https://www.google.com/maps/search/?api=1&query=${decision.lat},${decision.lng}`
      : null

  const addToCalendar = () => {
    const ics = buildIcs({
      title: `${decision.name}${title ? ` — ${title}` : ''}`,
      location: decision.address ?? decision.name,
      description: ['Locked in with VennSpot.', mapsUrl].filter(Boolean).join(' '),
      start,
    })
    downloadIcs('vennspot-meetup.ics', ics)
  }

  return (
    <div className="rounded-lg border border-primary/30 bg-accent/50 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Locked in
          </p>
          <p className="truncate text-sm font-semibold leading-tight">{decision.name}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {when}
            {decision.address ? ` · ${decision.address}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onUnlock}
          aria-label="Unlock this spot"
          title="Unlock — the group can pick again"
          className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Unlock className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="outline" onClick={addToCalendar}>
          <CalendarPlus className="h-3.5 w-3.5" /> Add to calendar
        </Button>
        {mapsUrl && (
          <a
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          >
            Open in Maps <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    </div>
  )
}
