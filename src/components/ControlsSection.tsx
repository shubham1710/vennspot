import { RefreshCw } from 'lucide-react'
import { nextHourValue } from '@/lib/time'
import {
  FAIRNESS_LABELS,
  MOOD_LABELS,
  type BudgetFilter,
  type FairnessMode,
  type MeetTimeOption,
  type MoodType,
} from '@/types'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Segmented } from './ui/segmented'
import { Switch } from './ui/switch'

const MOOD_OPTIONS = (Object.keys(MOOD_LABELS) as MoodType[]).map((mood) => ({
  value: mood,
  label: `${MOOD_LABELS[mood].emoji} ${MOOD_LABELS[mood].label}`,
  title: `Find ${MOOD_LABELS[mood].label.toLowerCase()} spots`,
}))

const FAIRNESS_OPTIONS: Array<{ value: FairnessMode; label: string; title: string }> = [
  { value: 'MAJORITY_RULES', label: 'Majority', title: FAIRNESS_LABELS.MAJORITY_RULES.hint },
  { value: 'EQUAL_FAIRNESS', label: 'Equal', title: FAIRNESS_LABELS.EQUAL_FAIRNESS.hint },
  { value: 'CUSTOM_WEIGHTS', label: 'Weights', title: FAIRNESS_LABELS.CUSTOM_WEIGHTS.hint },
]

const WHEN_OPTIONS: Array<{ value: MeetTimeOption['mode']; label: string }> = [
  { value: 'now', label: 'Now' },
  { value: 'at', label: 'Pick a time' },
]

interface ControlsSectionProps {
  mood: MoodType
  onMoodChange: (mood: MoodType) => void
  fairness: FairnessMode
  onFairnessChange: (mode: FairnessMode) => void
  metroFriendly: boolean
  onMetroFriendlyChange: (value: boolean) => void
  openOnly: boolean
  onOpenOnlyChange: (value: boolean) => void
  vegOnly: boolean
  onVegOnlyChange: (value: boolean) => void
  budget: BudgetFilter
  onBudgetChange: (value: BudgetFilter) => void
  meetTime: MeetTimeOption
  onMeetTimeChange: (option: MeetTimeOption) => void
  /** Manual re-run of the venue + travel-time search. */
  onSearch: () => void
  searching: boolean
  canSearch: boolean
}

export function ControlsSection({
  mood,
  onMoodChange,
  fairness,
  onFairnessChange,
  metroFriendly,
  onMetroFriendlyChange,
  openOnly,
  onOpenOnlyChange,
  vegOnly,
  onVegOnlyChange,
  budget,
  onBudgetChange,
  meetTime,
  onMeetTimeChange,
  onSearch,
  searching,
  canSearch,
}: ControlsSectionProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Vibe &amp; fairness</CardTitle>
        <CardDescription>
          Picks update as you change the vibe, fairness and meeting time.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Mood
          </p>
          <Segmented
            label="Group mood"
            value={mood}
            options={MOOD_OPTIONS}
            onChange={onMoodChange}
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Fairness mode
          </p>
          <Segmented
            label="Fairness mode"
            value={fairness}
            options={FAIRNESS_OPTIONS}
            onChange={onFairnessChange}
          />
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {FAIRNESS_LABELS[fairness].hint}
          </p>
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            When
          </p>
          <Segmented
            label="When are you meeting?"
            value={meetTime.mode}
            options={WHEN_OPTIONS}
            onChange={(mode) =>
              onMeetTimeChange(
                mode === 'now'
                  ? { mode: 'now' }
                  : {
                      mode: 'at',
                      value: meetTime.mode === 'at' ? meetTime.value : nextHourValue(),
                    },
              )
            }
          />
          {meetTime.mode === 'at' && (
            <input
              type="datetime-local"
              aria-label="Meeting date and time"
              value={meetTime.value}
              onChange={(event) =>
                onMeetTimeChange({ mode: 'at', value: event.target.value })
              }
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          )}
          <p className="text-[11px] text-muted-foreground">
            Spots that close within 90 minutes are dimmed and scored lower.
          </p>
        </div>

        <div className="flex items-start justify-between gap-3 rounded-lg border bg-muted/40 p-2.5">
          <div>
            <label
              htmlFor="open-only-toggle"
              className="text-xs font-medium text-foreground"
            >
              Open only
            </label>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Hides spots that are closed at the time above. Spots with no listed hours stay
              visible.
            </p>
          </div>
          <Switch
            id="open-only-toggle"
            label="Hide closed spots"
            checked={openOnly}
            onCheckedChange={onOpenOnlyChange}
          />
        </div>

        <div className="space-y-2 rounded-lg border bg-muted/40 p-2.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <label htmlFor="veg-only-toggle" className="text-xs font-medium text-foreground">
                Veg only
              </label>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Hides spots that Google lists as not serving vegetarian food.
              </p>
            </div>
            <Switch
              id="veg-only-toggle"
              label="Hide non-vegetarian spots"
              checked={vegOnly}
              onCheckedChange={onVegOnlyChange}
            />
          </div>

          <div className="space-y-1">
            <p className="text-xs font-medium text-foreground">Budget</p>
            <Segmented
              label="Maximum price band"
              value={budget}
              options={[
                { value: 'any', label: 'Any' },
                { value: 'cheap', label: '₹' },
                { value: 'mid', label: '₹₹' },
              ]}
              onChange={onBudgetChange}
              size="sm"
            />
          </div>
        </div>

        <div className="flex items-start justify-between gap-3 rounded-lg border bg-muted/40 p-2.5">
          <div>
            <label
              htmlFor="metro-toggle"
              className="text-xs font-medium text-foreground"
            >
              Near a metro station
            </label>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Badge + score boost within 800 m of a metro station in major Indian cities.
            </p>
          </div>
          <Switch
            id="metro-toggle"
            label="Boost venues near a metro station"
            checked={metroFriendly}
            onCheckedChange={onMetroFriendlyChange}
          />
        </div>

        <p className="text-[11px] text-muted-foreground">
          Score = 65% commute fairness + 35% Bayesian-adjusted rating
          {metroFriendly ? ' + metro bonus' : ''}.
        </p>

        <Button className="w-full" onClick={onSearch} disabled={!canSearch || searching}>
          <RefreshCw className={searching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
          {searching ? 'Searching…' : 'Search spots'}
        </Button>
      </CardContent>
    </Card>
  )
}
