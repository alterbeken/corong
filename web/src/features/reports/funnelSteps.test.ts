import { describe, expect, it } from 'vitest'

import { funnelOf } from '../../test/reports'
import { largestLeaks, lostShare, stepsOf } from './funnelSteps'

describe('where leads are held up', () => {
  it('counts who was lost and who is still there, for all that were not won', () => {
    const steps = stepsOf(funnelOf([347, 268, 151, 102, 64], [12, 71, 23, 19]))
    expect(steps.map(({ stage, held, lost, open }) => [stage, held, lost, open])).toEqual([
      ['new', 79, 12, 67],
      ['contacted', 117, 71, 46],
      ['qualified', 49, 23, 26],
      ['proposal', 38, 19, 19],
    ])
    expect(steps.reduce((sum, { held }) => sum + held, 0)).toBe(347 - 64)
  })

  it('has a bar without leads where nobody got to', () => {
    // Four leads: one lost and one open at the start, two still contacted.
    const steps = stepsOf(funnelOf([4, 2, 0, 0, 0], [1, 0, 0, 0]))
    expect(steps.map(({ reached, held, lost, open }) => [reached, held, lost, open])).toEqual([
      [4, 2, 1, 1],
      [2, 2, 0, 2],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ])
    expect(steps.map(lostShare)).toEqual([0.25, 0, 0, 0])
  })

  it('holds nobody up when all were won', () => {
    const steps = stepsOf(funnelOf([5, 5, 5, 5, 5], [0, 0, 0, 0]))
    expect(steps.map(({ held }) => held)).toEqual([0, 0, 0, 0])
    expect(largestLeaks(steps)).toBeUndefined()
  })
})

describe('the largest leak', () => {
  const leaks = (reached: number[], lost: number[]) => {
    const found = largestLeaks(stepsOf(funnelOf(reached, lost)))
    return found && [found.share?.stage, found.most?.stage]
  }
  const passedOver = (reached: number[], lost: number[]) =>
    largestLeaks(stepsOf(funnelOf(reached, lost)))?.passedOver

  it('is one step when it loses the most and the largest share', () => {
    expect(leaks([347, 268, 151, 102, 64], [12, 71, 23, 19])).toEqual(['contacted', undefined])
  })

  it('is two steps when most are lost at one and the largest share at another', () => {
    // 3%, 30%, 24% and 40%.
    expect(leaks([3462, 3117, 1634, 1010, 378], [107, 941, 388, 407])).toEqual([
      'proposal',
      'contacted',
    ])
  })

  it('does not count leads that can still get further', () => {
    // Most are held up at the end, but nobody was lost there.
    expect(leaks([100, 90, 80, 70, 5], [10, 5, 5, 0])).toEqual(['new', undefined])
  })

  it('is one step when that one is part of a tie', () => {
    // 10 of 100 and 10 of 50: as many, but a larger share.
    expect(leaks([100, 50, 30, 20, 10], [10, 10, 0, 0])).toEqual(['contacted', undefined])
    // 10 of 100 and 5 of 50: the same share, but more.
    expect(leaks([100, 50, 30, 20, 10], [10, 5, 0, 0])).toEqual(['new', undefined])
    // 6 of 60 twice.
    expect(leaks([100, 60, 60, 20, 10], [0, 6, 6, 0])).toEqual(['contacted', undefined])
  })

  it('names the first of those that lose as many', () => {
    // 20 of 100, 20 of 80, and 15 of 50.
    expect(leaks([100, 80, 50, 10, 5], [20, 20, 15, 0])).toEqual(['qualified', 'new'])
  })

  it('is found when nobody got any further', () => {
    // All 50 are lost at the start or at the end.
    expect(leaks([50, 0, 0, 0, 0], [50, 0, 0, 0])).toEqual(['new', undefined])
    expect(leaks([50, 50, 50, 50, 0], [0, 0, 0, 50])).toEqual(['proposal', undefined])
  })

  it('has no share of fewer than 50 leads, only where most were lost', () => {
    expect(leaks([1, 0, 0, 0, 0], [1, 0, 0, 0])).toEqual([undefined, 'new'])
    expect(leaks([49, 40, 30, 20, 10], [2, 0, 1, 0])).toEqual([undefined, 'new'])
    // Enough came in, but nobody was lost there.
    expect(leaks([60, 40, 30, 20, 10], [0, 9, 0, 0])).toEqual([undefined, 'contacted'])
    expect(leaks([50, 40, 30, 20, 10], [2, 0, 1, 0])).toEqual(['new', undefined])
  })

  it('passes over a larger share of too few leads, and knows that it did', () => {
    // 5 of 60, and 10 of 20.
    expect(leaks([60, 50, 30, 20, 5], [5, 0, 0, 10])).toEqual(['new', 'proposal'])
    expect(passedOver([60, 50, 30, 20, 5], [5, 0, 0, 10])).toBe(true)
    // 1 of 20 is less than 5 of 60 anyway.
    expect(passedOver([60, 50, 30, 20, 5], [5, 0, 0, 1])).toBe(false)
    // Without any share there is nothing it was passed over for.
    expect(passedOver([20, 10, 10, 10, 10], [5, 0, 0, 0])).toBe(false)
  })

  it('is the first of those with the largest share, next to the one that loses the most', () => {
    // 90 of 300, then 60 of 120 and 25 of 50.
    expect(leaks([300, 120, 50, 5, 5], [90, 60, 25, 0])).toEqual(['contacted', 'new'])
  })

  it('is nowhere when nobody was lost or nobody came', () => {
    expect(leaks([9, 7, 5, 3, 1], [0, 0, 0, 0])).toBeUndefined()
    expect(leaks([0, 0, 0, 0, 0], [])).toBeUndefined()
  })
})
