import { describe, expect, it } from 'vitest'

import { colorPairs, colors, contrastRatio, pairRatio } from './contrast'

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
  })
})

describe('color tokens', () => {
  it('defines the same colors in both themes', () => {
    expect(colors.light.size).toBe(6)
    expect([...colors.dark.keys()]).toEqual([...colors.light.keys()])
  })

  describe.each(['light', 'dark'] as const)('%s theme', (theme) => {
    it.each(colorPairs)('$text on $background reaches $minimum:1 ($use)', (pair) => {
      expect(pairRatio(theme, pair)).toBeGreaterThanOrEqual(pair.minimum)
    })
  })
})
