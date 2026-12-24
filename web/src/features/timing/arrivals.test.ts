import { describe, expect, it } from 'vitest'

import { heatmapOf } from '../../test/reports'
import {
  arrivalsOf,
  busiestDays,
  busiestHours,
  levelOf,
  levels,
  rangeOf,
  timesInPeriod,
  weekdays,
} from './arrivals'

const times = (from: string, to: string) =>
  weekdays.map((weekday) => timesInPeriod({ from, to }, weekday))

describe('how often a weekday is in a period', () => {
  it.each([
    // November 2026 starts on a Sunday and ends on a Monday.
    ['2026-11-01', '2026-11-30', [5, 4, 4, 4, 4, 4, 5]],
    ['2026-11-02', '2026-11-08', [1, 1, 1, 1, 1, 1, 1]],
    ['2026-11-04', '2026-11-04', [0, 0, 1, 0, 0, 0, 0]],
    ['2026-11-07', '2026-11-09', [1, 0, 0, 0, 0, 1, 1]],
  ])('from %s to %s', (from, to, expected) => {
    expect(times(from, to)).toEqual(expected)
  })
})

describe('busiest days and hours', () => {
  it('compare days by their average, not by how often they are in the period', () => {
    // 20 on five Mondays is 4 a day, 18 on four Tuesdays is 4.5.
    const arrivals = arrivalsOf(
      heatmapOf([
        [1, 9, 20],
        [2, 9, 8],
        [2, 19, 10],
      ]),
    )
    expect(arrivals.total).toBe(38)
    expect(arrivals.uneven).toBe(true)
    expect(busiestDays(arrivals)).toEqual({ items: [2], leads: 4.5 })
    expect(busiestHours(arrivals)).toEqual({ items: [9], leads: 28 })
  })

  it('name all that are equally busy', () => {
    const arrivals = arrivalsOf(
      heatmapOf([
        [3, 8, 16],
        [4, 20, 16],
      ]),
    )
    expect(busiestDays(arrivals)?.items).toEqual([3, 4])
    expect(busiestHours(arrivals)?.items).toEqual([8, 20])
  })

  it('are not named for a handful of leads', () => {
    const few = arrivalsOf(heatmapOf([[1, 9, 29]]))
    expect(busiestDays(few)).toBeUndefined()
    expect(busiestHours(few)).toBeUndefined()
    expect(busiestHours(arrivalsOf(heatmapOf([[1, 9, 30]])))?.items).toEqual([9])
  })

  it('leave out weekdays that are not in the period', () => {
    const day = { from: '2026-11-04', to: '2026-11-04' }
    const arrivals = arrivalsOf(heatmapOf([[3, 9, 30]], day))
    expect(arrivals.perDay(3)).toBe(30)
    expect(arrivals.perDay(4)).toBeNull()
  })
})

describe('levels of the shade', () => {
  it('are quarters of the busiest cell, and none only for no leads', () => {
    expect([0, 1, 10, 11, 20, 30, 31, 40].map((leads) => levelOf(leads, 40))).toEqual([
      0, 1, 1, 2, 2, 3, 4, 4,
    ])
    expect(levelOf(0, 0)).toBe(0)
  })

  it('have the ranges the key gives them', () => {
    for (let highest = 1; highest <= 60; highest++) {
      for (let leads = 0; leads <= highest; leads++) {
        const inRange = ([0, ...levels] as const).filter((level) => {
          const [from = 1, to = 0] = rangeOf(level, highest) ?? []
          return leads >= from && leads <= to
        })
        expect(inRange, `${String(leads)} of ${String(highest)}`).toEqual([levelOf(leads, highest)])
      }
    }
  })
})
