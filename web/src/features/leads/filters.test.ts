import { describe, expect, it } from 'vitest'

import { rizal } from '../../test/leads'
import { leadsPath, readReportFilters } from '../reports/filters'
import { parseAmount } from './amount'
import {
  hasUnusableDates,
  isFiltered,
  matches,
  readFilters,
  withAllTime,
  withFilter,
  withoutFilters,
} from './filters'
import { nextStages } from './stages'

const id = '0197a1c0-0000-7000-8000-0000000000a1'
const today = '2026-12-26'
const read = (address: string, day = today) => readFilters(new URLSearchParams(address), day)

describe('filters in the address', () => {
  it('are read when the API would take them', () => {
    const address = `stage=won&source_id=${id}&import_id=${id}&from=2026-11-01&to=2026-11-30&q=rizal`
    expect(read(address)).toEqual({
      stage: 'won',
      source_id: id,
      import_id: id,
      from: '2026-11-01',
      to: '2026-11-30',
      q: 'rizal',
    })
  })

  it.each([
    'stage=menang',
    'source_id=1',
    'partner_id=darma',
    'import_id=november.csv',
    'q=ab',
    'q=%20%20a%20%20',
    'halaman=2',
  ])('ignores %s', (address) => {
    expect(read(address)).toEqual({})
  })

  it.each([
    [{ from: '2026-10-01', to: today }, today],
    [{ from: '2026-10-01', to: '2026-12-31' }, '2027-01-14'],
    [{ from: '2027-01-01', to: '2027-01-15' }, '2027-01-15'],
  ])('are about the days of the report that links to it: %s', (period, day) => {
    const [, search] = leadsPath(period, 'new', day).split('?')
    expect(readReportFilters(new URLSearchParams(), day)).toEqual(period)
    expect(read(search ?? '', day)).toEqual({ ...period, stage: 'new' })
  })

  it('go on until today at the latest', () => {
    expect(read('from=2026-11-01')).toEqual({ from: '2026-11-01', to: today })
    expect(read('from=2026-11-01&to=2026-12-31')).toEqual({ from: '2026-11-01', to: today })
  })

  it('may have an end only, or more days than a report', () => {
    expect(read('to=2026-03-31')).toEqual({ to: '2026-03-31' })
    expect(read('from=2020-01-01&to=2026-03-31')).toEqual({ from: '2020-01-01', to: '2026-03-31' })
  })

  it.each([
    'from=2026-02-31',
    'from=0002-11-03',
    'to=30/11/2026',
    'from=2026-11-30&to=2026-11-01',
    'from=2027-01-01&to=2027-03-31',
  ])('say so when the dates cannot be used: %s', (address) => {
    expect(read(address)).toEqual({})
    expect(hasUnusableDates(new URLSearchParams(address), today)).toBe(true)
  })

  it('are about all time without dates, also in an older address', () => {
    expect(read('')).toEqual({})
    expect(read('period=all&stage=won')).toEqual({ stage: 'won' })
    expect(read('period=all&from=2026-11-01')).toEqual({ from: '2026-11-01', to: today })
    const all = withAllTime(new URLSearchParams('from=2026-11-01&to=2026-11-30&stage=won'))
    expect(all.toString()).toBe('stage=won')
    expect(withAllTime(new URLSearchParams('period=all')).toString()).toBe('')
  })

  it('may start and end on the same day', () => {
    expect(read('from=2028-02-29&to=2028-02-29', '2028-03-31')).toEqual({
      from: '2028-02-29',
      to: '2028-02-29',
    })
  })

  it('use the first of a repeated parameter, and replace all of them', () => {
    const params = new URLSearchParams('stage=won&q=rizal&stage=lost')
    expect(readFilters(params, today)).toEqual({ stage: 'won', q: 'rizal' })
    expect(withFilter(params, 'stage', 'new').toString()).toBe('stage=new&q=rizal')
    expect(withFilter(params, 'stage', '').toString()).toBe('q=rizal')
  })

  it('change one at a time', () => {
    const params = new URLSearchParams('stage=won&q=rizal')
    expect(withFilter(params, 'stage', 'lost').toString()).toBe('stage=lost&q=rizal')
    expect(withFilter(params, 'stage', '').toString()).toBe('q=rizal')
  })
})

describe('whether there is a filter to take away', () => {
  it.each([
    ['', false],
    ['from=2026-10-01&to=2026-12-31', true],
    ['from=2026-02-31', false],
    ['stage=menang', false],
    ['stage=won', true],
    ['q=rizal', true],
    ['period=all', false],
    ['to=2026-12-26', true],
    ['from=2026-11-01&to=2026-11-30', true],
  ])('%s', (address, filtered) => {
    const params = new URLSearchParams(address)
    expect(isFiltered(params, today)).toBe(filtered)
    expect(isFiltered(withoutFilters(params), today)).toBe(false)
  })
})

describe('whether the search finds a lead', () => {
  it.each([
    ['HUTA', true],
    ['web-10', true],
    [' rizal ', true],
    ['Ayu', false],
    ['9999', false],
    // It can be the number of the lead, which is not always known here.
    ['0812-3456-7890', true],
    ['+62 812 3456', true],
  ])('%s', (q, found) => {
    expect(matches({ q }, rizal, 'Asia/Jakarta')).toBe(found)
  })
})

describe('whether a lead added by hand is in the list', () => {
  it('is not in the one of an import', () => {
    expect(matches({}, rizal, 'Asia/Jakarta')).toBe(true)
    expect(matches({ import_id: id }, rizal, 'Asia/Jakarta')).toBe(false)
  })
})

describe('amounts', () => {
  it.each([
    ['1275000', 1_275_000],
    ['1.275.000', 1_275_000],
    [' Rp 1.275.000 ', 1_275_000],
    ['0', 0],
  ])('reads %s', (text, value) => {
    expect(parseAmount(text)).toBe(value)
  })

  it.each(['', '1.5', '1.275,50', '1,275,000', '-5', '2 juta', '12.75.000'])(
    'does not guess at "%s"',
    (text) => {
      expect(parseAmount(text)).toBeUndefined()
    },
  )
})

describe('next stages', () => {
  it('only go forward and end with won or lost', () => {
    expect(nextStages('new')).toEqual(['contacted', 'qualified', 'proposal', 'won', 'lost'])
    expect(nextStages('proposal')).toEqual(['won', 'lost'])
    expect(nextStages('won')).toEqual([])
    expect(nextStages('lost')).toEqual([])
  })
})
