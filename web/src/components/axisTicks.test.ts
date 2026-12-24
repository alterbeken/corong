import { describe, expect, it } from 'vitest'

import { axisTicks } from './axisTicks'

describe('axisTicks', () => {
  it.each([
    [61, [0, 20, 40, 60, 80]],
    [80, [0, 20, 40, 60, 80]],
    [2.15, [0, 1, 2, 3]],
    [0.93, [0, 0.25, 0.5, 0.75, 1]],
    [0, [0, 1]],
  ])('goes in round steps past %d', (highest, ticks) => {
    expect(axisTicks(highest)).toEqual(ticks)
  })

  it('does not cut leads into halves', () => {
    expect(axisTicks(1, true)).toEqual([0, 1])
    expect(axisTicks(9, true)).toEqual([0, 3, 6, 9])
  })
})
