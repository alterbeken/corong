import { describe, expect, it } from 'vitest'

import { t } from '../../lib/i18n'
import { comparisonNotes, isTooEarly } from './notes'

const today = '2026-12-26'
const running = { from: '2026-10-01', to: today }
const settled = { from: '2026-07-01', to: '2026-09-30' }
// 162 of 300 are open, or just half of them.
const mostlyOpen = { leads: 300, won: 20, lost: 118 }
const halfOpen = { leads: 300, won: 20, lost: 130 }
const none = { leads: 0, won: 0, lost: 0 }
const before = { leads: 280 }

describe('whether it is too early to compare', () => {
  it.each([
    ['a running quarter', running, halfOpen, before, true],
    ['a settled one', settled, halfOpen, before, false],
    ['a settled one with mostly open leads', settled, mostlyOpen, before, true],
    ['no leads now', running, none, before, false],
    ['no leads before', running, halfOpen, none, false],
    ['nothing known yet', running, undefined, undefined, false],
  ])('%s', (_, period, now, then, expected) => {
    expect(isTooEarly(period, today, { now, before: then })).toBe(expected)
  })

  it.each([
    // The table of docs/analytics.md: 31 January for the quarter that ends on 31 December.
    ['2027-01-30', true],
    ['2027-01-31', false],
  ])('ends 31 days after the last day: %s', (day, expected) => {
    const quarter = { from: '2026-10-01', to: '2026-12-31' }
    expect(isTooEarly(quarter, day, { now: halfOpen, before })).toBe(expected)
  })
})

describe('the notes about the comparison', () => {
  const about = (period: typeof running, day = today, now = halfOpen) =>
    comparisonNotes(period, day, { now, before }).map(({ about: text }) =>
      // Dates are written with thin spaces.
      text.replaceAll('\u2009', ' '),
    )

  it('give the days right before, as many as the period has', () => {
    expect(about(settled)).toEqual([
      '31 Mar – 30 Jun 2026, yaitu 92 hari tepat sebelum periode ini.',
    ])
    expect(about({ from: '2027-01-01', to: '2027-01-15' }, '2027-01-15')[0]).toMatch(
      /^17–31 Des 2026, yaitu 15 hari/,
    )
  })

  it.each([
    [running, today, '31 Jan 2027'],
    [{ from: '2026-10-01', to: '2026-12-31' }, '2027-01-14', '31 Jan 2027'],
    [{ from: '2027-01-01', to: '2027-02-10' }, '2027-02-10', '1 Mei 2027'],
    // Narrowed, and across quarters: from the day that was picked.
    [{ from: '2026-12-01', to: '2026-12-10' }, today, '10 Jan 2027'],
    [{ from: '2026-09-01', to: '2026-12-10' }, today, '10 Jan 2027'],
  ])('give the first day of the comparison: %o', (period, day, first) => {
    expect(about(period, day)[1]).toContain(`mulai ${first},`)
  })

  it('have no such day when only the open leads are in the way', () => {
    expect(about(settled, today, mostlyOpen)[1]).toBe(t('notes.waitOpen'))
  })
})
