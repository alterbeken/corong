import { describe, expect, it } from 'vitest'

import {
  formatCompactRupiah,
  formatDateTime,
  formatDays,
  formatDuration,
  formatNumber,
  formatPercent,
  formatPhone,
  formatPoints,
  formatRupiah,
  formatShortPercent,
  formatSignedNumber,
  formatSignedPercent,
  formatWait,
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
    [186_412_500, `Rp${nbsp}186,41${nbsp}jt`],
    // They would be the same with one decimal, and the change between them not 0.
    [1_345_000, `Rp${nbsp}1,35${nbsp}jt`],
    [1_255_000, `Rp${nbsp}1,26${nbsp}jt`],
    [2_370_000_000, `Rp${nbsp}2,37${nbsp}M`],
    [12_340_000_000_000, `Rp${nbsp}12,34${nbsp}T`],
    [0, `Rp${nbsp}0`],
    // Rounds up into the next word, not to 1.000 of the smaller one.
    [999_996, `Rp${nbsp}1${nbsp}jt`],
    [999_996_000, `Rp${nbsp}1${nbsp}M`],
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
    [114, '1 jam 54 menit'],
    [47 * 60 + 59.9, '47 jam 59 menit'],
    [48 * 60, '2 hari'],
    [76 * 60 + 59, '3 hari 4 jam'],
    [7 * 1440 + 23 * 60, '7 hari'],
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

  it.each([
    [0, '0 menit'],
    [89, '1 menit'],
    [114 * 60, '1 jam 54 menit'],
    [7_170, '2 jam'],
    [120 * 60, '2 jam'],
    [12_400, '3 jam 27 menit'],
    [48 * 3600, '2 hari'],
    [-9 * 60, '\u22129 menit'],
    [60 * 3600, '2 hari 12 jam'],
    // Rounds up into the next unit.
    [48 * 3600 - 20, '2 hari'],
    [7 * 86_400 - 60, '7 hari'],
    [9.6 * 86_400, '10 hari'],
    [-36 * 3600, '\u221236 jam'],
  ])('writes a typical wait of %d seconds as %s', (seconds, expected) => {
    expect(formatWait(seconds)).toBe(expected)
  })

  it('writes the difference of two percentages in points', () => {
    expect(formatPoints(0.184 - 0.162)).toBe('+2,2 poin')
    expect(formatPoints(-0.05)).toBe('\u22125,0 poin')
    expect(formatPoints(0)).toBe('0,0 poin')
    expect(formatShortPercent(0.2)).toBe('20%')
    expect(formatShortPercent(0.025)).toBe('2,5%')
  })

  it.each([
    ['6281234567890', '0812-3456-7890'],
    ['628123456789', '0812-3456-789'],
    ['62811234567', '0811-2345-67'],
    ['62215550123', '0215550123'],
    ['6591234567', '+6591234567'],
    ['+62 8•• ••• 7890', '+62 8•• ••• 7890'],
  ])('writes the number %s as %s', (phone, text) => {
    expect(formatPhone(phone)).toBe(text)
  })

  it('writes a period without repeating the month or year', () => {
    // Intl puts thin spaces around the dash, or none.
    const plain = (text: string) => text.replace(/\s*\u2013\s*/, ' - ')
    expect(plain(formatDays('2026-11-25', '2026-12-24'))).toBe('25 Nov - 24 Des 2026')
    expect(plain(formatDays('2025-12-25', '2026-12-24'))).toBe('25 Des 2025 - 24 Des 2026')
    expect(formatDays('2026-11-03', '2026-11-03')).toBe('3 Nov 2026')
  })
})
