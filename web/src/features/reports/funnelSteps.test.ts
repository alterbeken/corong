import { describe, expect, it } from 'vitest'

import { funnelOf } from '../../test/reports'
import { largestLeak, stepsOf } from './funnelSteps'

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
  const leak = (reached: number[], lost: number[]) =>
    largestLeak(stepsOf(funnelOf(reached, lost)))?.stage

  it('is the largest share of those who got there, not the largest number', () => {
    // 3%, 30%, 24% and 40%.
    expect(leak([3462, 3117, 1634, 1010, 378], [107, 941, 388, 407])).toBe('proposal')
  })

  it('does not count leads that can still get further', () => {
    // Most are held up at the end, but nobody was lost there.
    expect(leak([100, 90, 80, 70, 5], [10, 5, 5, 0])).toBe('new')
  })

  it('is nowhere when nobody was lost or nobody came', () => {
    expect(leak([9, 7, 5, 3, 1], [0, 0, 0, 0])).toBeUndefined()
    expect(leak([0, 0, 0, 0, 0], [])).toBeUndefined()
  })
})
