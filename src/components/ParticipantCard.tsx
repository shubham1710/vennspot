import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Participant, TravelProfile } from '@/types'
import { Segmented } from './ui/segmented'

const PROFILE_OPTIONS: Array<{ value: TravelProfile; label: string }> = [
  { value: 'driving-car', label: '🚗 Car' },
  { value: 'cycling-regular', label: '🛵 Bike' },
  { value: 'foot-walking', label: '🚶 Walk' },
  { value: 'transit', label: '🚇 Metro' },
]

interface ParticipantCardProps {
  participant: Participant
  customWeights: boolean
  canRemove: boolean
  onChange: (patch: Partial<Participant>) => void
  onRemove: () => void
}

export function ParticipantCard({
  participant,
  customWeights,
  canRemove,
  onChange,
  onRemove,
}: ParticipantCardProps) {
  const priority = participant.weight > 1

  return (
    <div className="rounded-lg border bg-background p-2">
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white"
          style={{ backgroundColor: participant.color }}
        />
        <input
          value={participant.label}
          onChange={(event) => onChange({ label: event.target.value })}
          aria-label="Participant name"
          maxLength={28}
          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-medium outline-none hover:border-input focus:border-primary"
        />
        {customWeights && (
          <button
            type="button"
            aria-pressed={priority}
            onClick={() => onChange({ weight: priority ? 1 : 2 })}
            title="Their travel time counts double in Custom Weights"
            className={cn(
              'shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
              priority
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-input text-muted-foreground hover:bg-muted',
            )}
          >
            2× Priority
          </button>
        )}
        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${participant.label}`}
            className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-2">
        <Segmented
          label={`Transport mode for ${participant.label}`}
          value={participant.profile}
          options={PROFILE_OPTIONS}
          onChange={(profile) => onChange({ profile })}
          size="sm"
        />
      </div>
    </div>
  )
}
