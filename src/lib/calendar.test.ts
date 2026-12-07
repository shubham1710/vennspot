import { describe, expect, it } from 'vitest'
import { buildIcs, meetStart } from './calendar'

describe('buildIcs', () => {
  it('writes a single all-UTC event', () => {
    const ics = buildIcs(
      {
        title: 'Toit, Indiranagar; 8pm',
        location: 'Indiranagar, Bengaluru',
        start: new Date('2026-06-13T19:00:00Z'),
      },
      new Date('2026-06-12T10:00:00Z'),
    )

    expect(ics.startsWith('BEGIN:VCALENDAR')).toBe(true)
    expect(ics).toContain('DTSTART:20260613T190000Z')
    expect(ics).toContain('DTEND:20260613T210000Z')
    expect(ics).toContain('DTSTAMP:20260612T100000Z')
    // Commas and semicolons must be escaped inside text fields.
    expect(ics).toContain('SUMMARY:Toit\\, Indiranagar\\; 8pm')
    expect(ics.endsWith('END:VCALENDAR')).toBe(true)
  })

  it('honours a custom duration', () => {
    const ics = buildIcs({
      title: 'Coffee',
      start: new Date('2026-06-13T09:00:00Z'),
      durationMinutes: 45,
    })
    expect(ics).toContain('DTEND:20260613T094500Z')
  })
})

describe('meetStart', () => {
  it('uses the picked time when there is one', () => {
    const start = meetStart({ mode: 'at', value: '2026-06-13T20:30' })
    expect(start.getHours()).toBe(20)
    expect(start.getMinutes()).toBe(30)
  })

  it('rounds "now" up to the next hour', () => {
    const start = meetStart({ mode: 'now' }, new Date('2026-06-13T18:20:00'))
    expect(start.getHours()).toBe(19)
    expect(start.getMinutes()).toBe(0)
  })
})
