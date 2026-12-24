import { describe, expect, it } from 'vitest'

import { addDays, daysFromTo, todayIn } from './calendar'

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
})
