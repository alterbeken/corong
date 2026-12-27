import { describe, expect, it } from 'vitest'

import { november, october } from '../../test/reports'
import { comparable, recordedSince } from './recorded'

const report = (first_lead_at: string | null, timezone = 'Asia/Jakarta') => ({
  timezone,
  first_lead_at,
  current: november,
  previous: october,
})

describe('a period before that was only partly recorded', () => {
  it.each([
    ['years ago', '2024-01-08T02:00:00Z', undefined],
    // October here is the 30 days before November, so from the 2nd on.
    ['on its first day', '2026-10-02T16:59:00Z', undefined],
    ['a day later', '2026-10-02T17:00:00Z', '2026-10-03'],
    ['on its last day', '2026-10-31T05:00:00Z', '2026-10-31'],
    ['only in the period itself', '2026-11-10T05:00:00Z', '2026-11-10'],
  ])('is left out when the first lead came in %s', (_, first, since) => {
    expect(recordedSince(report(first))).toBe(since)
    expect(comparable(report(first)).previous).toBe(since === undefined ? october : undefined)
    expect(comparable(report(first)).current).toBe(november)
  })

  it('goes by the days of the organization', () => {
    expect(recordedSince(report('2026-10-02T17:00:00Z', 'America/New_York'))).toBeUndefined()
  })

  it('is left out without any lead, and there is no day to name', () => {
    expect(recordedSince(report(null))).toBeUndefined()
    expect(comparable(report(null)).previous).toBeUndefined()
  })
})
