import { describe, expect, it } from 'vitest'

import { stages } from './stages'
import { waiting } from './waiting'

const now = new Date('2026-12-26T03:00:00Z')
const text = (
  stage: (typeof stages)[number],
  created_at: string,
  closed_at: string | null = null,
) => waiting({ stage, created_at, closed_at }, now, 'Asia/Jakarta')

describe('how long ago, next to a lead', () => {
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
    'is when it came in for %s, because nobody is known to be waiting',
    (stage) => {
      expect(text(stage, '2026-12-14T01:00:00Z')).toBe('masuk 12 hari lalu')
      expect(text(stage, '2026-12-26T02:59:30Z')).toBe('baru saja masuk')
    },
  )

  it.each(['won', 'lost'] as const)('is the day it ended for %s', (stage) => {
    const created = '2025-10-01T00:00:00Z'
    expect(text(stage, created, '2026-11-03T12:42:00Z')).toBe('selesai 3 Nov')
    // The day and the year are those of the organization.
    expect(text(stage, created, '2026-11-03T17:30:00Z')).toBe('selesai 4 Nov')
    expect(text(stage, created, '2025-11-03T12:42:00Z')).toBe('selesai 3 Nov 2025')
    expect(text(stage, created, '2025-12-31T17:30:00Z')).toBe('selesai 1 Jan')
    expect(text(stage, created)).toBe('selesai')
  })
})
