import type { Level } from './arrivals'

// How much of tinta is in the background of a cell. Up to 35% tinta can be read
// on it in both themes, the contrast test checks that.
export const tints = { 0: 0, 1: 10, 2: 22, 3: 35, 4: 100 } as const satisfies Record<Level, number>

export const shades: Record<Level, string> = {
  0: 'text-karbon',
  1: 'bg-tinta/10',
  2: 'bg-tinta/22',
  3: 'bg-tinta/35',
  4: 'bg-tinta font-semibold text-kertas',
}
