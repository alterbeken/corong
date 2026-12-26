import { describe, expect, it } from 'vitest'

import { breakdownItem, responseTimeOf } from '../../test/reports'
import { insightsFrom, isMeaningful, mostlyOpen } from './rules'

// Nobody is still open, unless a test says so.
const group = (won: number, leads: number, lost = leads - won) => ({ won, leads, lost })
const item = (name: string | null, leads: number, won: number, lost = leads - won) =>
  breakdownItem({ id: name, name }, leads, won, lost)
const noWaits = responseTimeOf([], [], 0)

describe('mostly open', () => {
  it.each([
    // Leads, won, lost.
    [2, 1, 0, false],
    [3, 1, 0, true],
    [5, 1, 2, false],
    [5, 1, 1, true],
    [100, 0, 50, false],
    [100, 49, 0, true],
    [1, 0, 0, true],
    [1, 0, 1, false],
    [0, 0, 0, false],
  ])('of %d leads with %d won and %d lost: %s', (leads, won, lost, open) => {
    expect(mostlyOpen({ leads, won, lost })).toBe(open)
  })
})

describe('a meaningful difference', () => {
  it('is far larger than chance and a fifth of the other rate', () => {
    // 10% and 30% of 100: alike would be 20%, the standard error 5.7 points, the
    // difference 3.5 of them.
    expect(isMeaningful({ group: group(10, 100), rest: group(30, 100) })).toBe(true)
    expect(isMeaningful({ group: group(30, 100), rest: group(10, 100) })).toBe(true)
  })

  it('has at least 50 leads on both sides', () => {
    expect(isMeaningful({ group: group(0, 49), rest: group(500, 1000) })).toBe(false)
    expect(isMeaningful({ group: group(0, 50), rest: group(500, 1000) })).toBe(true)
    expect(isMeaningful({ group: group(500, 1000), rest: group(0, 49) })).toBe(false)
  })

  it('is at least three standard errors', () => {
    // 20% and 36% of 100: alike 28%, standard error 6.35 points, 2.5 of them.
    expect(isMeaningful({ group: group(20, 100), rest: group(36, 100) })).toBe(false)
    // The same percentages of four times as many leads are 5 of them.
    expect(isMeaningful({ group: group(80, 400), rest: group(144, 400) })).toBe(true)
  })

  it('is at least a fifth, however many leads there are', () => {
    expect(isMeaningful({ group: group(42_000, 100_000), rest: group(50_000, 100_000) })).toBe(
      false,
    )
    expect(isMeaningful({ group: group(39_000, 100_000), rest: group(50_000, 100_000) })).toBe(true)
  })

  it('needs five expected wins on both sides', () => {
    // 5 of 1060 won. 60 leads would be expected to win a quarter of one.
    expect(isMeaningful({ group: group(4, 60), rest: group(1, 1000) })).toBe(false)
    // The same when nearly all of them are won.
    expect(isMeaningful({ group: group(56, 60), rest: group(999, 1000) })).toBe(false)
  })

  // The rules say "at least", so exactly as much is enough.
  it('may be exactly three standard errors', () => {
    // 8% and 32% of 50: alike 20%, standard error 8 points.
    expect(isMeaningful({ group: group(4, 50), rest: group(16, 50) })).toBe(true)
    // 18 and 36 of 81: alike a third, standard error 2/27, difference 2/9.
    expect(isMeaningful({ group: group(18, 81), rest: group(36, 81) })).toBe(true)
  })

  it('may be exactly a fifth', () => {
    // 40% and 60% are 10 points from 50%, and a fifth of 50% is 10 points.
    expect(isMeaningful({ group: group(40_000, 100_000), rest: group(50_000, 100_000) })).toBe(true)
    expect(isMeaningful({ group: group(60_000, 100_000), rest: group(50_000, 100_000) })).toBe(true)
  })

  it('may have exactly five expected wins', () => {
    // 10 of 100 won, so 5 of each 50. The gap of 20 points is 3.3 standard errors.
    expect(isMeaningful({ group: group(0, 50), rest: group(10, 50) })).toBe(true)
    // 9 of 100 are 4.5 of each 50. The other rules hold: 18 points, 3.1 of them.
    expect(isMeaningful({ group: group(0, 50), rest: group(9, 50) })).toBe(false)
  })

  it('may have exactly five expected leads that were not won', () => {
    // The same as above the other way round: 10 of 100 not won.
    expect(isMeaningful({ group: group(50, 50), rest: group(40, 50) })).toBe(true)
  })

  it('is not there when everything was won, but is when only one side was', () => {
    expect(isMeaningful({ group: group(200, 200), rest: group(300, 300) })).toBe(false)
    // 100% and 50% of 100: alike 75%, standard error 6.1 points.
    expect(isMeaningful({ group: group(100, 100), rest: group(50, 100) })).toBe(true)
  })

  it('has an outcome for at least half of the leads on both sides', () => {
    // 10% and 30% of 100. With 40 lost, exactly half of the first are still open.
    expect(isMeaningful({ group: group(10, 100, 40), rest: group(30, 100) })).toBe(true)
    expect(isMeaningful({ group: group(10, 100, 39), rest: group(30, 100) })).toBe(false)
    expect(isMeaningful({ group: group(30, 100), rest: group(10, 100, 40) })).toBe(true)
    expect(isMeaningful({ group: group(30, 100), rest: group(10, 100, 39) })).toBe(false)
  })

  it('is not there without leads or without wins', () => {
    expect(isMeaningful({ group: group(0, 0), rest: group(0, 0) })).toBe(false)
    expect(isMeaningful({ group: group(0, 500), rest: group(0, 500) })).toBe(false)
  })
})

describe('insights from the reports', () => {
  it('compare a source with all others together, and keep the widest gap', () => {
    const sources = [item('WhatsApp', 400, 100), item('Iklan', 300, 15), item('Situs', 100, 24)]
    // Ads 5% and the others 124 of 500. WhatsApp would be 25% and 39 of 400.
    expect(insightsFrom({ sources, responseTime: noWaits })).toEqual([
      { about: 'source', name: 'Iklan', group: group(15, 300), rest: group(124, 500) },
    ])
  })

  it('say it once when there are only two', () => {
    const sources = [item('WhatsApp', 200, 60), item('Iklan', 100, 5)]
    expect(insightsFrom({ sources, responseTime: noWaits }).map(({ name }) => name)).toEqual([
      'WhatsApp',
    ])
  })

  it('count leads without a partner, but do not name them', () => {
    const partners = [item(null, 200, 10), item('Darma', 200, 60), item('Selaras', 60, 12)]
    expect(insightsFrom({ partners, responseTime: noWaits })).toEqual([
      { about: 'partner', name: 'Darma', group: group(60, 200), rest: group(22, 260) },
    ])
  })

  it('compare a first contact within an hour with a later one', () => {
    // 90 of 300 within an hour, 10 of 200 later. The 80 nobody contacted are in neither.
    const responseTime = responseTimeOf([100, 100, 100, 100, 60, 40], [40, 30, 20, 8, 2, 0], 80)
    expect(insightsFrom({ responseTime })).toEqual([
      { about: 'wait', group: group(90, 300, 105), rest: group(10, 200, 95) },
    ])
  })

  it('pass over a source that is mostly still open for the next one', () => {
    // A new campaign: 2% won, but 80% can still be.
    const sources = [item('Baru', 100, 2, 18), item('WhatsApp', 400, 160), item('Iklan', 400, 60)]
    expect(insightsFrom({ sources, responseTime: noWaits }).map(({ name }) => name)).toEqual([
      'WhatsApp',
    ])
  })

  it('name nobody when the others are mostly open, also those without a partner', () => {
    // 30% of 200, and 10% of 200 of which 100 or 101 are open.
    const partners = (lost: number) => [item('Darma', 200, 60), item(null, 200, 20, lost)]
    const names = (lost: number) =>
      insightsFrom({ partners: partners(lost), responseTime: noWaits }).map(({ name }) => name)
    expect(names(80)).toEqual(['Darma'])
    expect(names(79)).toEqual([])
  })

  it('do not compare waits when most of those leads are still open', () => {
    const waits = responseTimeOf([100, 100, 100, 100, 60, 40], [40, 30, 20, 8, 2, 0], 80)
    const buckets = waits.buckets.map((bucket) => ({ ...bucket, lost: 0 }))
    expect(insightsFrom({ responseTime: waits })).toHaveLength(1)
    expect(insightsFrom({ responseTime: { ...waits, buckets } })).toEqual([])
  })

  it('put the widest gap first', () => {
    const sources = [item('WhatsApp', 400, 160), item('Iklan', 400, 20)]
    const partners = [item('Darma', 400, 120), item('Selaras', 400, 60)]
    const found = insightsFrom({ sources, partners, responseTime: noWaits })
    expect(found.map(({ about }) => about)).toEqual(['source', 'partner'])
  })

  it('are nothing without a single other source, or without leads', () => {
    const only = [item('WhatsApp', 400, 160)]
    expect(insightsFrom({ sources: only, partners: [], responseTime: noWaits })).toEqual([])
  })

  it('find next to nothing when all groups are alike', () => {
    // Every group wins one in five, apart from chance. A fixed sequence of numbers,
    // so the test always sees the same periods.
    let state = 20_261_224
    const random = () => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
      return state / 2 ** 32
    }
    const won = (leads: number) =>
      Array.from({ length: leads }, random).filter((one) => one < 0.2).length
    let claims = 0
    const periods = 1000
    for (let period = 0; period < periods; period++) {
      const items = () => [90, 70, 60, 55].map((leads, at) => item(String(at), leads, won(leads)))
      claims += insightsFrom({
        sources: items(),
        partners: items(),
        responseTime: responseTimeOf(
          [60, 60, 60, 40, 30, 20],
          [60, 60, 60, 40, 30, 20].map(won),
          0,
        ),
      }).length
    }
    // Three standard errors are 0.3% per comparison, and there are nine.
    expect(claims / periods).toBeLessThan(0.05)
  })
})
