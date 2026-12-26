import { describe, expect, it } from 'vitest'

import { addDays } from '../../lib/calendar'
import { cohort } from '../../test/reports'
import { sameWeeks, spans, wonWithin } from './weeks'

describe('won within a number of days', () => {
  it('is a share once every lead of the week had its days', () => {
    const week = cohort('2026-11-02', '2026-11-08', 40, [2, 5, 6], 2)
    expect(wonWithin(week, 14)).toEqual({ state: 'old', count: 5, share: 0.125 })
    // Leads came in until midnight after the 8th, so 30 days are over on 9 December.
    expect(wonWithin(week, 30)).toEqual({ state: 'young', count: 6, ready: '2026-12-09' })
  })

  it.each([
    // A week of one day, cut by the end of the period: its leads came in until
    // midnight after the 30th.
    ['2026-11-30', '2026-11-30', 7, '2026-12-08'],
    ['2026-12-21', '2026-12-27', 14, '2027-01-11'],
    // February 2028 has 29 days.
    ['2028-01-24', '2028-01-30', 30, '2028-03-01'],
  ] as const)('of the week %s to %s, %d days are over on %s', (start, end, span, ready) => {
    expect(wonWithin(cohort(start, end, 1, [0, 0, 0], 0), span)).toEqual({
      state: 'young',
      count: 0,
      ready,
    })
  })

  it('is 0% when nobody was won, which is not the same as too young', () => {
    expect(wonWithin(cohort('2026-11-02', '2026-11-08', 40, [0, 0, 0]), 7)).toEqual({
      state: 'old',
      count: 0,
      share: 0,
    })
  })

  it('is nothing for a week without leads, whatever its age', () => {
    expect(wonWithin(cohort('2026-11-02', '2026-11-08', 0, [0, 0, 0]), 7)).toEqual({
      state: 'none',
    })
  })
})

describe('all three figures from the same weeks', () => {
  const weeks = [
    cohort('2026-10-05', '2026-10-11', 10, [1, 2, 4]),
    cohort('2026-10-12', '2026-10-18', 0, [0, 0, 0]),
    cohort('2026-10-19', '2026-10-25', 30, [3, 6, 7]),
    cohort('2026-10-26', '2026-11-01', 60, [30, 30, 30], 2),
    cohort('2026-11-02', '2026-11-08', 60, [9, 9, 9], 0),
  ]
  const figures = (some: typeof weeks) => {
    const { within, longest, leads, weeks: count } = sameWeeks(some)
    return { longest, leads, weeks: count, won: spans.map((span) => within(span)?.won) }
  }

  it('are of the weeks that have had 30 days, added up as leads', () => {
    // The 60 leads of the fourth week had 7 and 14 days, but are in none of them.
    expect(figures(weeks)).toEqual({ longest: 30, leads: 40, weeks: 2, won: [4, 8, 11] })
    expect(sameWeeks(weeks).within(7)?.share).toBe(0.1)
  })

  it('leave out the longer ones when no week is old enough', () => {
    const [, , , fourth, last] = weeks
    if (fourth === undefined || last === undefined) throw new Error('no young weeks')
    expect(figures([fourth, last])).toEqual({
      longest: 14,
      leads: 60,
      weeks: 1,
      won: [30, 30, undefined],
    })
    const week = cohort('2026-11-02', '2026-11-08', 20, [2, 3, 3], 1)
    expect(figures([week, last])).toMatchObject({ longest: 7, won: [2, undefined, undefined] })
    expect(figures([last])).toEqual({
      longest: undefined,
      leads: 0,
      weeks: 0,
      won: [undefined, undefined, undefined],
    })
  })

  it('are none when the only old weeks had no leads', () => {
    const [, empty, , , last] = weeks
    if (empty === undefined || last === undefined) throw new Error('no empty week')
    expect(figures([empty])).toEqual({
      longest: undefined,
      leads: 0,
      weeks: 0,
      won: [undefined, undefined, undefined],
    })
    // The week without leads is old enough for 30 days, but says nothing.
    const week = cohort('2026-11-02', '2026-11-08', 20, [2, 3, 3], 2)
    expect(figures([empty, week, last])).toEqual({
      longest: 14,
      leads: 20,
      weeks: 1,
      won: [2, 3, undefined],
    })
  })

  it('never go down from 7 to 14 to 30 days, whatever the weeks are like', () => {
    // A fixed sequence of numbers, so the test always sees the same weeks.
    let state = 20_261_226
    const below = (limit: number) => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
      return Math.floor((state / 2 ** 32) * limit)
    }
    const seen = new Set<number | undefined>()
    for (let round = 0; round < 2000; round++) {
      const some = Array.from({ length: below(8) }, (_, index) => {
        const start = addDays('2026-01-05', index * 7)
        const leads = below(4) === 0 ? 0 : 1 + below(60)
        // Whoever was won within 7 days was won within 14 and 30 too.
        const in7 = below(leads + 1)
        const in14 = in7 + below(leads - in7 + 1)
        const in30 = in14 + below(leads - in14 + 1)
        return { leads, in30, old: below(4), start, won: [in7, in14, in30] as const }
      })
      const { within, longest, leads } = sameWeeks(
        some.map(({ leads, old, start, won }) =>
          cohort(start, addDays(start, 6), leads, [...won], old),
        ),
      )
      seen.add(longest)
      // How many of the spans the oldest week with leads has had.
      const most = Math.max(0, ...some.map(({ leads, old }) => (leads === 0 ? 0 : old)))
      expect(longest).toBe([undefined, 7, 14, 30][most])

      const shares = spans.map((span) => within(span)?.share)
      const given = shares.filter((share) => share !== undefined)
      expect(shares.slice(most)).toEqual(Array(3 - most).fill(undefined))
      expect(given).toHaveLength(most)
      expect(given).toEqual([...given].sort((a, b) => a - b))
      for (const share of given) {
        expect(share).toBeGreaterThanOrEqual(0)
        expect(share).toBeLessThanOrEqual(1)
      }

      const same = most === 0 ? [] : some.filter((week) => week.leads > 0 && week.old === most)
      expect(leads).toBe(same.reduce((sum, week) => sum + week.leads, 0))
      if (most === 3) {
        expect(within(30)?.won).toBe(same.reduce((sum, { in30 }) => sum + in30, 0))
      }
    }
    // Otherwise some case was never tried.
    expect(seen).toEqual(new Set([undefined, 7, 14, 30]))
  })

  // One lead a day, 8 to 85 days ago. Of those of the last 28 days every second one was
  // won after two days, and of the older ones nobody. From weeks of their own that was 11%
  // within 7 days, 8% within 14 and 0% within 30.
  it('never say that more were won within 7 days than within 30', () => {
    const today = '2026-12-26'
    for (let shift = 0; shift < 7; shift++) {
      const day = addDays(today, shift)
      const cohorts = Array.from({ length: 13 }, (_, index) => {
        const start = addDays(day, -89 + index * 7)
        const end = index === 12 ? day : addDays(start, 6)
        let leads = 0
        let won = 0
        for (let at = start; at <= end; at = addDays(at, 1)) {
          const ago = (Date.parse(day) - Date.parse(at)) / 86_400_000
          if (ago < 8 || ago > 85) continue
          leads++
          if (ago <= 28 && ago % 2 === 0) won++
        }
        const old = spans.filter((span) => addDays(end, span + 1) <= day).length
        return cohort(start, end, leads, [won, won, won], old)
      })
      const { within, longest } = sameWeeks(cohorts)
      expect(longest).toBe(30)
      const shares = spans.map((span) => within(span)?.share ?? NaN)
      expect(shares).toEqual([...shares].sort((a, b) => a - b))
      expect(new Set(shares).size).toBe(1)
    }
  })
})
