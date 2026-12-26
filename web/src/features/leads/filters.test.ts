import { describe, expect, it } from 'vitest'

import { rizal } from '../../test/leads'
import { parseAmount } from './amount'
import { countFilters, matches, readFilters, withFilter } from './filters'
import { nextStages } from './stages'

const id = '0197a1c0-0000-7000-8000-0000000000a1'

describe('filters in the address', () => {
  it('are read when the API would take them', () => {
    const address = `stage=won&source_id=${id}&from=2026-11-01&to=2026-11-30&q=rizal`
    expect(readFilters(new URLSearchParams(address))).toEqual({
      stage: 'won',
      source_id: id,
      from: '2026-11-01',
      to: '2026-11-30',
      q: 'rizal',
    })
  })

  it.each([
    'stage=menang',
    'source_id=1',
    'partner_id=darma',
    'from=2026-02-31',
    'from=0002-11-03',
    'to=30/11/2026',
    'q=ab',
    'q=%20%20a%20%20',
    'halaman=2',
  ])('ignores %s', (address) => {
    expect(readFilters(new URLSearchParams(address))).toEqual({})
  })

  it('ignores an end before the start', () => {
    expect(readFilters(new URLSearchParams('from=2026-11-30&to=2026-11-01'))).toEqual({
      from: '2026-11-30',
    })
  })

  it('may start and end on the same day', () => {
    expect(readFilters(new URLSearchParams('from=2028-02-29&to=2028-02-29'))).toEqual({
      from: '2028-02-29',
      to: '2028-02-29',
    })
  })

  it('use the first of a repeated parameter, and replace all of them', () => {
    const params = new URLSearchParams('stage=won&q=rizal&stage=lost')
    expect(readFilters(params)).toEqual({ stage: 'won', q: 'rizal' })
    expect(withFilter(params, 'stage', 'new').toString()).toBe('stage=new&q=rizal')
    expect(withFilter(params, 'stage', '').toString()).toBe('q=rizal')
  })

  it('change one at a time', () => {
    const params = new URLSearchParams('stage=won&q=rizal')
    expect(withFilter(params, 'stage', 'lost').toString()).toBe('stage=lost&q=rizal')
    expect(withFilter(params, 'stage', '').toString()).toBe('q=rizal')
  })
})

describe('the number of filters', () => {
  it.each([
    [{}, 0],
    [{ from: '2026-11-01' }, 1],
    [{ to: '2026-11-30' }, 1],
    [{ from: '2026-11-01', to: '2026-11-30' }, 1],
    [{ stage: 'won', from: '2026-11-01', to: '2026-11-30', q: 'rizal' }, 3],
  ] as const)('counts a period once: %o', (filters, count) => {
    expect(countFilters(filters)).toBe(count)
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
