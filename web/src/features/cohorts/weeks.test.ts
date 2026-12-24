import { describe, expect, it } from 'vitest'

import { cohort } from '../../test/reports'
import { matured, wonWithin } from './weeks'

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

describe('all weeks that are old enough', () => {
  const weeks = [
    cohort('2026-10-05', '2026-10-11', 10, [1, 2, 4]),
    cohort('2026-10-12', '2026-10-18', 0, [0, 0, 0]),
    cohort('2026-10-19', '2026-10-25', 30, [3, 6, 7], 2),
    cohort('2026-10-26', '2026-11-01', 60, [9, 9, 9], 0),
  ]

  it('are added up as leads, not as an average of percentages', () => {
    // 1 of 10 and 3 of 30, then 2 of 10 and 6 of 30, then only 4 of 10.
    expect(matured(weeks, 7)).toEqual({ weeks: 2, leads: 40, won: 4, share: 0.1 })
    expect(matured(weeks, 14)).toEqual({ weeks: 2, leads: 40, won: 8, share: 0.2 })
    expect(matured(weeks, 30)).toEqual({ weeks: 1, leads: 10, won: 4, share: 0.4 })
  })

  it('have no share when there are none', () => {
    expect(matured(weeks.slice(3), 7)).toEqual({ weeks: 0, leads: 0, won: 0, share: null })
  })
})
