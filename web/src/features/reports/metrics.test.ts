import { describe, expect, it } from 'vitest'

import { axisTicks } from '../../components/axisTicks'
import { formatPercent, formatWait } from '../../lib/format'
import { alwaysComparable, axisOf, compare, difference, readMetric } from './metrics'

describe('what a figure says about the previous period', () => {
  const young = { young: true, unfinished: false }

  it('is that it is too early, for the rates and revenue of a young period', () => {
    expect(compare('rate', 0.184, 0.228, young)).toBe('early')
    // Not even that it stayed the same.
    expect(compare('rate', 0.184, 0.184, young)).toBe('early')
    expect(compare('rupiah', 12_000_000, 9_000_000, young)).toBe('early')
    expect(compare('count', 24, 12, young)).toEqual({ text: '+100,0%', direction: 'better' })
    expect(compare('wait', 60, 600, young)).toEqual({ text: '\u22129 menit', direction: 'better' })
  })

  it('is only held back by today for the number of leads', () => {
    const today = { young: true, unfinished: true }
    expect(compare('count', 12, 24, today)).toEqual({ text: '\u221250,0%' })
    expect(compare('wait', 600, 60, today)).toEqual({ text: '+9 menit', direction: 'worse' })
    expect(compare('rate', 0.1, 0.2, today)).toBe('early')
    // Nothing to compare with is not the same as too early.
    expect(compare('rupiah', 12_000_000, null, today)).toBe('nothing')
    expect(compare('count', 12, 0, today)).toBe('uncountable')
  })

  it('is why there is nothing to compare', () => {
    expect(compare('rate', 0.184, null, young)).toBe('nothing')
    expect(compare('rate', null, 0.228, alwaysComparable)).toBe('uncountable')
    expect(compare('count', 12, 0, alwaysComparable)).toBe('uncountable')
  })

  it('is only the number before once a percentage has no meaning', () => {
    expect(compare('count', 123, 5, alwaysComparable)).toBe('uncountable')
    expect(compare('rupiah', 101_000_000, 10_000_000, alwaysComparable)).toBe('uncountable')
    // Ten times as much is the last one.
    expect(compare('count', 50, 5, alwaysComparable)).toMatchObject({ text: '+900,0%' })
    expect(compare('count', 5, 123, alwaysComparable)).toMatchObject({ text: '\u221295,9%' })
    expect(compare('wait', 36_000, 60, alwaysComparable)).toMatchObject({ direction: 'worse' })
    expect(compare('rate', 0.5, 0.01, alwaysComparable)).toMatchObject({ text: '+49,0 poin' })
  })

  it('is that both are alike, as a reader sees them', () => {
    expect(compare('count', 10, 10, alwaysComparable)).toBe('alike')
    expect(compare('rate', 0.18401, 0.184, alwaysComparable)).toBe('alike')
    expect(compare('rate', 0, 0, alwaysComparable)).toBe('alike')
    expect(compare('wait', 3600, 3610, alwaysComparable)).toBe('alike')
    expect(compare('rupiah', 12_000_000, 12_000_000, alwaysComparable)).toBe('alike')
    // Written in full these are not the same.
    expect(compare('count', 100_010, 100_000, alwaysComparable)).toMatchObject({ text: '0,0%' })
    expect(compare('rupiah', 12_000_100, 12_000_000, alwaysComparable)).toMatchObject({
      text: '0,0%',
    })
  })
})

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
    ['wait', 3600, 76 * 3600, '\u22123 hari 3 jam', 'better'],
    ['count', 13, 1, '+1.200,0%', 'better'],
    ['rate', 1, 0, '+100,0 poin', 'better'],
  ] as const)('%s from %d to %d', (kind, current, previous, text, direction) => {
    const [now, before] = [current, previous]
    expect(difference(kind, now, before, alwaysComparable)).toEqual({ text, direction })
  })

  it('does not judge what looks unchanged', () => {
    expect(difference('rate', 0.18401, 0.184, alwaysComparable)).toEqual({
      text: '0,0 poin',
      direction: 'same',
    })
    expect(difference('rate', 0, 0, alwaysComparable)).toEqual({
      text: '0,0 poin',
      direction: 'same',
    })
    expect(difference('count', 100_010, 100_000, alwaysComparable)).toEqual({
      text: '0,0%',
      direction: 'same',
    })
    expect(difference('wait', 2700, 2710, alwaysComparable)).toEqual({
      text: '0 menit',
      direction: 'same',
    })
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
    expect(difference(kind, current, previous, alwaysComparable)).toEqual({
      text,
      direction: 'same',
    })
  })

  it('judges a change from 5,0% on, as it is written', () => {
    expect(difference('count', 1050, 1000, alwaysComparable)).toEqual({
      text: '+5,0%',
      direction: 'better',
    })
    expect(difference('count', 950, 1000, alwaysComparable)).toEqual({
      text: '\u22125,0%',
      direction: 'worse',
    })
    expect(difference('count', 10_496, 10_000, alwaysComparable)).toEqual({
      text: '+5,0%',
      direction: 'better',
    })
    expect(difference('count', 10_494, 10_000, alwaysComparable)).toEqual({
      text: '+4,9%',
      direction: 'same',
    })
    // Few points, but a sixth of the rate.
    expect(difference('rate', 0.05, 0.06, alwaysComparable)).toEqual({
      text: '\u22121,0 poin',
      direction: 'worse',
    })
    expect(difference('wait', 45 * 60, 0, alwaysComparable)?.direction).toBe('worse')
  })

  it('gives a number of leads that can still grow without judging it', () => {
    const today = { young: true, unfinished: true }
    expect(difference('count', 12, 24, today)).toEqual({ text: '\u221250,0%' })
    expect(difference('count', 24, 12, today)).toEqual({ text: '+100,0%' })
    // Young but over: no more leads come in.
    const over = { young: true, unfinished: false }
    expect(difference('count', 12, 24, over)?.direction).toBe('worse')
  })

  it('does not praise a shorter wait when fewer of the leads were contacted', () => {
    const wait = (current: number, previous: number, now: number | null, before: number | null) =>
      difference('wait', current, previous, {
        ...alwaysComparable,
        contacted: { now, before },
      })
    expect(wait(60, 600, 0.7, 0.8)).toEqual({ text: '\u22129 menit' })
    expect(wait(60, 600, 0.8, 0.8)?.direction).toBe('better')
    expect(wait(60, 600, 0.9, 0.8)?.direction).toBe('better')
    // Both are written as 80,0%.
    expect(wait(60, 600, 0.7998, 0.8)?.direction).toBe('better')
    // 79,9% after 80,0% is fewer, as it is written.
    expect(wait(60, 600, 0.799, 0.8)).toEqual({ text: '\u22129 menit' })
    // A small change is not judged anyway: 4 of 118 minutes.
    expect(wait(114 * 60, 118 * 60, 0.7, 0.8)?.direction).toBe('same')
    // Longer is worse either way.
    expect(wait(600, 60, 0.7, 0.8)?.direction).toBe('worse')
  })

  it('is what a reader gets from the two figures on the page', () => {
    // Out of 16 or 80 leads many percentages end in exactly half a tenth.
    for (let whole = 1; whole <= 200; whole++) {
      for (let part = 1; part <= whole; part++) {
        const points = formatPercent(part / whole).replace('%', ' poin')
        expect(difference('rate', part / whole, 0, alwaysComparable)?.text).toBe(`+${points}`)
        expect(difference('rate', 0, part / whole, alwaysComparable)?.text).toBe(`\u2212${points}`)
      }
    }
  })

  it('rounds half a minute like the figures do', () => {
    // The median of an even number of leads can be half a minute.
    expect([formatWait(2730), formatWait(2700)]).toEqual(['46 menit', '45 menit'])
    expect(difference('wait', 2730, 2700, alwaysComparable)?.text).toBe('+1 menit')
    expect(difference('wait', 2700, 2730, alwaysComparable)?.text).toBe('\u22121 menit')
  })

  it('sees no change between two waits that are written the same', () => {
    const [current, previous] = [77 * 3600, 77 * 3600 - 1200]
    expect([formatWait(current), formatWait(previous)]).toEqual(['3 hari 5 jam', '3 hari 5 jam'])
    expect(difference('wait', current, previous, alwaysComparable)).toEqual({
      text: '0 menit',
      direction: 'same',
    })
  })

  it('writes the change a reader gets from the two waits', () => {
    expect(difference('wait', 7615, 7505, alwaysComparable)?.text).toBe('+2 menit')
    expect(difference('wait', 50 * 3600, 47 * 3600 + 600, alwaysComparable)?.text).toBe(
      '+2 jam 50 menit',
    )
  })

  it('needs two numbers, and no share of nothing', () => {
    expect(difference('rate', null, 0.2, alwaysComparable)).toBeUndefined()
    expect(difference('wait', 60, null, alwaysComparable)).toBeUndefined()
    expect(difference('count', 5, 0, alwaysComparable)).toBeUndefined()
    expect(difference('rupiah', 0, 0, alwaysComparable)).toBeUndefined()
    expect(difference('count', null, null, alwaysComparable)).toBeUndefined()
  })
})

describe('axes', () => {
  // A label that is rounded stands next to a line that is somewhere else.
  it.each([
    ['rate', 1],
    ['rate', 0.09],
    ['rate', 0.01],
    ['rupiah', 9_000_000],
  ] as const)('write the exact value at every line: %s up to %d', (kind, highest) => {
    const axis = axisOf(kind)
    const scale = kind === 'rate' ? 100 : 1e-6
    const ticks = axisTicks(highest, axis.whole)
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
    ['metric=median_seconds_to_contact', 'leads'],
    ['metric=revenue_idr', 'revenue_idr'],
    ['metric=win_rate&metric=leads', 'win_rate'],
  ])('"%s" is %s', (address, metric) => {
    expect(readMetric(new URLSearchParams(address))).toBe(metric)
  })
})
