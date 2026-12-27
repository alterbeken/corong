import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { todayIn } from './calendar'
import {
  comparedFrom,
  datesOf,
  hasBegun,
  isNarrowed,
  isNewQuarter,
  newestSettledQuarter,
  quarterIn,
  quarterInYear,
  quarterOf,
  untilToday,
  usualPeriod,
  usualQuarter,
  yearsToPick,
} from './quarters'

const name = ({ year, number }: { year: number; number: number }) =>
  `Q${String(number)} ${String(year)}`

describe('the usual quarter, with the clock stopped', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const jakarta = 'Asia/Jakarta'
  const newYork = 'America/New_York'

  // The expected days are counted by hand, see the table in docs/analytics.md.
  it.each([
    // clock, timezone, today, usual quarter, days of the report, newest that can be compared
    [
      '2026-12-31T16:59:59Z',
      jakarta,
      '2026-12-31',
      'Q4 2026',
      '2026-10-01',
      '2026-12-31',
      'Q3 2026',
    ],
    // Midnight on 1 January in Jakarta. In New York it still is the year before.
    [
      '2026-12-31T17:00:00Z',
      jakarta,
      '2027-01-01',
      'Q4 2026',
      '2026-10-01',
      '2026-12-31',
      'Q3 2026',
    ],
    [
      '2027-01-01T03:00:00Z',
      newYork,
      '2026-12-31',
      'Q4 2026',
      '2026-10-01',
      '2026-12-31',
      'Q3 2026',
    ],
    // The last second of 14 January and the first of the 15th.
    [
      '2027-01-14T16:59:59Z',
      jakarta,
      '2027-01-14',
      'Q4 2026',
      '2026-10-01',
      '2026-12-31',
      'Q3 2026',
    ],
    [
      '2027-01-14T17:00:00Z',
      jakarta,
      '2027-01-15',
      'Q1 2027',
      '2027-01-01',
      '2027-01-15',
      'Q3 2026',
    ],
    [
      '2027-01-15T04:59:59Z',
      newYork,
      '2027-01-14',
      'Q4 2026',
      '2026-10-01',
      '2026-12-31',
      'Q3 2026',
    ],
    [
      '2027-01-15T05:00:00Z',
      newYork,
      '2027-01-15',
      'Q1 2027',
      '2027-01-01',
      '2027-01-15',
      'Q3 2026',
    ],
    // 30 days after Q4, and the day after that.
    [
      '2027-01-30T05:00:00Z',
      jakarta,
      '2027-01-30',
      'Q1 2027',
      '2027-01-01',
      '2027-01-30',
      'Q3 2026',
    ],
    [
      '2027-01-31T05:00:00Z',
      jakarta,
      '2027-01-31',
      'Q1 2027',
      '2027-01-01',
      '2027-01-31',
      'Q4 2026',
    ],
    [
      '2027-03-31T05:00:00Z',
      jakarta,
      '2027-03-31',
      'Q1 2027',
      '2027-01-01',
      '2027-03-31',
      'Q4 2026',
    ],
    [
      '2027-04-01T05:00:00Z',
      jakarta,
      '2027-04-01',
      'Q1 2027',
      '2027-01-01',
      '2027-03-31',
      'Q4 2026',
    ],
    // A leap year.
    [
      '2028-02-28T17:00:00Z',
      jakarta,
      '2028-02-29',
      'Q1 2028',
      '2028-01-01',
      '2028-02-29',
      'Q4 2027',
    ],
    [
      '2028-03-31T05:00:00Z',
      jakarta,
      '2028-03-31',
      'Q1 2028',
      '2028-01-01',
      '2028-03-31',
      'Q4 2027',
    ],
  ])('at %s in %s', (clock, timeZone, today, usual, from, to, settled) => {
    vi.setSystemTime(clock)
    const now = todayIn(timeZone)
    expect(now).toBe(today)
    expect(name(usualQuarter(now))).toBe(usual)
    expect(usualPeriod(now)).toEqual({ from, to })
    expect(name(newestSettledQuarter(now))).toBe(settled)
  })
})

describe('quarters', () => {
  it.each([
    ['2026-01-01', 'Q1 2026'],
    ['2026-03-31', 'Q1 2026'],
    ['2026-04-01', 'Q2 2026'],
    ['2026-06-30', 'Q2 2026'],
    ['2026-07-01', 'Q3 2026'],
    ['2026-09-30', 'Q3 2026'],
    ['2026-10-01', 'Q4 2026'],
    ['2026-12-31', 'Q4 2026'],
    ['2028-02-29', 'Q1 2028'],
  ])('%s is in %s', (day, quarter) => {
    expect(name(quarterOf(day))).toBe(quarter)
  })

  it.each([1, 2, 3, 4] as const)('Q%d takes over on its day 15', (number) => {
    const { from } = datesOf({ year: 2027, number })
    const day = (one: number) => `${from.slice(0, 8)}${String(one).padStart(2, '0')}`
    expect(isNewQuarter(day(1))).toBe(true)
    expect(isNewQuarter(day(14))).toBe(true)
    expect(usualQuarter(day(14))).not.toEqual({ year: 2027, number })
    expect(isNewQuarter(day(15))).toBe(false)
    expect(usualQuarter(day(15))).toEqual({ year: 2027, number })
  })

  it('can be picked from their first day on', () => {
    const q1 = { year: 2027, number: 1 } as const
    expect(hasBegun(q1, '2026-12-31')).toBe(false)
    expect(hasBegun(q1, '2027-01-01')).toBe(true)
  })

  it.each([
    [{ year: 2026, number: 4 }, '2027-01-31'],
    [{ year: 2027, number: 1 }, '2027-05-01'],
    [{ year: 2027, number: 2 }, '2027-07-31'],
    [{ year: 2027, number: 3 }, '2027-10-31'],
  ] as const)('%o can be compared from %s on', (quarter, day) => {
    expect(comparedFrom(datesOf(quarter))).toBe(day)
  })
})

describe('the quarter that is shown as picked', () => {
  const today = '2026-12-26'
  const read = (from: string, to: string) => {
    const quarter = quarterIn({ from, to }, today)
    return [quarter && name(quarter), isNarrowed({ from, to }, today)]
  }

  it('is whole up to today, whichever last day is written', () => {
    expect(read('2026-10-01', '2026-12-31')).toEqual(['Q4 2026', false])
    expect(read('2026-10-01', today)).toEqual(['Q4 2026', false])
    expect(untilToday({ from: '2026-10-01', to: '2026-12-31' }, today).to).toBe(today)
  })

  it('is narrowed when some of its days are missing', () => {
    expect(read('2026-10-01', '2026-10-31')).toEqual(['Q4 2026', true])
    expect(read('2026-10-02', '2026-12-31')).toEqual(['Q4 2026', true])
    expect(read('2026-07-01', '2026-09-29')).toEqual(['Q3 2026', true])
    expect(read('2026-07-05', '2026-07-05')).toEqual(['Q3 2026', true])
  })

  it('is none for dates across quarters', () => {
    expect(read('2026-09-30', '2026-10-01')).toEqual([undefined, false])
    // The same quarter of two years.
    expect(read('2025-10-01', '2026-10-01')).toEqual([undefined, false])
  })
})

describe('the years to pick from', () => {
  it('go from the oldest lead to this one', () => {
    expect(yearsToPick('2024-11-03', '2026-10-01', '2026-12-26')).toEqual([2026, 2025, 2024])
    expect(yearsToPick(undefined, '2026-10-01', '2026-12-26')).toEqual([2026])
  })

  it('have the one that is shown, also without a lead in it', () => {
    expect(yearsToPick('2026-02-01', '2023-01-01', '2026-12-26')).toEqual([2026, 2023])
    // In the first days of a year the usual quarter is one of the year before.
    expect(yearsToPick(undefined, '2026-10-01', '2027-01-03')).toEqual([2027, 2026])
  })

  it('keep the quarter, unless it has not begun', () => {
    expect(name(quarterInYear(2025, 4, '2027-01-20'))).toBe('Q4 2025')
    expect(name(quarterInYear(2027, 4, '2027-01-20'))).toBe('Q1 2027')
  })
})
