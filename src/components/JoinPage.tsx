import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Crosshair, ExternalLink, MapPin } from 'lucide-react'
import { fetchGroupInvite, joinGroupInvite } from '@/lib/api'
import { weightedCentroid } from '@/lib/geo'
import { newParticipantId } from '@/lib/groups'
import {
  DEFAULT_CENTER,
  FAIRNESS_LABELS,
  MAX_PARTICIPANTS,
  MOOD_LABELS,
  PARTICIPANT_COLORS,
  PROFILE_LABELS,
  type GroupInvite,
  type TravelProfile,
} from '@/types'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Segmented } from './ui/segmented'
import { SearchBox } from './SearchBox'

const PROFILE_OPTIONS: Array<{ value: TravelProfile; label: string }> = [
  { value: 'driving-car', label: `🚗 ${PROFILE_LABELS['driving-car'].short}` },
  { value: 'cycling-regular', label: `🛵 ${PROFILE_LABELS['cycling-regular'].short}` },
  { value: 'foot-walking', label: `🚶 ${PROFILE_LABELS['foot-walking'].short}` },
  { value: 'transit', label: `🚇 ${PROFILE_LABELS.transit.short}` },
]

const LOCATION_BLOCKED =
  'Location is blocked for this site. Allow it in your browser, then search for your area instead.'

/** Short shell shared by the loading, error and success states. */
function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b bg-card/80 px-4 py-2.5 backdrop-blur md:px-6">
        <a href="/" className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary text-base font-black text-primary-foreground">
            V
          </span>
          <span>
            <span className="block text-base font-semibold leading-tight tracking-tight">
              VennSpot
            </span>
            <span className="block text-[11px] leading-tight text-muted-foreground">
              The fairest place to meet
            </span>
          </span>
        </a>
      </header>
      <main className="flex-1 px-4 py-6">
        <div className="mx-auto w-full max-w-lg">{children}</div>
      </main>
    </div>
  )
}

export function JoinPage({ groupId }: { groupId: string }) {
  const [group, setGroup] = useState<GroupInvite | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [label, setLabel] = useState('')
  const [profile, setProfile] = useState<TravelProfile>('driving-car')
  const [point, setPoint] = useState<{ lat: number; lng: number; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  const [joined, setJoined] = useState<GroupInvite | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchGroupInvite(groupId)
      .then((found) => {
        if (cancelled) return
        setGroup(found)
        setLabel(`Friend ${found.participants.length + 1}`)
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Could not open this invite.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [groupId])

  const bias = useMemo(
    () => (group && group.participants.length > 0 ? weightedCentroid(group.participants) : DEFAULT_CENTER),
    [group],
  )

  const useMyLocation = async () => {
    if (!('geolocation' in navigator)) {
      setError('This browser has no geolocation. Search for your area instead.')
      return
    }

    try {
      const permission = await navigator.permissions.query({ name: 'geolocation' })
      if (permission.state === 'denied') {
        setError(LOCATION_BLOCKED)
        return
      }
    } catch {
      // No Permissions API — the direct call below still explains itself.
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setError(null)
        setPoint({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          name: 'My current location',
        })
      },
      (positionError) => {
        setError(
          positionError.code === positionError.PERMISSION_DENIED
            ? LOCATION_BLOCKED
            : 'Location unavailable. Search for your area instead.',
        )
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    )
  }

  const submit = async () => {
    if (!group || !point) return
    setJoining(true)
    setError(null)

    try {
      const updated = await joinGroupInvite(group.id, {
        id: newParticipantId(),
        label: label.trim() || `Friend ${group.participants.length + 1}`,
        lat: point.lat,
        lng: point.lng,
        profile,
        weight: 1,
        color: PARTICIPANT_COLORS[group.participants.length % PARTICIPANT_COLORS.length],
      })
      setGroup(updated)
      setJoined(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add your location.')
    } finally {
      setJoining(false)
    }
  }

  if (loading) {
    return (
      <Shell>
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">Opening invite…</CardContent>
        </Card>
      </Shell>
    )
  }

  if (loadError || !group) {
    return (
      <Shell>
        <Card>
          <CardHeader>
            <CardTitle>Invite not available</CardTitle>
            <CardDescription>
              {loadError ?? 'This invite has expired or never existed.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-[11px] text-muted-foreground">
              Invites last seven days, and every edit renews them. Ask the organiser for a fresh
              link — or start your own plan.
            </p>
            <Button variant="outline" size="sm" onClick={() => { window.location.href = '/' }}>
              Start a new meetup
            </Button>
          </CardContent>
        </Card>
      </Shell>
    )
  }

  const full = group.participants.length >= MAX_PARTICIPANTS

  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle>
            {joined ? "You're in" : `Join ${group.participants.length} ${group.participants.length === 1 ? 'person' : 'people'}`}
          </CardTitle>
          <CardDescription>
            {group.title ? `${group.title} · ` : ''}
            {MOOD_LABELS[group.mood].emoji} {MOOD_LABELS[group.mood].label} ·{' '}
            {FAIRNESS_LABELS[group.fairness].label}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {group.participants.map((person) => (
              <span
                key={person.id}
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
              >
                <span
                  aria-hidden
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: person.color }}
                />
                {person.label}
              </span>
            ))}
          </div>

          {group.pollId && (
            <a
              href={`/poll/${group.pollId}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-accent/40 px-3 py-2"
            >
              <span className="text-xs font-medium">The group is voting on the shortlist</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary">
                Vote now <ExternalLink className="h-3 w-3" />
              </span>
            </a>
          )}

          {joined ? (
            <div className="space-y-2 rounded-lg border border-dashed p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Your location is saved. Everyone in the group sees you now.
              </p>
              <a
                href={`/g/${group.id}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                See the group&apos;s fair picks <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ) : full ? (
            <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              This group already has {MAX_PARTICIPANTS} people, so it is full.
            </p>
          ) : (
            <>
              <div className="space-y-1.5">
                <label htmlFor="join-name" className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Your name
                </label>
                <input
                  id="join-name"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  maxLength={28}
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Your location
                </p>
                <SearchBox
                  bias={bias}
                  onSelect={(result) =>
                    setPoint({ lat: result.lat, lng: result.lng, name: result.label })
                  }
                />
                <Button variant="outline" size="sm" className="w-full" onClick={useMyLocation}>
                  <Crosshair className="h-3.5 w-3.5" /> Use my location
                </Button>
                {point && (
                  <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <MapPin className="h-3 w-3" /> {point.name} ({point.lat.toFixed(4)},{' '}
                    {point.lng.toFixed(4)})
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  How you&apos;ll travel
                </p>
                <Segmented
                  label="Your transport mode"
                  value={profile}
                  options={PROFILE_OPTIONS}
                  onChange={setProfile}
                />
              </div>

              <Button className="w-full" onClick={submit} disabled={!point || joining}>
                {joining ? 'Adding your location…' : 'Add my location'}
              </Button>

              {error && <p className="text-[11px] text-destructive">{error}</p>}
            </>
          )}
        </CardContent>
      </Card>
    </Shell>
  )
}
