import { describe, expect, it } from 'vitest'

import { funnelOf } from '../../test/reports'
import { largestLeaks, stepsOf } from './funnelSteps'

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
})

describe('the largest leak', () => {
  const leaks = (reached: number[], lost: number[]) => {
    const found = largestLeaks(stepsOf(funnelOf(reached, lost)))
    return found && [found.share.stage, found.most?.stage]
  }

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
    // 4 of 40 twice.
    expect(leaks([100, 40, 40, 20, 10], [0, 4, 4, 0])).toEqual(['contacted', undefined])
  })

  it('names the first of those that lose as many', () => {
    // 20 of 100, 20 of 80, and 15 of 30.
    expect(leaks([100, 80, 30, 10, 5], [20, 20, 15, 0])).toEqual(['qualified', 'new'])
  })

  it('is nowhere when nobody was lost or nobody came', () => {
    expect(leaks([9, 7, 5, 3, 1], [0, 0, 0, 0])).toBeUndefined()
    expect(leaks([0, 0, 0, 0, 0], [])).toBeUndefined()
  })
})
