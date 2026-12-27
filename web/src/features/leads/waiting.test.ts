import { describe, expect, it } from 'vitest'

import { stages } from './stages'
import { cameIn, waiting } from './waiting'

const now = new Date('2026-12-26T03:00:00Z')
type Stage = (typeof stages)[number]
const text = (stage: Stage, stage_since: string) =>
  waiting({ stage, created_at: '2025-10-01T00:00:00Z', stage_since }, now, 'Asia/Jakarta')

describe('since when a lead is in its stage', () => {
  it.each([
    ['2026-12-26T00:00:00Z', 'menunggu 3 jam'],
    ['2026-12-26T02:13:00Z', 'menunggu 47 menit'],
    ['2026-12-26T01:06:00Z', 'menunggu 1 jam 54 menit'],
    // Not two days yet.
    ['2026-12-24T03:01:00Z', 'menunggu 47 jam 59 menit'],
    ['2026-12-24T03:00:00Z', 'menunggu 2 hari'],
    ['2026-12-26T02:59:30Z', 'baru saja masuk'],
    // The clock of the device is behind.
    ['2026-12-26T03:04:00Z', 'baru saja masuk'],
  ])('is a wait for a new lead of %s: %s', (created, expected) => {
    expect(text('new', created)).toBe(expected)
  })

  it.each(['contacted', 'qualified', 'proposal'] as const)(
    'is no wait for %s, because nobody is known to be waiting',
    (stage) => {
      expect(text(stage, '2026-12-14T01:00:00Z')).toBe('sejak 12 hari lalu')
      expect(text(stage, '2026-12-26T02:59:30Z')).toBe('baru saja')
    },
  )

  // Whom to contact goes by the calendar, and the two must not disagree about 7 or 30 days.
  it('counts whole days from a week on', () => {
    // 23:50 on 26 November and on 19 December in Jakarta.
    expect(text('new', '2026-11-25T16:50:00Z')).toBe('menunggu 31 hari')
    expect(text('contacted', '2026-12-19T16:50:00Z')).toBe('sejak 7 hari lalu')
    expect(text('contacted', '2026-12-19T17:10:00Z')).toBe('sejak 6 hari 9 jam lalu')
  })

  it.each(['won', 'lost'] as const)('is the day it ended for %s', (stage) => {
    expect(text(stage, '2026-11-03T12:42:00Z')).toBe('selesai 3 Nov')
    // The day and the year are those of the organization.
    expect(text(stage, '2026-11-03T17:30:00Z')).toBe('selesai 4 Nov')
    expect(text(stage, '2025-11-03T12:42:00Z')).toBe('selesai 3 Nov 2025')
    expect(text(stage, '2025-12-31T17:30:00Z')).toBe('selesai 1 Jan')
  })

  it('has when it came in below, unless that is the same time', () => {
    const came = (stage: Stage, created_at: string) =>
      cameIn({ stage, created_at, stage_since: '2026-12-25T00:00:00Z' }, now, 'Asia/Jakarta')
    expect(came('new', '2026-12-25T00:00:00Z')).toBeUndefined()
    expect(came('contacted', '2026-11-03T17:30:00Z')).toBe('masuk 4 Nov')
    expect(came('won', '2025-11-03T12:42:00Z')).toBe('masuk 3 Nov 2025')
  })
})
