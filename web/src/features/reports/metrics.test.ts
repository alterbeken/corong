import { describe, expect, it } from 'vitest'

import { axisTicks } from '../../components/axisTicks'
import { formatPercent, formatWait } from '../../lib/format'
import { axisOf, difference, readMetric } from './metrics'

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
    ['wait', 3600, 73 * 3600, '\u22123 hari', 'better'],
    ['count', 13, 1, '+1.200,0%', 'better'],
    ['rate', 1, 0, '+100,0 poin', 'better'],
  ] as const)('%s from %d to %d', (kind, current, previous, text, direction) => {
    const [now, before] = [current, previous]
    expect(difference(kind, now, before)).toEqual({ text, direction })
  })

  it('does not judge what looks unchanged', () => {
    expect(difference('rate', 0.18401, 0.184)).toEqual({ text: '0,0 poin', direction: 'same' })
    expect(difference('rate', 0, 0)).toEqual({ text: '0,0 poin', direction: 'same' })
    expect(difference('count', 100_010, 100_000)).toEqual({ text: '0,0%', direction: 'same' })
    expect(difference('wait', 2700, 2710)).toEqual({ text: '0 menit', direction: 'same' })
  })

  it.each([
    // The example that started this: three leads fewer than 1.177.
    ['count', 1174, 1177, '\u22120,3%'],
    ['count', 1039, 1000, '+3,9%'],
    ['rupiah', 96_000_000, 100_000_000, '\u22124,0%'],
    // Of the rate before, not in points: 0,4 of 12,4 is 3%.
    ['rate', 0.128, 0.124, '+0,4 poin'],
    ['rate', 0.89, 0.93, '\u22124,0 poin'],
    ['wait', 114 * 60, 118 * 60, '\u22124 menit'],
  ] as const)('gives a small change without judging it: %s from %d to %d', (...change) => {
    const [kind, current, previous, text] = change
    expect(difference(kind, current, previous)).toEqual({ text, direction: 'same' })
    expect(difference(kind, current, previous, true)).toEqual({ text, direction: 'same' })
  })

  it('judges a change from 5,0% on, as it is written', () => {
    expect(difference('count', 1050, 1000)).toEqual({ text: '+5,0%', direction: 'better' })
    expect(difference('count', 950, 1000)).toEqual({ text: '\u22125,0%', direction: 'worse' })
    expect(difference('count', 10_496, 10_000)).toEqual({ text: '+5,0%', direction: 'better' })
    expect(difference('count', 10_494, 10_000)).toEqual({ text: '+4,9%', direction: 'same' })
    // Few points, but a sixth of the rate.
    expect(difference('rate', 0.05, 0.06)).toEqual({ text: '\u22121,0 poin', direction: 'worse' })
    expect(difference('wait', 45 * 60, 0)?.direction).toBe('worse')
  })

  it('does not judge the rates and revenue of a young period, in either direction', () => {
    expect(difference('rate', 0.184, 0.228, true)).toEqual({ text: '\u22124,4 poin' })
    expect(difference('rate', 0.228, 0.184, true)).toEqual({ text: '+4,4 poin' })
    expect(difference('rate', 0.184, 0.184, true)?.direction).toBe('same')
    expect(difference('rupiah', 9_000_000, 12_000_000, true)).toEqual({ text: '\u221225,0%' })
    expect(difference('rupiah', 12_000_000, 9_000_000, true)).toEqual({ text: '+33,3%' })
    expect(difference('rupiah', 9_000_000, 9_000_000, true)?.direction).toBe('same')
    expect(difference('count', 12, 24, true)?.direction).toBe('worse')
    expect(difference('wait', 60, 600, true)?.direction).toBe('better')
  })

  it('is what a reader gets from the two figures on the page', () => {
    // Out of 16 or 80 leads many percentages end in exactly half a tenth.
    for (let whole = 1; whole <= 200; whole++) {
      for (let part = 1; part <= whole; part++) {
        const points = formatPercent(part / whole).replace('%', ' poin')
        expect(difference('rate', part / whole, 0)?.text).toBe(`+${points}`)
        expect(difference('rate', 0, part / whole)?.text).toBe(`\u2212${points}`)
      }
    }
  })

  it('rounds half a minute like the figures do', () => {
    // The median of an even number of leads can be half a minute.
    expect([formatWait(2730), formatWait(2700)]).toEqual(['46 menit', '45 menit'])
    expect(difference('wait', 2730, 2700)?.text).toBe('+1 menit')
    expect(difference('wait', 2700, 2730)?.text).toBe('\u22121 menit')
  })

  it('sees no change between two waits that are written the same', () => {
    expect([formatWait(7615), formatWait(7505)]).toEqual(['2,1 jam', '2,1 jam'])
    expect(difference('wait', 7615, 7505)).toEqual({ text: '0 menit', direction: 'same' })
    expect(difference('wait', 8100, 7505)?.direction).toBe('worse')
  })

  it('needs two numbers, and no share of nothing', () => {
    expect(difference('rate', null, 0.2)).toBeUndefined()
    expect(difference('wait', 60, null)).toBeUndefined()
    expect(difference('count', 5, 0)).toBeUndefined()
    expect(difference('rupiah', 0, 0)).toBeUndefined()
    expect(difference('count', null, null)).toBeUndefined()
  })
})

describe('axes', () => {
  it('give waits one unit', () => {
    const hours = axisOf('wait', 7_800)
    expect(hours.format(9_000 / hours.unit)).toBe('2,5 jam')
    const minutes = axisOf('wait', 5_700)
    expect(minutes.format(5_700 / minutes.unit)).toBe('95 menit')
  })

  it('change to hours at two hours and to days at two days', () => {
    expect(axisOf('wait', 2 * 3600 - 1).unit).toBe(60)
    expect(axisOf('wait', 2 * 3600).unit).toBe(3600)
    expect(axisOf('wait', 48 * 3600 - 1).unit).toBe(3600)
    expect(axisOf('wait', 48 * 3600).unit).toBe(86_400)
  })

  // A label that is rounded stands next to a line that is somewhere else.
  it.each([
    ['rate', 1],
    ['rate', 0.09],
    ['rate', 0.01],
    ['wait', 60],
    ['wait', 9 * 60],
    ['wait', 2 * 3600],
    ['wait', 9 * 86_400],
    ['rupiah', 9_000_000],
  ] as const)('write the exact value at every line: %s up to %d', (kind, highest) => {
    const axis = axisOf(kind, highest)
    const scale = kind === 'rate' ? 100 : kind === 'rupiah' ? 1e-6 : 1
    const ticks = axisTicks(highest / axis.unit, axis.whole)
    const written = ticks.map((tick) =>
      Number(
        axis
          .format(tick)
          .replace(/[^\d,]/g, '')
          .replace(',', '.'),
      ),
    )
    expect(written).toEqual(ticks.map((tick) => Number((tick * scale).toPrecision(12))))
  })
})

describe('the metric in the address', () => {
  it.each([
    ['', 'leads'],
    ['metric=', 'leads'],
    ['metric=WIN_RATE', 'leads'],
    ['metric=constructor', 'leads'],
    ['metric=revenue_idr', 'revenue_idr'],
    ['metric=win_rate&metric=leads', 'win_rate'],
  ])('"%s" is %s', (address, metric) => {
    expect(readMetric(new URLSearchParams(address))).toBe(metric)
  })
})
