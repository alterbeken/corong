import { describe, expect, it } from 'vitest'

import { axisOf, difference } from './metrics'

describe('difference with the previous period', () => {
  it.each([
    ['count', 347, 312, '+11,2%', 'better'],
    ['count', 0, 12, '\u2212100,0%', 'worse'],
    ['rupiah', 186_412_500, 171_938_000, '+8,4%', 'better'],
    // Percentages differ by points, not by percent of a percentage.
    ['rate', 0.184, 0.228, '\u22124,4 poin', 'worse'],
    ['rate', 0.2, 0, '+20,0 poin', 'better'],
    ['wait', 47 * 60, 38 * 60, '+9 menit', 'worse'],
    ['wait', 38 * 60, 47 * 60, '\u22129 menit', 'better'],
    ['wait', 5 * 3600, 3600, '+4 jam', 'worse'],
  ] as const)('%s from %d to %d', (kind, current, previous, text, direction) => {
    const [now, before] = [current, previous]
    expect(difference(kind, now, before)).toEqual({ text, direction })
  })

  it('does not judge what looks unchanged', () => {
    expect(difference('rate', 0.18401, 0.184)).toEqual({ text: '0,0 poin', direction: 'same' })
    expect(difference('count', 100_010, 100_000)).toEqual({ text: '0,0%', direction: 'same' })
    expect(difference('wait', 2700, 2710)).toEqual({ text: '0 menit', direction: 'same' })
  })

  it('needs two numbers, and no share of nothing', () => {
    expect(difference('rate', null, 0.2)).toBeUndefined()
    expect(difference('wait', 60, null)).toBeUndefined()
    expect(difference('count', 5, 0)).toBeUndefined()
  })
})

describe('axes', () => {
  it('give waits one unit', () => {
    const hours = axisOf('wait', 7_800)
    expect(hours.format(7_800 / hours.unit)).toBe('2,2 jam')
    const minutes = axisOf('wait', 5_700)
    expect(minutes.format(5_700 / minutes.unit)).toBe('95 menit')
  })
})
