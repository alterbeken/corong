import { describe, expect, it } from 'vitest'

import {
  formatCompactRupiah,
  formatNumber,
  formatPercent,
  formatRupiah,
  formatSignedNumber,
  formatSignedPercent,
} from './format'

// Intl puts a no-break space after Rp and before jt, so an amount never wraps.
const nbsp = '\u00a0'

describe('Indonesian number formats', () => {
  it('writes rupiah in full with dots between thousands', () => {
    expect(formatRupiah(186_412_500)).toBe(`Rp${nbsp}186.412.500`)
    expect(formatRupiah(-75_000)).toBe(`\u2212Rp${nbsp}75.000`)
  })

  it.each([
    [847_300, `Rp${nbsp}847,3${nbsp}rb`],
    [186_412_500, `Rp${nbsp}186,4${nbsp}jt`],
    [2_370_000_000, `Rp${nbsp}2,4${nbsp}M`],
  ])('shortens %d for charts', (value, expected) => {
    expect(formatCompactRupiah(value)).toBe(expected)
  })

  it('writes counts and percentages', () => {
    expect(formatNumber(12_847)).toBe('12.847')
    expect(formatPercent(64 / 347)).toBe('18,4%')
  })

  it('shows the sign of a change, except for zero', () => {
    expect(formatSignedPercent(35 / 312)).toBe('+11,2%')
    expect(formatSignedPercent(-7 / 71)).toBe('\u22129,9%')
    expect(formatSignedPercent(0)).toBe('0,0%')
    expect(formatSignedNumber(9)).toBe('+9')
    expect(formatSignedNumber(-117)).toBe('\u2212117')
  })
})
