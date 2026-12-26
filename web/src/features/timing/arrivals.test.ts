import { describe, expect, it } from 'vitest'

import { heatmapOf } from '../../test/reports'
import {
  arrivalsOf,
  busiestDays,
  busiestHours,
  fullestParts,
  levelOf,
  levels,
  parts,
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
    // A Tuesday to the Sunday after it.
    ['2026-11-03', '2026-11-08', [0, 1, 1, 1, 1, 1, 1]],
    // The longest period, 731 days: 104 weeks, a Sunday, a Monday and a Tuesday.
    ['2024-12-01', '2026-12-01', [105, 105, 104, 104, 104, 104, 105]],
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

  it('are a tie when the averages are equal and the counts are not', () => {
    // 20 on five Mondays and 16 on four Tuesdays are both 4 a day.
    const arrivals = arrivalsOf(
      heatmapOf([
        [1, 9, 20],
        [2, 14, 16],
      ]),
    )
    expect(busiestDays(arrivals)).toEqual({ items: [1, 2], leads: 4 })
    expect(busiestHours(arrivals)).toEqual({ items: [9], leads: 20 })
  })

  it('are only days of the period when it is shorter than a week', () => {
    // Saturday to Monday, with exactly 30 leads.
    const weekend = { from: '2026-11-07', to: '2026-11-09' }
    const arrivals = arrivalsOf(
      heatmapOf(
        [
          [1, 0, 10],
          [6, 23, 10],
          [7, 23, 10],
        ],
        weekend,
      ),
    )
    expect(busiestDays(arrivals)).toEqual({ items: [1, 6, 7], leads: 10 })
    expect(busiestHours(arrivals)).toEqual({ items: [23], leads: 20 })
  })

  it('are not named for a handful of leads', () => {
    const few = arrivalsOf(heatmapOf([[1, 9, 29]]))
    expect(busiestDays(few)).toBeUndefined()
    expect(busiestHours(few)).toBeUndefined()
    expect(busiestHours(arrivalsOf(heatmapOf([[1, 9, 30]])))?.items).toEqual([9])
  })

  it('count today only for the hours that are over', () => {
    // Thursday 26 November, 10 o'clock. One lead at 9 every Thursday, two at 20 on
    // the three that are over.
    const period = { from: '2026-11-05', to: '2026-11-26' }
    const cells = heatmapOf(
      [
        [4, 9, 4],
        [4, 20, 6],
        [5, 9, 9],
      ],
      period,
    )
    const during = arrivalsOf(cells, { day: '2026-11-26', hour: 10 })
    expect(during.times(4, 10)).toBe(4)
    expect(during.times(4, 11)).toBe(3)
    expect(during.perDay(4)).toBe(3)
    expect(during.perDay(5)).toBe(3)
    expect(during.unfinished).toBe(true)
    // The day after it is an evening without leads.
    const later = arrivalsOf(cells, { day: '2026-11-27', hour: 0 })
    expect(later.perDay(4)).toBe(2.5)
    expect(later.unfinished).toBe(false)
  })

  it('have no average for a day that was never over', () => {
    const today = { from: '2026-11-04', to: '2026-11-04' }
    const cells = heatmapOf([[3, 9, 30]], today)
    const morning = arrivalsOf(cells, { day: '2026-11-04', hour: 22 })
    expect(morning.perDay(3)).toBeNull()
    expect(morning.onDay(3)).toBe(30)
    expect(arrivalsOf(cells, { day: '2026-11-04', hour: 23 }).perDay(3)).toBe(30)
  })

  it('leave out weekdays that are not in the period', () => {
    const day = { from: '2026-11-04', to: '2026-11-04' }
    const arrivals = arrivalsOf(heatmapOf([[3, 9, 30]], day))
    expect(arrivals.perDay(3)).toBe(30)
    expect(arrivals.perDay(4)).toBeNull()
  })
})

describe('parts of the day', () => {
  // One lead in the first hour, two in the second, and so on.
  const arrivals = arrivalsOf(
    heatmapOf(
      weekdays.flatMap((weekday) =>
        Array.from({ length: 24 }, (_, hour): [number, number, number] => [
          weekday,
          hour,
          hour + 1,
        ]),
      ),
    ),
  )

  it('hold every hour once', () => {
    const all = parts.flatMap(({ first, last }) =>
      Array.from({ length: last - first + 1 }, (_, index) => first + index),
    )
    expect(all).toEqual(Array.from({ length: 24 }, (_, hour) => hour))
  })

  it('add up to the day and to the period', () => {
    // 1 to 11, 12 to 15, 16 to 18 and 19 to 24.
    expect(parts.map((part) => arrivals.inPart(part, 3))).toEqual([66, 54, 51, 129])
    for (const weekday of weekdays) {
      const day = parts.reduce((sum, part) => sum + arrivals.inPart(part, weekday), 0)
      expect(day).toBe(arrivals.onDay(weekday))
    }
    expect(parts.reduce((sum, part) => sum + arrivals.inPart(part), 0)).toBe(arrivals.total)
  })

  it('are named by how many came in, with enough leads', () => {
    expect(fullestParts(arrivals)?.items.map(({ name }) => name)).toEqual(['night'])
    expect(fullestParts(arrivalsOf(heatmapOf([[1, 9, 29]])))).toBeUndefined()
    const tie = arrivalsOf(
      heatmapOf([
        [1, 10, 15],
        [1, 11, 15],
      ]),
    )
    expect(fullestParts(tie)?.items.map(({ name }) => name)).toEqual(['morning', 'noon'])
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
