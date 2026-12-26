import { describe, expect, it } from 'vitest'

import { tints } from '../features/timing/shades'
import { sourceColorCount } from '../features/reference/sourceColors'
import { colorPairs, colors, contrastRatio, pairRatio, tintRatio } from './contrast'

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
  })
})

describe('color tokens', () => {
  it('defines the same colors in both themes', () => {
    expect(colors.light.size).toBe(30)
    expect([...colors.dark.keys()]).toEqual([...colors.light.keys()])
  })

  it('has a different color for every source', () => {
    const names = Array.from(
      { length: sourceColorCount },
      (_, index) => `sumber-${String(index + 1)}`,
    )
    expect([...colors.light.keys()].filter((name) => name.startsWith('sumber-'))).toEqual(names)
    for (const theme of [colors.light, colors.dark]) {
      expect(new Set(names.map((name) => theme.get(name))).size).toBe(sourceColorCount)
    }
  })

  describe.each(['light', 'dark'] as const)('%s theme', (theme) => {
    it.each(colorPairs)('$text on $background reaches $minimum:1 ($use)', (pair) => {
      expect(pairRatio(theme, pair)).toBeGreaterThanOrEqual(pair.minimum)
    })

    // The darkest one has kartu on aksen, which is a pair above.
    it.each([tints[1], tints[2], tints[3]])('tinta can be read on a tint of %d%', (percent) => {
      expect(tintRatio(theme, percent)).toBeGreaterThanOrEqual(4.5)
    })
  })
})
