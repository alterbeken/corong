import { useTable } from '@tanstack/react-table'

import type { SortState } from '../../components/Table'
import { withFilter } from '../leads/filters'
import type { BreakdownItem } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'
import { features, readSort, sortColumns, writeSort, type SortableId } from './sorting'

const none: BreakdownItem[] = []

// The order lives in the address under the given name, next to the filters.
export function useSortedItems(items: BreakdownItem[] = none, name: string) {
  const { params, setParams } = useReportFilters()
  const sort = readSort(params.get(name))
  const show = (next: string) => {
    setParams((current) => withFilter(current, name, next), { replace: true })
  }
  const table = useTable({
    features,
    columns: sortColumns,
    data: items,
    state: { sorting: [sort] },
    onSortingChange: (change) => {
      const [next] = typeof change === 'function' ? change([sort]) : change
      if (next !== undefined) show(writeSort(next))
    },
    enableSortingRemoval: false,
    enableMultiSort: false,
  })

  return {
    items: table.getRowModel().rows.map(({ original }) => original),
    sort: `${sort.desc ? '-' : ''}${sort.id}`,
    showSort: (text: string) => {
      show(writeSort(readSort(text)))
    },
    sortOf: (id: SortableId): SortState => {
      const column = table.getColumn(id)
      const direction = column?.getIsSorted()
      return {
        direction: direction === false ? undefined : direction,
        toggle: () => column?.toggleSorting(),
      }
    },
  }
}
