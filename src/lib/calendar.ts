import type { MeetTimeOption } from '@/types'

const pad = (value: number) => String(value).padStart(2, '0')

/** `YYYYMMDDTHHMMSSZ`, the only datetime form every calendar app agrees on. */
const stamp = (date: Date) =>
  [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    'T',
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
    'Z',
  ].join('')

/** ICS text values escape backslashes, newlines, commas and semicolons. */
const escapeText = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')

export interface CalendarEvent {
  title: string
  start: Date
  durationMinutes?: number
  location?: string
  description?: string
}

/** Minimal RFC 5545 calendar with one all-UTC event. */
export function buildIcs(event: CalendarEvent, now: Date = new Date()): string {
  const end = new Date(event.start.getTime() + (event.durationMinutes ?? 120) * 60_000)

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VennSpot//Meetup//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.start.getTime()}-vennspot@vennspot`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(event.start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escapeText(event.title)}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    ...(event.description ? [`DESCRIPTION:${escapeText(event.description)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
}

/** The chosen meet time, or the next full hour when the plan is "now". */
export function meetStart(option: MeetTimeOption, now: Date = new Date()): Date {
  if (option.mode === 'at') {
    const picked = new Date(option.value)
    if (!Number.isNaN(picked.getTime())) return picked
  }

  const next = new Date(now)
  next.setMinutes(0, 0, 0)
  next.setHours(next.getHours() + 1)
  return next
}

/** Hands the file to the browser's download flow. */
export function downloadIcs(filename: string, contents: string): void {
  const blob = new Blob([contents], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
