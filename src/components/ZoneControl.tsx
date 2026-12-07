import { useState } from 'react'
import { MapPinned, X } from 'lucide-react'
import type { PlaceResult } from '@/lib/photon'
import { Button } from './ui/button'
import { SearchBox } from './SearchBox'

interface ZoneControlProps {
  /** Current search centre, used to bias the place suggestions. */
  center: { lat: number; lng: number }
  /** The anchored neighbourhood, when one is set. */
  label?: string
  active: boolean
  onSelect: (result: PlaceResult) => void
  onReset: () => void
}

/**
 * By default the search zone follows the group's centroid. This lets you pin
 * it to a neighbourhood instead — "anywhere near Indiranagar", not halfway to
 * Whitefield.
 */
export function ZoneControl({ center, label, active, onSelect, onReset }: ZoneControlProps) {
  const [open, setOpen] = useState(false)

  return (
    <div className="absolute right-3 top-3 z-[700] w-[236px]">
      {open ? (
        <div className="rounded-lg border bg-card p-2 shadow-panel">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Search around
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close search area"
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <SearchBox
            bias={center}
            onSelect={(result) => {
              onSelect(result)
              setOpen(false)
            }}
          />
          {active && (
            <Button size="sm" variant="ghost" className="mt-1 w-full" onClick={onReset}>
              Search the whole group
            </Button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Search around a specific neighbourhood"
          className="flex max-w-full items-center gap-1 rounded-lg border bg-card/95 px-2 py-1.5 text-[11px] shadow-panel"
        >
          <MapPinned className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{active && label ? label : 'Search area'}</span>
        </button>
      )}
    </div>
  )
}
