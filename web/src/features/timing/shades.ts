import type { Level } from './arrivals'

// How much of aksen is in the background of a cell. Up to 35% the numbers can be read
// on it in both themes, the contrast test checks that.
export const tints = { 0: 0, 1: 10, 2: 22, 3: 35, 4: 100 } as const satisfies Record<Level, number>

export const shades: Record<Level, string> = {
  0: 'text-redup',
  1: 'bg-aksen/10',
  2: 'bg-aksen/22',
  3: 'bg-aksen/35',
  4: 'bg-aksen font-semibold text-kartu',
}
