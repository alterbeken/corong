import { describe, expect, it } from 'vitest'

import {
  granularityOf,
  isYoung,
  lastDays,
  leadsPath,
  previousPeriod,
  readReportFilters,
  reportSearch,
  withPeriod,
} from './filters'

const today = '2026-11-30'
const usual = { from: '2026-11-01', to: '2026-11-30' }
const id = '0197a1c0-0000-7000-8000-0000000000a1'
const read = (address: string) => readReportFilters(new URLSearchParams(address), today)

describe('report filters in the address', () => {
  it('are the last 30 days when nothing is said', () => {
    expect(read('')).toEqual(usual)
  })

  it('are read with the names of the API', () => {
    expect(read(`from=2026-01-01&to=2026-03-31&source_id=${id}&partner_id=${id}`)).toEqual({
      from: '2026-01-01',
      to: '2026-03-31',
      source_id: id,
      partner_id: id,
    })
  })

  it.each([
    'from=2026-01-01',
    'to=2026-01-01',
    'from=2026-03-31&to=2026-01-01',
    'from=2026-02-31&to=2026-03-31',
    'from=1999-12-31&to=2000-01-31',
    'from=2024-01-01&to=2026-01-01',
    'source_id=whatsapp',
  ])('fall back to the usual period for %s', (address) => {
    expect(read(address)).toEqual(usual)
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
    expect(withPeriod(params, lastDays(7, today), today).toString()).toBe(
      'from=2026-11-24&to=2026-11-30',
    )
    expect(withPeriod(params, usual, today).toString()).toBe('')
  })

  it('write down 30 days that do not end today', () => {
    const period = { from: '2026-10-31', to: '2026-11-29' }
    const written = withPeriod(new URLSearchParams(), period, today)
    expect(written.toString()).toBe('from=2026-10-31&to=2026-11-29')
    expect(readReportFilters(written, today)).toEqual(period)
  })

  it('leave the usual period out and keep the rest', () => {
    const params = new URLSearchParams(`from=2026-01-01&to=2026-01-31&metric=win_rate`)
    expect(withPeriod(params, lastDays(30, today), today).toString()).toBe('metric=win_rate')
    expect(withPeriod(params, lastDays(7, today), today).toString()).toBe(
      'from=2026-11-24&to=2026-11-30&metric=win_rate',
    )
  })

  it('go along to another report, and with dates to the list of leads', () => {
    expect(reportSearch(`?metric=win_rate&source_id=${id}`)).toBe(`?source_id=${id}`)
    expect(reportSearch('?metric=win_rate')).toBe('')
    expect(leadsPath({ ...usual, source_id: id })).toBe(
      `/prospek?from=2026-11-01&to=2026-11-30&source_id=${id}`,
    )
  })
})

describe('periods', () => {
  it('are compared with as many days right before', () => {
    expect(previousPeriod(usual)).toEqual({ from: '2026-10-02', to: '2026-10-31' })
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
    expect(lastDays(365, '2028-12-31')).toEqual({ from: '2028-01-02', to: '2028-12-31' })
  })

  it('are drawn by day up to 92 days', () => {
    expect(granularityOf({ from: '2026-07-01', to: '2026-09-30' })).toBe('day')
    expect(granularityOf({ from: '2026-07-01', to: '2026-10-01' })).toBe('month')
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
