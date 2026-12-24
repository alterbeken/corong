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

  it.each([
    [186_412_500, [0, 50_000_000, 100_000_000, 150_000_000, 200_000_000]],
    [8_000_000_000_000, [0, 2e12, 4e12, 6e12, 8e12]],
  ])('stays round for %d rupiah', (highest, ticks) => {
    expect(axisTicks(highest, true)).toEqual(ticks)
  })
})
