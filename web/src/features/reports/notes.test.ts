import { describe, expect, it } from 'vitest'

import { comparisonNote, youngFunnelNote, youngNote } from './notes'

const today = '2026-11-30'
const upTo = (to: string) => ({ from: '2025-12-01', to })
const open = 'Prospek yang masih jalan dihitung belum menang.'
const not = 'persentase dan nilai menangnya belum bisa dibandingkan dengan periode sebelumnya.'

describe('the note about figures that cannot be compared yet', () => {
  it('says when the period ends, and how many leads are open', () => {
    expect(youngNote(upTo('2026-11-30'), today, 1200)).toBe(
      `${open} Periode ini berakhir hari ini, jadi ${not} 1.200 prospek masih jalan dan masih bisa menang.`,
    )
    expect(youngNote(upTo('2026-11-29'), today, 3)).toBe(
      `${open} Periode ini berakhir kurang dari 30 hari lalu, jadi ${not} 3 prospek masih jalan dan masih bisa menang.`,
    )
  })

  it('does not say that leads can still be won when none is open or that is not known', () => {
    const alone = `${open} Periode ini berakhir hari ini, jadi ${not}`
    expect(youngNote(upTo('2026-11-30'), today, 0)).toBe(alone)
    expect(youngNote(upTo('2026-11-30'), today)).toBe(alone)
    expect(comparisonNote(upTo('2026-11-30'), today, { leads: 9, won: 4, lost: 5 })).toBe(alone)
  })

  it('gives the open leads as the reason once the period is old', () => {
    const old = upTo('2026-10-01')
    expect(comparisonNote(old, today, { leads: 300, won: 20, lost: 118 })).toBe(
      `${open} Lebih dari separuh prospeknya masih jalan (162 dari 300), jadi ${not}`,
    )
    expect(comparisonNote(old, today, { leads: 300, won: 20, lost: 130 })).toBe(open)
  })

  it('is about getting further next to the funnel', () => {
    const start =
      'Angka periode sebelumnya tidak ditampilkan, karena belum bisa dibandingkan. Periode ini berakhir hari ini.'
    expect(youngFunnelNote(upTo('2026-11-30'), today, 158)).toBe(
      `${start} 158 prospek masih jalan dan masih bisa maju.`,
    )
    expect(youngFunnelNote(upTo('2026-11-30'), today, 0)).toBe(start)
  })
})
