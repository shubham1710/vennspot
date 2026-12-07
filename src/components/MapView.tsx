import { useEffect, useMemo } from 'react'
import L from 'leaflet'
import {
  Circle,
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  Tooltip,
  ZoomControl,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import { DEFAULT_CENTER, PROFILE_LABELS, type Participant, type RankedVenue } from '@/types'

const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

interface MapViewProps {
  participants: Participant[]
  venues: RankedVenue[]
  /** Card hover or selection — whichever spot is currently previewed. */
  highlightedVenueId: string | null
  onSelectVenue: (venueId: string) => void
  onAddParticipant: (lat: number, lng: number) => void
  onMoveParticipant: (id: string, lat: number, lng: number) => void
  zone: { center: { lat: number; lng: number }; radiusKm: number }
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ??
      char,
  )

function participantIcon(color: string, label: string) {
  const initial = escapeHtml((label.trim().charAt(0) || '?').toUpperCase())
  return L.divIcon({
    className: '',
    html: `<div class="pin" style="background:${color}">${initial}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  })
}

function venueIcon(rank: number, selected: boolean) {
  return L.divIcon({
    className: '',
    html: `<div class="pin pin-venue${selected ? ' pin-venue-selected' : ''}">${rank}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })
}

function ClickToAdd({ onAdd }: { onAdd: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(event) {
      onAdd(event.latlng.lat, event.latlng.lng)
    },
  })
  return null
}

function FitToParticipants({ points, fitKey }: { points: Participant[]; fitKey: string }) {
  const map = useMap()

  useEffect(() => {
    if (points.length === 0) return
    if (points.length === 1) {
      map.flyTo([points[0].lat, points[0].lng], 13, { duration: 0.6 })
      return
    }
    const bounds = L.latLngBounds(
      points.map((point) => [point.lat, point.lng] as [number, number]),
    )
    map.fitBounds(bounds.pad(0.3), { animate: true, maxZoom: 14 })
    // Only re-fit when the group changes membership, not on every drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey])

  return null
}

export function MapView({
  participants,
  venues,
  highlightedVenueId,
  onSelectVenue,
  onAddParticipant,
  onMoveParticipant,
  zone,
}: MapViewProps) {
  const fitKey = participants.map((participant) => participant.id).join('|')

  const participantIcons = useMemo(() => {
    const icons: Record<string, L.DivIcon> = {}
    for (const participant of participants) {
      icons[participant.id] = participantIcon(participant.color, participant.label)
    }
    return icons
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participants.map((p) => `${p.id}:${p.color}:${p.label}`).join('|')])

  const venueIcons = useMemo(() => {
    const icons: Record<string, L.DivIcon> = {}
    venues.forEach((venue, index) => {
      icons[venue.id] = venueIcon(index + 1, venue.id === highlightedVenueId)
    })
    return icons
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venues.map((v) => `${v.id}:${v.id === highlightedVenueId ? 1 : 0}`).join('|')])

  const selectedVenue = highlightedVenueId
    ? venues.find((venue) => venue.id === highlightedVenueId)
    : undefined

  return (
    <MapContainer
      center={[DEFAULT_CENTER.lat, DEFAULT_CENTER.lng]}
      zoom={12}
      zoomControl={false}
      scrollWheelZoom
      className="h-full w-full"
    >
      <TileLayer url={TILE_URL} attribution={ATTRIBUTION} maxZoom={19} />
      <ZoomControl position="bottomright" />
      <ClickToAdd onAdd={onAddParticipant} />
      <FitToParticipants points={participants} fitKey={fitKey} />

      {participants.length >= 2 && (
        <Circle
          center={[zone.center.lat, zone.center.lng]}
          radius={zone.radiusKm * 1000}
          pathOptions={{
            color: '#4f46e5',
            weight: 1.5,
            dashArray: '6 6',
            fillColor: '#6366f1',
            fillOpacity: 0.06,
          }}
        />
      )}

      {/* Dashed preview lines from each person to the highlighted spot. */}
      {selectedVenue &&
        participants.map((participant) => (
          <Polyline
            key={`${participant.id}:${selectedVenue.id}`}
            positions={[
              [participant.lat, participant.lng],
              [selectedVenue.lat, selectedVenue.lng],
            ]}
            pathOptions={{
              color: participant.color,
              weight: 2,
              opacity: 0.75,
              dashArray: '6 8',
              lineCap: 'round',
            }}
            interactive={false}
          />
        ))}

      {venues.map((venue, index) => (
        <Marker
          key={venue.id}
          position={[venue.lat, venue.lng]}
          icon={venueIcons[venue.id]}
          bubblingMouseEvents={false}
          eventHandlers={{ click: () => onSelectVenue(venue.id) }}
        >
          <Tooltip direction="top" offset={[0, -14]} opacity={1}>
            <span className="text-xs font-semibold">
              #{index + 1} {venue.name}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {' '}
              · {venue.rating.toFixed(1)}★
            </span>
          </Tooltip>
        </Marker>
      ))}

      {participants.map((participant) => (
        <Marker
          key={participant.id}
          position={[participant.lat, participant.lng]}
          icon={participantIcons[participant.id]}
          draggable
          bubblingMouseEvents={false}
          eventHandlers={{
            dragend: (event) => {
              const marker = event.target as L.Marker
              const { lat, lng } = marker.getLatLng()
              onMoveParticipant(participant.id, lat, lng)
            },
          }}
        >
          <Tooltip direction="top" offset={[0, -16]} opacity={1}>
            <span className="text-xs font-semibold">{participant.label}</span>
            <span className="text-[11px] text-muted-foreground">
              {' '}
              · {PROFILE_LABELS[participant.profile].label}
            </span>
          </Tooltip>
        </Marker>
      ))}
    </MapContainer>
  )
}
