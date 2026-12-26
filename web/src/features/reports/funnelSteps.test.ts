import { describe, expect, it } from 'vitest'

import { funnelOf } from '../../test/reports'
import { largestLeak, lostShare, stepsOf } from './funnelSteps'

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
    expect(largestLeak(steps)).toBeUndefined()
  })
})

describe('the largest leak', () => {
  const leak = (reached: number[], lost: number[]) => {
    const found = largestLeak(stepsOf(funnelOf(reached, lost)))
    return found && [found.step.stage, found.byShare ? 'share' : 'most']
  }

  it('is the step that loses the largest share, also if more are lost at another', () => {
    // 3%, 30%, 24% and 40%.
    expect(leak([3462, 3117, 1634, 1010, 378], [107, 941, 388, 407])).toEqual(['proposal', 'share'])
    // 10 of 100 and 10 of 50.
    expect(leak([100, 50, 30, 20, 10], [10, 10, 0, 0])).toEqual(['contacted', 'share'])
  })

  it('does not count leads that can still get further', () => {
    // Most are held up at the end, but nobody was lost there.
    expect(leak([100, 90, 80, 70, 5], [10, 5, 5, 0])).toEqual(['new', 'share'])
  })

  it('is the earlier one of two with the same share', () => {
    // 10 of 100 and 5 of 50.
    expect(leak([100, 50, 30, 20, 10], [10, 5, 0, 0])).toEqual(['new', 'share'])
    // 90 of 300, then 60 of 120 and 25 of 50.
    expect(leak([300, 120, 50, 5, 5], [90, 60, 25, 0])).toEqual(['contacted', 'share'])
  })

  it('is found when nobody got any further', () => {
    // All 50 are lost at the start or at the end.
    expect(leak([50, 0, 0, 0, 0], [50, 0, 0, 0])).toEqual(['new', 'share'])
    expect(leak([50, 50, 50, 50, 0], [0, 0, 0, 50])).toEqual(['proposal', 'share'])
  })

  it('passes over a larger share of fewer than 50 leads', () => {
    // 5 of 60, and 10 of 20.
    expect(leak([60, 50, 30, 20, 5], [5, 0, 0, 10])).toEqual(['new', 'share'])
    expect(leak([50, 49, 30, 20, 10], [1, 19, 0, 0])).toEqual(['new', 'share'])
  })

  it('is where the most were lost if no step that lost some had 50 leads', () => {
    expect(leak([1, 0, 0, 0, 0], [1, 0, 0, 0])).toEqual(['new', 'most'])
    expect(leak([49, 40, 30, 20, 10], [2, 0, 3, 0])).toEqual(['qualified', 'most'])
    // The first of two that lost as many.
    expect(leak([49, 40, 30, 20, 10], [2, 0, 2, 0])).toEqual(['new', 'most'])
    // Enough came in, but nobody was lost there.
    expect(leak([60, 40, 30, 20, 10], [0, 9, 0, 0])).toEqual(['contacted', 'most'])
  })

  it('is nowhere when nobody was lost or nobody came', () => {
    expect(leak([9, 7, 5, 3, 1], [0, 0, 0, 0])).toBeUndefined()
    expect(leak([0, 0, 0, 0, 0], [])).toBeUndefined()
  })
})
