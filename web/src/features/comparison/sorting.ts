import {
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  sortFn_basic,
  tableFeatures,
  type ColumnSort,
} from '@tanstack/react-table'

import type { BreakdownItem } from '../reports/queries'

export const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
})

export const sortable = [
  'name',
  'leads',
  'win_rate',
  'closed_win_rate',
  'revenue_idr',
  'median_seconds_to_contact',
] as const satisfies readonly (keyof BreakdownItem)[]

export type SortableId = (typeof sortable)[number]

const helper = createColumnHelper<typeof features, BreakdownItem>()

// What has no value goes last in both directions: no first contact is not a
// quick one, and no name is not the first of the alphabet.
export const sortColumns = helper.columns(
  sortable.map((id) =>
    helper.accessor((item) => item[id] ?? undefined, {
      id,
      sortUndefined: 'last',
      // The first click on a number brings the highest up.
      sortDescFirst: id !== 'name',
      sortFn:
        id === 'name'
          ? (a, b) => (a.original.name ?? '').localeCompare(b.original.name ?? '', 'id')
          : sortFn_basic,
    }),
  ),
)

const usual: ColumnSort = { id: 'leads', desc: true }

// In the address a minus stands for the highest first, for example -win_rate.
export function readSort(text: string | null): ColumnSort {
  const id = sortable.find((one) => one === text?.replace(/^-/, ''))
  return id === undefined ? usual : { id, desc: text?.startsWith('-') === true }
}

export const writeSort = ({ id, desc }: ColumnSort): string =>
  id === usual.id && desc === usual.desc ? '' : `${desc ? '-' : ''}${id}`
