import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { ControlsSection } from '@/components/ControlsSection'
import { DecisionBanner } from '@/components/DecisionBanner'
import { MapView } from '@/components/MapView'
import { ZoneControl } from '@/components/ZoneControl'
import { ParticipantsSection } from '@/components/ParticipantsSection'
import { PollCreator } from '@/components/PollCreator'
import { VenuesSection } from '@/components/VenuesSection'
import {
  ApiError,
  createGroupInvite,
  ensureGroupInvite,
  fetchGroupInvite,
  fetchTravelTimes,
  fetchVenues,
  type TravelMatrix,
} from '@/lib/api'
import { newParticipantId, planSignature } from '@/lib/groups'
import { groupSpreadKm, searchRadiusKm, weightedCentroid } from '@/lib/geo'
import { reverseGeocode, type PlaceResult } from '@/lib/photon'
import { rankVenues } from '@/lib/ranking'
import { writeSession, readSession, restoreSession } from '@/lib/session'
import { buildWhatsAppText, encodeShareState } from '@/lib/share'
import {
  DEFAULT_CENTER,
  MAX_PARTICIPANTS,
  MIN_PARTICIPANTS,
  defaultParticipant,
  type BudgetFilter,
  type FairnessMode,
  type GroupDecision,
  type MeetTimeOption,
  type MoodType,
  type Participant,
  type RankedVenue,
  type TravelProfile,
  type Venue,
} from '@/types'

const shortLabel = (value: string, max = 24) =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value

const LOCATION_BLOCKED =
  'Location is blocked for this site. Allow it in your browser, then try again — or drop a pin on the map.'

// Read once on load: a shared link wins, else this browser's last session is
// restored so leaving for a poll and coming back keeps the whole group.
const storedSession = readSession()
const initialShare = restoreSession(window.location.hash)

export default function App({ groupId }: { groupId?: string } = {}) {
  const [participants, setParticipants] = useState<Participant[]>(initialShare?.participants ?? [])
  const [venues, setVenues] = useState<Venue[]>([])
  const [matrix, setMatrix] = useState<TravelMatrix>({})
  // Modes whose times are estimates: metro always, others when routing failed.
  const [estimatedProfiles, setEstimatedProfiles] = useState<TravelProfile[]>([])
  const [mood, setMood] = useState<MoodType>(initialShare?.mood ?? 'CHILL')
  const [fairness, setFairness] = useState<FairnessMode>(
    initialShare?.fairness ?? 'MAJORITY_RULES',
  )
  const [metroFriendly, setMetroFriendly] = useState(initialShare?.metroFriendly ?? false)
  // Purely a view filter, not part of the shared plan.
  const [openOnly, setOpenOnly] = useState(false)
  // Shared plan extras: a name for the plan and the spot everyone agreed on.
  const [groupTitle, setGroupTitle] = useState('')
  const [decision, setDecision] = useState<GroupDecision | null>(null)
  // More view filters: vegetarian-friendly and budget.
  const [vegOnly, setVegOnly] = useState(false)
  const [budget, setBudget] = useState<BudgetFilter>('any')
  // Optional anchor: search around a chosen neighbourhood instead of the centroid.
  const [zoneAnchor, setZoneAnchor] = useState<{
    lat: number
    lng: number
    label: string
  } | null>(null)
  const [meetTime, setMeetTime] = useState<MeetTimeOption>(
    initialShare?.meetTime ?? { mode: 'now' },
  )
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(
    initialShare?.selectedVenueId ?? null,
  )
  const [hoveredVenueId, setHoveredVenueId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [clock, setClock] = useState(() => new Date())
  const [refreshToken, setRefreshToken] = useState(0)
  // A link carrying `g=` owns the plan; otherwise resume this browser's group.
  const linkedGroupId = groupId ?? initialShare?.group ?? storedSession?.inviteId ?? null
  const [invite, setInvite] = useState<{
    id: string
    url: string
    expiresAt?: string
    pollId?: string
  } | null>(() =>
    linkedGroupId
      ? {
          id: linkedGroupId,
          url: `${window.location.origin}/g/${linkedGroupId}`,
        }
      : null,
  )
  const [inviteBusy, setInviteBusy] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const removedParticipantIds = useRef(new Set<string>())

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const zone = useMemo(() => {
    if (participants.length === 0) {
      return { center: zoneAnchor ?? DEFAULT_CENTER, radiusKm: 3 }
    }
    // An anchor pins the search to one neighbourhood; otherwise it follows the group.
    return {
      center: zoneAnchor ?? weightedCentroid(participants),
      radiusKm: zoneAnchor ? 4 : searchRadiusKm(participants),
    }
  }, [participants, zoneAnchor])

  const participantKey = participants
    .map((p) => `${p.id}:${p.lat.toFixed(5)}:${p.lng.toFixed(5)}:${p.profile}`)
    .join('|')

  // Keep the address bar in sync, so the current link always reopens this view.
  const shareHash = useMemo(
    () =>
      encodeShareState({
        participants,
        mood,
        fairness,
        metroFriendly,
        meetTime,
        selectedVenueId,
        group: invite?.id ?? null,
      }),
    [participants, mood, fairness, metroFriendly, meetTime, selectedVenueId, invite?.id],
  )

  useEffect(() => {
    if (window.location.hash.slice(1) === shareHash) return
    window.history.replaceState(
      window.history.state,
      '',
      shareHash
        ? `#${shareHash}`
        : `${window.location.pathname}${window.location.search}`,
    )
  }, [shareHash])

  // A shared plan is shared by its group link, so the receiver loads the same
  // rows (and later edits), not a frozen copy of this device's state.
  const shareUrl = useMemo(
    () =>
      invite
        ? `${window.location.origin}/g/${invite.id}`
        : `${window.location.origin}${window.location.pathname}${
            shareHash ? `#${shareHash}` : ''
          }`,
    [invite, shareHash],
  )

  // Candidate venues + one travel matrix, fetched only when the group or mood
  // changes. Everything below re-ranks on the client, with zero API calls.
  useEffect(() => {
    if (participants.length < MIN_PARTICIPANTS) {
      setVenues([])
      setMatrix({})
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)

    const timer = window.setTimeout(async () => {
      try {
        const found = await fetchVenues({
          center: zone.center,
          radiusKm: zone.radiusKm,
          mood,
        })
        const times = await fetchTravelTimes(participants, found)
        if (cancelled) return
        setVenues(found)
        setMatrix(times.travelTimes)
        setEstimatedProfiles(times.estimated)
        setError(null)
      } catch (err) {
        if (cancelled) return
        setVenues([])
        setMatrix({})
        setEstimatedProfiles([])
        setError(err instanceof Error ? err.message : 'Could not load venues.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 350)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
    // participantKey encodes every participant field that changes results.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participantKey, mood, zone.center.lat, zone.center.lng, zone.radiusKm, refreshToken])

  // Persist the working state so the app survives a trip to a poll page.
  useEffect(() => {
    writeSession({ hash: shareHash, inviteId: invite?.id })
  }, [shareHash, invite?.id])

  const inviteId = invite?.id
  const syncedPlanSignature = useRef('')
  // A brand-new plan is ours to write: nothing has to be pulled first.
  const groupHydrated = useRef(true)
  const groupGone = useRef(false)
  // The first pull from the database always wins over whatever this browser
  // restored from its own hash, so a shared link shows the group's truth.
  const firstPull = useRef(true)

  /** Drops the link to a shared plan but keeps everyone and the settings. */
  const stopSyncing = useCallback((message?: string) => {
    setInvite(null)
    setInviteError(null)
    groupGone.current = true
    if (message) setNotice(message)
  }, [])

  const planFingerprint = useMemo(
    () =>
      planSignature({
        participants,
        mood,
        fairness,
        metroFriendly,
        meetTime,
        title: groupTitle,
        decision,
      }),
    [participants, mood, fairness, metroFriendly, meetTime, groupTitle, decision],
  )
  const latestPlanSignature = useRef(planFingerprint)
  useEffect(() => {
    latestPlanSignature.current = planFingerprint
  }, [planFingerprint])

  // A hidden tab stops polling: nobody is looking at the plan, and every tick
  // is a KV read against the free plan's daily quota. Becoming visible again
  // re-runs the effect below, so the tab catches up immediately rather than
  // waiting for the next tick.
  const [tabVisible, setTabVisible] = useState(() => document.visibilityState !== 'hidden')
  useEffect(() => {
    const onVisibilityChange = () => setTabVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])

  // The shared group is the source of truth: pull the plan every few seconds.
  useEffect(() => {
    if (!inviteId || !tabVisible) return
    let cancelled = false
    const controller = new AbortController()

    const pull = async () => {
      try {
        const group = await fetchGroupInvite(inviteId, controller.signal)
        if (cancelled) return
        groupHydrated.current = true

        const signature = planSignature(group)
        if (signature === syncedPlanSignature.current) return
        // Local edits not pushed yet win until they land (never on the first
        // pull, where the database is the only thing that has been agreed).
        if (
          !firstPull.current &&
          latestPlanSignature.current !== syncedPlanSignature.current
        ) {
          return
        }
        firstPull.current = false
        syncedPlanSignature.current = signature

        // The database row is the source of truth, so a rename, a new
        // traveller or a changed mode on another device lands here too.
        setParticipants(
          group.participants.filter(
            (person) => !removedParticipantIds.current.has(person.id),
          ),
        )
        setMood(group.mood)
        setFairness(group.fairness)
        setMetroFriendly(group.metroFriendly)
        setMeetTime(group.meetTime)
        setGroupTitle(group.title ?? '')
        setDecision(group.decision ?? null)
        setInvite((previous) => {
          if (!previous) return previous
          const pollId = group.pollId ?? previous.pollId
          if (previous.expiresAt === group.expiresAt && previous.pollId === pollId) {
            return previous
          }
          return { ...previous, expiresAt: group.expiresAt, pollId }
        })
      } catch (error) {
        // A 404 means the 7-day plan is genuinely gone; anything else is a
        // transient hiccup and the next tick retries.
        if (error instanceof ApiError && error.status === 404 && !groupGone.current) {
          stopSyncing(
            'This shared plan expired. Everyone and the settings are still here — create a new invite to keep syncing.',
          )
        }
      }
    }

    void pull()
    const timer = window.setInterval(pull, 5_000)
    return () => {
      cancelled = true
      controller.abort()
      window.clearInterval(timer)
    }
  }, [inviteId, tabVisible])

  // Push local edits (a moved pin, a renamed friend, a new mood) so other
  // devices see them. The plan is created in the database on the first push,
  // so even a plan that was never shared lives somewhere durable.
  useEffect(() => {
    if (participants.length === 0) return
    if (!groupHydrated.current) return
    if (planFingerprint === syncedPlanSignature.current) return

    const plan = {
      participants,
      mood,
      fairness,
      metroFriendly,
      meetTime,
      title: groupTitle,
      decision,
    }
    const timer = window.setTimeout(async () => {
      try {
        const saved = await ensureGroupInvite(inviteId ?? null, plan)
        // The row already holds exactly this plan; do not echo it back.
        syncedPlanSignature.current = planFingerprint
        setInvite({
          id: saved.id,
          url: `${window.location.origin}/g/${saved.id}`,
          expiresAt: saved.expiresAt,
          pollId: saved.pollId,
        })
      } catch {
        // The next edit or poll retries.
      }
    }, 700)

    return () => window.clearTimeout(timer)
  }, [
    inviteId,
    planFingerprint,
    participants,
    mood,
    fairness,
    metroFriendly,
    meetTime,
    groupTitle,
    decision,
  ])

  const rankedVenues = useMemo(() => {
    if (venues.length === 0 || participants.length < MIN_PARTICIPANTS) return []
    return rankVenues({
      venues: venues.map((venue) => ({
        ...venue,
        travelTimesSec: matrix[venue.id] ?? {},
      })),
      participants,
      mode: fairness,
      metroFriendly,
      meetTime,
      now: clock,
    })
  }, [venues, matrix, participants, fairness, metroFriendly, meetTime, clock])

  // Result filters: closed spots, non-veg spots and over-budget spots drop out.
  // A venue with no opening hours, no veg flag or no price band is kept.
  const visibleVenues = useMemo(() => {
    let list = rankedVenues
    if (openOnly) list = list.filter((venue) => venue.openStatus !== 'CLOSED')
    if (vegOnly) list = list.filter((venue) => venue.servesVegetarianFood !== false)
    if (budget !== 'any') {
      const ceiling = budget === 'cheap' ? 1 : 2
      list = list.filter(
        (venue) => typeof venue.priceLevel !== 'number' || venue.priceLevel <= ceiling,
      )
    }
    return list
  }, [rankedVenues, openOnly, vegOnly, budget])

  const filtersActive = openOnly || vegOnly || budget !== 'any'

  const whatsappText = useMemo(
    () =>
      buildWhatsAppText({
        venues: visibleVenues.slice(0, 3),
        participants,
        mood,
        fairness,
        shareUrl,
        estimated: estimatedProfiles,
      }),
    [visibleVenues, participants, mood, fairness, shareUrl, estimatedProfiles],
  )

  // Hovering a card previews that spot; otherwise the selected spot stays lit.
  const highlightedVenueId = useMemo(() => {
    if (hoveredVenueId && rankedVenues.some((venue) => venue.id === hoveredVenueId)) {
      return hoveredVenueId
    }
    return selectedVenueId
  }, [hoveredVenueId, rankedVenues, selectedVenueId])

  // Keep an explicit pick (including one from a shared link), else pick the best.
  useEffect(() => {
    if (visibleVenues.length === 0) return
    setSelectedVenueId((previous) =>
      previous && visibleVenues.some((venue) => venue.id === previous)
        ? previous
        : visibleVenues[0].id,
    )
  }, [visibleVenues])

  /** Manual re-run of the venue + travel-time search, even if nothing changed. */
  const refreshResults = useCallback(() => setRefreshToken((count) => count + 1), [])

  const updateParticipant = useCallback((id: string, patch: Partial<Participant>) => {
    setParticipants((previous) =>
      previous.map((participant) =>
        participant.id === id ? { ...participant, ...patch } : participant,
      ),
    )
  }, [])

  const removeParticipant = useCallback((id: string) => {
    // Do not let the invite poll resurrect someone removed on this device.
    removedParticipantIds.current.add(id)
    setParticipants((previous) => previous.filter((participant) => participant.id !== id))
  }, [])

  /** Pins the agreed spot into the shared plan so every phone shows it. */
  const lockVenue = useCallback((venue: RankedVenue) => {
    setDecision({
      venueId: venue.id,
      name: venue.name,
      address: venue.address,
      lat: venue.lat,
      lng: venue.lng,
      decidedAt: new Date().toISOString(),
    })
  }, [])

  const unlockVenue = useCallback(() => setDecision(null), [])

  /** Creates the shared group and its /join/:id invite link. */
  const createInvite = useCallback(async () => {
    setInviteBusy(true)
    setInviteError(null)
    try {
      const plan = {
        participants,
        mood,
        fairness,
        metroFriendly,
        meetTime,
        title: groupTitle,
        decision,
      }
      const created = await createGroupInvite(plan)
      // Our own plan is already saved; do not push it straight back.
      syncedPlanSignature.current = planSignature(plan)
      groupHydrated.current = true
      groupGone.current = false
      setInvite(created)
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Could not create the invite link.')
    } finally {
      setInviteBusy(false)
    }
  }, [participants, mood, fairness, metroFriendly, meetTime, groupTitle, decision])

  const addParticipantAt = useCallback(
    (lat: number, lng: number, label?: string) => {
      if (participants.length >= MAX_PARTICIPANTS) {
        setNotice(`Up to ${MAX_PARTICIPANTS} people — remove someone to add another.`)
        return
      }

      const id = newParticipantId()
      setParticipants((previous) => {
        if (previous.length >= MAX_PARTICIPANTS) return previous
        const base = defaultParticipant(id, previous.length)
        return [...previous, { ...base, lat, lng, label: label ?? base.label }]
      })

      // Reverse-geocode dropped pins into a friendly neighbourhood label.
      if (!label) {
        reverseGeocode(lat, lng)
          .then((name) => {
            if (!name) return
            setParticipants((previous) =>
              previous.map((participant) =>
                participant.id === id && participant.label.startsWith('Friend')
                  ? { ...participant, label: name }
                  : participant,
              ),
            )
          })
          .catch(() => undefined)
      }
    },
    [participants.length],
  )

  const useMyLocation = useCallback(async () => {
    if (!('geolocation' in navigator)) {
      setError('This browser has no geolocation. Drop a pin on the map instead.')
      return
    }
    if (participants.length >= MAX_PARTICIPANTS) {
      setNotice(`Up to ${MAX_PARTICIPANTS} people — remove someone to add another.`)
      return
    }

    // Fail fast when the browser has already blocked location, instead of
    // waiting out the geolocation timeout and blaming it on a timeout.
    try {
      const permission = await navigator.permissions.query({ name: 'geolocation' })
      if (permission.state === 'denied') {
        setError(LOCATION_BLOCKED)
        return
      }
    } catch {
      // No Permissions API — the direct call below still works or explains itself.
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords
        const id = newParticipantId()
        setParticipants((previous) => {
          if (previous.length >= MAX_PARTICIPANTS) return previous
          return [
            ...previous,
            {
              ...defaultParticipant(id, previous.length),
              lat: latitude,
              lng: longitude,
              label: 'Me',
            },
          ]
        })

        reverseGeocode(latitude, longitude)
          .then((name) => {
            if (!name) return
            setParticipants((previous) =>
              previous.map((participant) =>
                participant.id === id
                  ? { ...participant, label: shortLabel(`Me · ${name}`, 26) }
                  : participant,
              ),
            )
          })
          .catch(() => undefined)
      },
      (positionError) => {
        setError(
          positionError.code === positionError.PERMISSION_DENIED
            ? LOCATION_BLOCKED
            : `Location unavailable (${positionError.message}). Drop a pin on the map instead.`,
        )
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    )
  }, [participants.length])

  const addFromSearch = useCallback(
    (result: PlaceResult) => addParticipantAt(result.lat, result.lng, shortLabel(result.label)),
    [addParticipantAt],
  )

  const groupSummary = useMemo(() => {
    if (participants.length === 0) return 'No pins yet — tap the map to add one.'
    if (participants.length === 1) return 'Add one more person to rank fair meeting spots.'
    return `${participants.length} people · spread ${groupSpreadKm(
      participants,
    ).toFixed(1)} km · ${zone.radiusKm.toFixed(1)} km search zone`
  }, [participants, zone.radiusKm])

  return (
    <div className="flex h-full min-h-screen flex-col bg-background">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/80 px-4 py-2.5 backdrop-blur md:px-6">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary text-base font-black text-primary-foreground">
            V
          </div>
          <div>
            <h1 className="text-base font-semibold leading-tight tracking-tight">VennSpot</h1>
            <p className="text-[11px] leading-tight text-muted-foreground">
              The fairest place to meet
            </p>
          </div>
        </div>

      </header>

      {(notice || error) && (
        <div className="flex items-start justify-between gap-2 border-b bg-amber-50 px-4 py-2 text-xs text-amber-900 md:px-6">
          <span>{notice ?? error}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => {
              setNotice(null)
              setError(null)
            }}
            className="rounded p-0.5 hover:bg-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <main className="flex flex-1 flex-col overflow-hidden md:flex-row">
        <section className="relative h-[42vh] min-h-[280px] shrink-0 md:h-auto md:min-h-0 md:flex-1">
          <ZoneControl
            center={zone.center}
            label={zoneAnchor?.label}
            active={Boolean(zoneAnchor)}
            onSelect={(result) =>
              setZoneAnchor({ lat: result.lat, lng: result.lng, label: result.label })
            }
            onReset={() => setZoneAnchor(null)}
          />

          <MapView
            participants={participants}
            venues={visibleVenues.slice(0, 10)}
            highlightedVenueId={highlightedVenueId}
            onSelectVenue={setSelectedVenueId}
            onAddParticipant={(lat, lng) => addParticipantAt(lat, lng)}
            onMoveParticipant={(id, lat, lng) => updateParticipant(id, { lat, lng })}
            zone={zone}
          />

          <div className="pointer-events-none absolute left-3 top-3 z-[700] rounded-lg border bg-card/95 px-2.5 py-1.5 text-[11px] text-muted-foreground shadow-panel">
            {participants.length === 0 ? (
              <span className="font-medium text-foreground">Tap the map to drop a pin</span>
            ) : (
              <span>
                {participants.length} pin{participants.length === 1 ? '' : 's'} ·{' '}
                {zone.radiusKm.toFixed(1)} km zone
              </span>
            )}
          </div>
        </section>

        <aside className="flex-1 overflow-y-auto border-t bg-muted/30 md:w-[420px] md:flex-none md:border-l md:border-t-0 lg:w-[460px]">
          <div className="space-y-3 p-3 md:p-4">
            <ParticipantsSection
              participants={participants}
              bias={zone.center}
              customWeights={fairness === 'CUSTOM_WEIGHTS'}
              groupSummary={groupSummary}
              onAddFromSearch={addFromSearch}
              onUseMyLocation={useMyLocation}
              onChange={updateParticipant}
              onRemove={removeParticipant}
              invite={invite}
              inviteBusy={inviteBusy}
              inviteError={inviteError}
              onCreateInvite={createInvite}
              title={groupTitle}
              onTitleChange={setGroupTitle}
              onLeave={() => stopSyncing('Stopped syncing this plan on this device.')}
            />

            <ControlsSection
              mood={mood}
              onMoodChange={setMood}
              fairness={fairness}
              onFairnessChange={setFairness}
              metroFriendly={metroFriendly}
              onMetroFriendlyChange={setMetroFriendly}
              openOnly={openOnly}
              onOpenOnlyChange={setOpenOnly}
              vegOnly={vegOnly}
              onVegOnlyChange={setVegOnly}
              budget={budget}
              onBudgetChange={setBudget}
              meetTime={meetTime}
              onMeetTimeChange={setMeetTime}
              onSearch={refreshResults}
              searching={loading}
              canSearch={participants.length >= MIN_PARTICIPANTS}
            />

            {decision && (
              <DecisionBanner
                decision={decision}
                title={groupTitle}
                meetTime={meetTime}
                onUnlock={unlockVenue}
              />
            )}

            <VenuesSection
              venues={visibleVenues}
              participants={participants}
              loading={loading}
              mode={fairness}
              mood={mood}
              metroFriendly={metroFriendly}
              openOnly={openOnly}
              filtered={filtersActive}
              estimated={estimatedProfiles}
              decision={decision}
              onLock={lockVenue}
              onUnlock={unlockVenue}
              selectedVenueId={selectedVenueId}
              onSelect={setSelectedVenueId}
              shareUrl={shareUrl}
              whatsappText={whatsappText}
              onHoverVenue={setHoveredVenueId}
            />

            <PollCreator
              participants={participants}
              venues={visibleVenues}
              mood={mood}
              fairness={fairness}
              groupId={invite?.id ?? null}
              groupPollId={invite?.pollId ?? null}
            />
          </div>
        </aside>
      </main>
    </div>
  )
}
