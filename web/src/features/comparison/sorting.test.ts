import { describe, expect, it } from 'vitest'

import { readSort, writeSort } from './sorting'

describe('the order in the address', () => {
  it.each([
    [null, 'leads', true],
    ['', 'leads', true],
    ['-win_rate', 'win_rate', true],
    ['win_rate', 'win_rate', false],
    ['name', 'name', false],
    ['share', 'leads', true],
    // Was a column once.
    ['-closed_win_rate', 'leads', true],
    ['--name', 'leads', true],
    ['constructor', 'leads', true],
  ])('%s is %s, highest first: %s', (text, id, desc) => {
    expect(readSort(text)).toEqual({ id, desc })
  })

  it('is the usual one for a column the table does not have', () => {
    const columns = ['name', 'leads', 'win_rate'] as const
    expect(readSort('median_seconds_to_contact', columns)).toEqual({ id: 'leads', desc: true })
    expect(readSort('win_rate', columns)).toEqual({ id: 'win_rate', desc: false })
  })

  it('leaves out the usual one and reads back the others', () => {
    expect(writeSort({ id: 'leads', desc: true })).toBe('')
    for (const text of ['leads', 'name', '-name', '-revenue_idr']) {
      expect(writeSort(readSort(text))).toBe(text)
    }
  })
})
