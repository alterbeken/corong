import { describe, expect, it } from 'vitest'

import {
  formatCompactRupiah,
  formatDateTime,
  formatDuration,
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

  it.each([
    [46.9, '46 menit'],
    [60, '1 jam'],
    [47 * 60 + 59, '47 jam'],
    [48 * 60, '2 hari'],
    [-3, '0 menit'],
  ])('writes a wait of %d minutes as %s', (minutes, expected) => {
    const start = Date.parse('2026-11-03T12:42:00Z')
    const iso = (at: number) => new Date(at).toISOString()
    expect(formatDuration(iso(start), iso(start + minutes * 60_000))).toBe(expected)
  })

  it('writes a time in the timezone of the organization', () => {
    expect(formatDateTime('2026-11-03T18:30:00Z', 'Asia/Jakarta')).toBe('4 Nov 2026, 01.30')
  })

  it('shows the sign of a change, except for zero', () => {
    expect(formatSignedPercent(35 / 312)).toBe('+11,2%')
    expect(formatSignedPercent(-7 / 71)).toBe('\u22129,9%')
    expect(formatSignedPercent(0)).toBe('0,0%')
    expect(formatSignedNumber(9)).toBe('+9')
    expect(formatSignedNumber(-117)).toBe('\u2212117')
  })
})
