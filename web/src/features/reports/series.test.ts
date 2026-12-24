import { describe, expect, it } from 'vitest'

import { daily, november, october } from '../../test/reports'
import { pointsOf } from './series'

const timezone = 'Asia/Jakarta'

describe('points of the chart', () => {
  it('keeps the months of a longer previous period, also over the new year', () => {
    // 122 days: 1 March to 30 June, and before that 30 October to 28 February.
    const points = pointsOf(
      {
        timezone,
        current: {
          from: '2026-03-01',
          to: '2026-06-30',
          buckets: [
            { start: '2026-03-01', end: '2026-03-31', value: 4 },
            { start: '2026-04-01', end: '2026-04-30', value: 0 },
            { start: '2026-05-01', end: '2026-05-31', value: null },
            { start: '2026-06-01', end: '2026-06-30', value: 7 },
          ],
        },
        previous: {
          from: '2025-10-30',
          to: '2026-02-28',
          buckets: [
            { start: '2025-10-30', end: '2025-10-31', value: 1 },
            { start: '2025-11-01', end: '2025-11-30', value: 2 },
            { start: '2025-12-01', end: '2025-12-31', value: 3 },
            { start: '2026-01-01', end: '2026-01-31', value: 5 },
            { start: '2026-02-01', end: '2026-02-28', value: 6 },
          ],
        },
      },
      'month',
    )
    expect(points.map(({ label, value }) => [label, value])).toEqual([
      ['', null],
      ['Mar 2026', 4],
      // No leads is a number, no rate is not.
      ['Apr 2026', 0],
      ['Mei 2026', null],
      ['Jun 2026', 7],
    ])
    expect(points.map(({ previousLabel, previous }) => [previousLabel, previous])).toEqual([
      ['Okt 2025', 1],
      ['Nov 2025', 2],
      ['Des 2025', 3],
      ['Jan 2026', 5],
      ['Feb 2026', 6],
    ])
    expect(points[0]?.previousTitle).toMatch(/^30\s*\u2013\s*31 Okt 2025$/)
    expect(points[0]?.title).toBe('')
  })

  it('has an empty side without a previous period', () => {
    const [point] = pointsOf({ timezone, current: daily(november, [11]) }, 'day')
    expect(point).toEqual({
      label: '1 Nov',
      title: '1 Nov 2026',
      value: 11,
      previousLabel: '',
      previousTitle: '',
      previous: null,
    })
  })

  it('lays the first days on top of each other', () => {
    const points = pointsOf(
      { timezone, current: daily(november, [1, 2]), previous: daily(october, [3, 4]) },
      'day',
    )
    expect(points.map(({ label, previousLabel }) => [label, previousLabel])).toEqual([
      ['1 Nov', '2 Okt'],
      ['2 Nov', '3 Okt'],
    ])
  })
})
