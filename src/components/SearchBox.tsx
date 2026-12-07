import { useEffect, useRef, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { searchPlaces, type PlaceResult } from '@/lib/photon'

interface SearchBoxProps {
  bias: { lat: number; lng: number }
  onSelect: (result: PlaceResult) => void
  disabled?: boolean
}

export function SearchBox({ bias, onSelect, disabled }: SearchBoxProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlaceResult[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Keep the latest map centre without re-running the search on every pan.
  const biasRef = useRef(bias)
  biasRef.current = bias

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setResults([])
      setBusy(false)
      setError(null)
      return
    }

    const controller = new AbortController()
    setBusy(true)

    const timer = window.setTimeout(async () => {
      try {
        const found = await searchPlaces(trimmed, {
          lat: biasRef.current.lat,
          lng: biasRef.current.lng,
          signal: controller.signal,
        })
        setResults(found)
        setOpen(true)
        setError(found.length === 0 ? 'No places matched. Drop a pin instead.' : null)
      } catch (err) {
        if ((err as Error).name === 'AbortError') return
        setResults([])
        setError('Search unavailable — tap the map to drop a pin.')
      } finally {
        setBusy(false)
      }
    }, 300)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  const choose = (result: PlaceResult) => {
    onSelect(result)
    setQuery('')
    setResults([])
    setOpen(false)
    setError(null)
  }

  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          disabled={disabled}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false)
            if (event.key === 'Enter' && results[0]) choose(results[0])
          }}
          placeholder="Search a neighbourhood or place…"
          aria-label="Search for a place to add a participant"
          className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-8 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:opacity-50"
        />
        {busy && (
          <Loader2 className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>

      {error && !open && (
        <p className="mt-1 text-[11px] text-muted-foreground">{error}</p>
      )}

      {open && results.length > 0 && (
        <ul
          className="absolute z-[900] mt-1.5 max-h-64 w-full overflow-y-auto rounded-md border bg-card p-1 shadow-panel"
          onMouseDown={(event) => event.preventDefault()}
        >
          {results.map((result) => (
            <li key={result.id}>
              <button
                type="button"
                onClick={() => choose(result)}
                className="flex w-full flex-col items-start rounded px-2 py-1.5 text-left hover:bg-accent"
              >
                <span className="text-xs font-medium text-foreground">{result.label}</span>
                {result.detail && (
                  <span className="text-[11px] text-muted-foreground">{result.detail}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
