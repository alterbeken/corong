import { useTable } from '@tanstack/react-table'
import { useMemo } from 'react'

import type { SortState } from '../../components/Table'
import { withFilter } from '../leads/filters'
import type { BreakdownItem } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'
import { features, readSort, sortColumns, writeSort, type SortableId } from './sorting'

const none: BreakdownItem[] = []

// The order lives in the address under the given name, next to the filters.
export function useSortedItems(
  items: BreakdownItem[] = none,
  name: string,
  columns: readonly SortableId[],
) {
  const { params, changeParams } = useReportFilters()
  const sort = readSort(params.get(name), columns)
  // Rows that are alike, or have no value, keep this order.
  const data = useMemo(() => [...items].sort((a, b) => b.leads - a.leads), [items])
  const show = (next: string) => {
    changeParams((current) => withFilter(current, name, next))
  }
  const table = useTable({
    features,
    columns: sortColumns,
    data,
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
      show(writeSort(readSort(text, columns)))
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
