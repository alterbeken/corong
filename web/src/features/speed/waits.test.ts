import { describe, expect, it } from 'vitest'

import { responseTimeNow } from '../../test/reports'
import { waitGroups, waitLabel } from './waits'

const label = (from_seconds: number, to_seconds: number | null) =>
  waitLabel({ from_seconds, to_seconds, leads: 0, won: 0, lost: 0, win_rate: null })

describe('groups of waiting times', () => {
  it.each([
    [0, 300, 'Di bawah 5 menit'],
    [300, 900, '5\u201315 menit'],
    [900, 3600, '15\u201360 menit'],
    [3600, 14_400, '1\u20134 jam'],
    [14_400, 86_400, '4\u201324 jam'],
    [86_400, null, '24 jam atau lebih'],
  ])('from %s to %s seconds', (from, to, expected) => {
    expect(label(from, to)).toBe(expected)
  })

  it('hold every lead once, with those nobody contacted at the end', () => {
    const groups = waitGroups(responseTimeNow)
    expect(groups.reduce((sum, { leads }) => sum + leads, 0)).toBe(responseTimeNow.leads)
    expect(groups.reduce((sum, { share }) => sum + (share ?? 0), 0)).toBeCloseTo(1)
    expect(groups.at(-1)).toMatchObject({ leads: 79, winRate: null, contacted: false })
  })

  it('have no share of nothing', () => {
    const none = waitGroups({ ...responseTimeNow, leads: 0, not_contacted: 0, buckets: [] })
    expect(none).toEqual([expect.objectContaining({ leads: 0, share: null })])
  })
})
