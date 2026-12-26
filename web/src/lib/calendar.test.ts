import { describe, expect, it } from 'vitest'

import { addDays, daysFromTo, isDay, todayIn, wallTimeIn } from './calendar'

describe('calendar days', () => {
  it('go over the end of a month, a year and a leap day', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
  })

  it('counts the first and the last day', () => {
    expect(daysFromTo('2026-11-30', '2026-11-30')).toBe(1)
    expect(daysFromTo('2026-11-01', '2026-11-30')).toBe(30)
    // Clocks change in many places in between.
    expect(daysFromTo('2026-01-01', '2026-12-31')).toBe(365)
  })

  it('knows that tomorrow has started in Jayapura but not in Honolulu', () => {
    const now = new Date('2026-11-03T16:30:00Z')
    expect(todayIn('Asia/Jayapura', now)).toBe('2026-11-04')
    expect(todayIn('Asia/Jakarta', now)).toBe('2026-11-03')
    expect(todayIn('Pacific/Honolulu', now)).toBe('2026-11-03')
    expect(todayIn('Asia/Jakarta', new Date('2026-12-31T17:00:00Z'))).toBe('2027-01-01')
  })

  it('finds today on both sides of UTC at the end of a year and on a leap day', () => {
    expect(todayIn('Pacific/Kiritimati', new Date('2027-12-31T10:00:00Z'))).toBe('2028-01-01')
    expect(todayIn('Pacific/Kiritimati', new Date('2027-12-31T09:59:59Z'))).toBe('2027-12-31')
    expect(todayIn('Pacific/Honolulu', new Date('2028-03-01T09:59:59Z'))).toBe('2028-02-29')
    expect(todayIn('Pacific/Honolulu', new Date('2028-03-01T10:00:00Z'))).toBe('2028-03-01')
  })

  // Whatever the timezone of this computer is, it cannot agree with all of these.
  it('reads the clock on the wall in another timezone', () => {
    const now = new Date('2026-12-31T15:07:41Z')
    expect(wallTimeIn('Asia/Jayapura', now)).toBe('2027-01-01T00:07')
    expect(wallTimeIn('Asia/Makassar', now)).toBe('2026-12-31T23:07')
    expect(wallTimeIn('Asia/Kathmandu', now)).toBe('2026-12-31T20:52')
    expect(wallTimeIn('Pacific/Honolulu', now)).toBe('2026-12-31T05:07')
  })

  it.each(['2000-01-01', '2028-02-29', '2026-12-31'])('takes %s', (text) => {
    expect(isDay(text)).toBe(true)
  })

  it.each([
    '',
    '1999-12-31',
    '2026-02-29',
    // Divisible by 4, but not a leap year.
    '2100-02-29',
    '2026-11-31',
    '2026-00-10',
    '2026-13-01',
    '2026-1-3',
    ' 2026-11-03',
    '2026-11-03T00:00:00Z',
  ])('does not take "%s" for a day', (text) => {
    expect(isDay(text)).toBe(false)
  })
})
