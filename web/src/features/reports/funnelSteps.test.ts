import { describe, expect, it } from 'vitest'

import { funnelOf } from '../../test/reports'
import { drops } from './funnelSteps'

describe('drops between the stages', () => {
  it('add up, and the largest one loses the largest share', () => {
    const steps = drops(funnelOf([347, 268, 151, 102, 64], [12, 71, 23, 19]))
    expect(steps.map(({ count, lost, open }) => [count, lost, open])).toEqual([
      [79, 12, 67],
      [117, 71, 46],
      [49, 23, 26],
      [38, 19, 19],
    ])
    expect(steps.map(({ largest }) => largest)).toEqual([false, true, false, false])
  })

  it('has no largest one when nobody dropped out or nobody came', () => {
    const none = (reached: number[]) => drops(funnelOf(reached, [])).some(({ largest }) => largest)
    expect(none([5, 5, 5, 5, 5])).toBe(false)
    expect(none([0, 0, 0, 0, 0])).toBe(false)
  })
})
