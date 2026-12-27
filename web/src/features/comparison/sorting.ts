import {
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  sortFn_basic,
  tableFeatures,
  type ColumnSort,
} from '@tanstack/react-table'

import { fewestLeads } from '../insights/rules'
import type { BreakdownItem } from '../reports/queries'

export const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
})

export const sortable = [
  'name',
  'leads',
  'win_rate',
  'revenue_idr',
  'median_seconds_to_contact',
] as const satisfies readonly (keyof BreakdownItem)[]

export type SortableId = (typeof sortable)[number]

const helper = createColumnHelper<typeof features, BreakdownItem>()

// One lead that was won would be 100%, so with a few there is no win rate to show or sort by.
export const hasRate = ({ leads }: { leads: number }) => leads >= fewestLeads

// What has no value goes last in both directions: no first contact is not a
// quick one, and no name is not the first of the alphabet.
export const sortColumns = helper.columns(
  sortable.map((id) =>
    helper.accessor(
      (item) => (id === 'win_rate' && !hasRate(item) ? undefined : (item[id] ?? undefined)),
      {
        id,
        sortUndefined: 'last',
        // The first click on a number brings the highest up.
        sortDescFirst: id !== 'name',
        sortFn:
          id === 'name'
            ? (a, b) => (a.original.name ?? '').localeCompare(b.original.name ?? '', 'id')
            : sortFn_basic,
      },
    ),
  ),
)

const usual: ColumnSort = { id: 'leads', desc: true }

// In the address a minus stands for the highest first, for example -win_rate. A column the
// table does not have gives the usual order.
export function readSort(
  text: string | null,
  columns: readonly SortableId[] = sortable,
): ColumnSort {
  const id = columns.find((one) => one === text?.replace(/^-/, ''))
  return id === undefined ? usual : { id, desc: text?.startsWith('-') === true }
}

export const writeSort = ({ id, desc }: ColumnSort): string =>
  id === usual.id && desc === usual.desc ? '' : `${desc ? '-' : ''}${id}`
