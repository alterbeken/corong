import { describe, expect, it } from 'vitest'

import {
  comparableOf,
  granularityOf,
  isFiltered,
  isYoung,
  leadsPath,
  previousPeriod,
  readReportFilters,
  reportSearch,
  reportSearchFromList,
  unusableDates,
  withoutDates,
  withoutFilters,
  withPeriod,
} from './filters'

const today = '2026-11-30'
// Q4, up to today.
const usual = { from: '2026-10-01', to: '2026-11-30' }
const november = { from: '2026-11-01', to: '2026-11-30' }
const id = '0197a1c0-0000-7000-8000-0000000000a1'
const read = (address: string) => readReportFilters(new URLSearchParams(address), today)

describe('report filters in the address', () => {
  it('are the usual quarter when nothing is said', () => {
    expect(read('')).toEqual(usual)
    expect(readReportFilters(new URLSearchParams(), '2027-01-14')).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
    })
    expect(readReportFilters(new URLSearchParams(), '2027-01-15')).toEqual({
      from: '2027-01-01',
      to: '2027-01-15',
    })
    // Only the list of leads knows this one.
    expect(read('period=all')).toEqual(usual)
  })

  it('are read with the names of the API', () => {
    expect(read(`from=2026-01-01&to=2026-03-31&source_id=${id}&partner_id=${id}`)).toEqual({
      from: '2026-01-01',
      to: '2026-03-31',
      source_id: id,
      partner_id: id,
    })
  })

  it('go on until today when only the first day is given, as in the list of leads', () => {
    expect(read('from=2026-01-01')).toEqual({ from: '2026-01-01', to: today })
    expect(read('from=2026-01-01&to=')).toEqual({ from: '2026-01-01', to: today })
  })

  it.each([
    'to=2026-01-01',
    'from=2026-03-31&to=2026-01-01',
    'from=2026-02-31&to=2026-03-31',
    'from=1999-12-31&to=2000-01-31',
    'from=2024-01-01&to=2026-01-01',
    'source_id=whatsapp',
  ])('fall back to the usual period for %s', (address) => {
    expect(read(address)).toEqual(usual)
  })

  it.each([
    ['', undefined],
    ['from=&to=', undefined],
    [`source_id=${id}`, undefined],
    ['from=2026-01-01', undefined],
    ['from=2026-11-10&to=2026-12-31', undefined],
    ['to=2026-01-01', 'noStart'],
    ['from=2020-01-01', 'tooLong'],
    ['from=2020-01-01&to=2026-12-31', 'tooLong'],
    ['from=2026-03-31&to=2026-01-01', 'other'],
    ['from=2026-02-31&to=2026-03-31', 'other'],
    ['from=2026-12-01', 'other'],
  ])('say why they cannot be used: %s', (address, reason) => {
    expect(unusableDates(new URLSearchParams(address), today)).toBe(reason)
  })

  it('end today at the latest', () => {
    expect(read('from=2026-11-10&to=2026-12-31')).toEqual({ from: '2026-11-10', to: today })
    expect(read('from=2026-12-01&to=2026-12-31')).toEqual(usual)
  })

  it('may be 731 days long', () => {
    // 2024 has 366 days, so this is 366 + 365.
    const longest = { from: '2024-01-01', to: '2025-12-31' }
    expect(read('from=2024-01-01&to=2025-12-31')).toEqual(longest)
  })

  it('keep a good filter next to a bad one', () => {
    expect(read(`from=2026-02-31&to=2026-03-31&source_id=${id}&partner_id=darma`)).toEqual({
      ...usual,
      source_id: id,
    })
  })

  it('use the first of a repeated parameter, here and in the next report', () => {
    const address = 'from=2026-01-01&to=2026-01-31&from=2026-05-01&to=2026-05-31'
    const first = { from: '2026-01-01', to: '2026-01-31' }
    expect(read(address)).toEqual(first)
    expect(read(reportSearch(`?${address}`))).toEqual(first)
    // Changing it leaves no second one behind.
    const params = new URLSearchParams(address)
    expect(withPeriod(params, november).toString()).toBe('from=2026-11-01&to=2026-11-30')
  })

  it('write down days that do not end today', () => {
    const period = { from: '2026-10-31', to: '2026-11-29' }
    const written = withPeriod(new URLSearchParams(), period)
    expect(written.toString()).toBe('from=2026-10-31&to=2026-11-29')
    expect(readReportFilters(written, today)).toEqual(period)
  })

  it('write a picked quarter down with its last day, also the usual one, and keep the rest', () => {
    const params = new URLSearchParams('from=2026-01-01&to=2026-01-31&metric=win_rate')
    const written = withPeriod(params, { from: '2026-10-01', to: '2026-12-31' })
    expect(written.toString()).toBe('from=2026-10-01&to=2026-12-31&metric=win_rate')
    expect(readReportFilters(written, today)).toEqual(usual)
    expect(withPeriod(new URLSearchParams('period=all'), november).has('period')).toBe(false)
  })

  it.each([
    ['', false],
    ['metric=win_rate', false],
    // The usual quarter, written down.
    ['from=2026-10-01&to=2026-12-31', false],
    ['from=2026-10-01&to=2026-11-30', false],
    ['from=2026-02-31&to=2026-03-31&source_id=whatsapp', false],
    ['from=2026-11-01&to=2026-11-30', true],
    ['from=2026-07-01&to=2026-09-30', true],
    [`source_id=${id}`, true],
    [`partner_id=${id}`, true],
  ])('are only set when they differ from the usual ones: %s', (address, filtered) => {
    expect(isFiltered(new URLSearchParams(address), today)).toBe(filtered)
  })

  it('go along to another report', () => {
    expect(reportSearch(`?metric=win_rate&source_id=${id}`)).toBe(`?source_id=${id}`)
    expect(reportSearch('?metric=win_rate')).toBe('')
  })
})

describe('ways to other pages', () => {
  it('lead to the leads of one stage, with everything the report is about', () => {
    expect(leadsPath({ ...november, source_id: id, partner_id: id }, 'qualified', today)).toBe(
      `/prospek?from=2026-11-01&to=2026-11-30&stage=qualified&source_id=${id}&partner_id=${id}`,
    )
  })

  it('take the running quarter along until its last day, so it has a day more tomorrow', () => {
    expect(leadsPath(usual, 'new', today)).toBe('/prospek?from=2026-10-01&to=2026-12-31&stage=new')
  })

  it('leave behind what only the list of leads or one report has', () => {
    expect(
      reportSearch('?to=2026-11-30&period=all&stage=won&q=budi&sort_source=-leads&metric=win_rate'),
    ).toBe('?to=2026-11-30')
  })

  it('open the list from the menu without the dates', () => {
    expect(withoutDates(`?from=2026-01-01&to=2026-03-31&source_id=${id}`)).toBe(`?source_id=${id}`)
    expect(withoutDates('?from=2026-01-01&to=2026-03-31')).toBe('')
  })

  it('come back from the list with the dates from before, unless it has its own', () => {
    const before = `?from=2026-01-01&to=2026-03-31&source_id=${id}`
    expect(reportSearchFromList('?stage=won', before)).toBe('?from=2026-01-01&to=2026-03-31')
    expect(reportSearchFromList(`?partner_id=${id}`, '')).toBe(`?partner_id=${id}`)
    expect(reportSearchFromList('?from=2026-04-01&to=2026-06-30', before)).toBe(
      '?from=2026-04-01&to=2026-06-30',
    )
    // One of the two is enough. Mixed with the other one it would be days nobody picked.
    expect(reportSearchFromList('?to=2025-12-31', before)).toBe('?to=2025-12-31')
  })

  it('keep the number of the chart when the filters go', () => {
    const params = new URLSearchParams(`from=2026-01-01&source_id=${id}&metric=win_rate`)
    expect(withoutFilters(params).toString()).toBe('metric=win_rate')
  })
})

describe('periods', () => {
  it('are compared with as many days right before', () => {
    expect(previousPeriod(november)).toEqual({ from: '2026-10-02', to: '2026-10-31' })
    // By as many days, not by the name of the quarter: Q1 has 90 and Q4 has 92.
    expect(previousPeriod({ from: '2027-01-01', to: '2027-03-31' })).toEqual({
      from: '2026-10-03',
      to: '2026-12-31',
    })
    expect(previousPeriod({ from: '2027-01-01', to: '2027-01-15' })).toEqual({
      from: '2026-12-17',
      to: '2026-12-31',
    })
    expect(previousPeriod({ from: today, to: today })).toEqual({
      from: '2026-11-29',
      to: '2026-11-29',
    })
  })

  it('go over a leap day', () => {
    // 31 days: 29 in February and 2 in January.
    expect(previousPeriod({ from: '2028-03-01', to: '2028-03-31' })).toEqual({
      from: '2028-01-30',
      to: '2028-02-29',
    })
    expect(previousPeriod({ from: '2028-01-01', to: '2028-02-29' })).toEqual({
      from: '2027-11-02',
      to: '2027-12-31',
    })
  })

  it('are drawn by day up to 92 days', () => {
    expect(granularityOf({ from: '2026-07-01', to: '2026-09-30' })).toBe('day')
    expect(granularityOf({ from: '2026-07-01', to: '2026-10-01' })).toBe('month')
  })
})

describe('what can be compared', () => {
  it.each([
    ['2026-11-30', { young: true, unfinished: true }],
    ['2026-11-29', { young: true, unfinished: false }],
    ['2026-10-31', { young: true, unfinished: false }],
    ['2026-10-30', { young: false, unfinished: false }],
  ])('in a period until %s', (to, expected) => {
    expect(comparableOf({ from: '2026-10-01', to }, today)).toEqual(expected)
  })
})

describe('a period that ended long ago', () => {
  const old = { from: '2026-09-01', to: '2026-09-30' }

  it('cannot be compared while more than half of its leads are open', () => {
    const young = (lost: number) =>
      comparableOf(old, '2026-11-30', { leads: 100, won: 10, lost }).young
    expect(young(39)).toBe(true)
    expect(young(40)).toBe(false)
    expect(comparableOf(old, '2026-11-30').young).toBe(false)
  })
})

describe('a young period', () => {
  it('ended at most 30 days ago', () => {
    const until = (to: string) => isYoung({ from: '2026-10-01', to }, today)
    expect(until('2026-11-30')).toBe(true)
    expect(until('2026-10-31')).toBe(true)
    expect(until('2026-10-30')).toBe(false)
  })
})
