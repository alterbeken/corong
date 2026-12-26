import { useQuery } from '@tanstack/react-query'

import type { Api } from '../../lib/api/client'
import { sourcesQuery } from './queries'

// How many --color-sumber-* there are in tokens.css.
export const sourceColorCount = 10

// IDs sort by when they were made, so a new source comes last and takes no color from
// another one. Older demo data still has random ones, which go first for the same reason.
const age = (id: string) => (id.charAt(14) === '7' ? '1' : '0') + id

// By ID and not by name, so a source keeps its color when it gets another name. There
// is no way to delete one.
export function sourceColors(sources: { id: string }[]): Map<string, string> {
  const ids = sources.map(({ id }) => id).sort((a, b) => (age(a) < age(b) ? -1 : 1))
  return new Map(
    ids.map((id, index) => [id, `var(--color-sumber-${String((index % sourceColorCount) + 1)})`]),
  )
}

// The color of a source. Undefined until all of them are known, because it depends on
// the others.
export function useSourceColor(api: Api): (id: string) => string | undefined {
  const { data } = useQuery({ ...sourcesQuery(api), select: sourceColors })
  return (id) => data?.get(id)
}
