import type { UseQueryResult } from '@tanstack/react-query'
import { useId, useLayoutEffect, useRef } from 'react'

import { Card } from '../../components/Card'
import { Change } from '../../components/Change'
import { QueryFallback } from '../../components/QueryFallback'
import { SelectField } from '../../components/SelectField'
import { Table, type Column } from '../../components/Table'
import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { withFilter } from '../leads/filters'
import { SourceName } from '../reference/SourceName'
import { comparableOf } from '../reports/filters'
import { compare, formats, type Comparable, type Kind } from '../reports/metrics'
import { NoLeads } from '../reports/NoLeads'
import type { BreakdownItem, BreakdownReport } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'
import { sortable, type SortableId } from './sorting'
import { useSortedItems } from './useSortedItems'

interface Figure {
  id: Exclude<SortableId, 'name'>
  header: string
  kind: Kind
  // A bar makes the column comparable at a glance.
  bar?: boolean
}

const figures: Figure[] = [
  { id: 'leads', header: t('leads.title'), kind: 'count', bar: true },
  { id: 'win_rate', header: t('speed.winRate'), kind: 'rate', bar: true },
  { id: 'closed_win_rate', header: t('metric.closed_win_rate'), kind: 'rate' },
  { id: 'revenue_idr', header: t('comparison.revenue'), kind: 'rupiah' },
  {
    id: 'median_seconds_to_contact',
    header: t('metric.median_seconds_to_contact'),
    kind: 'wait',
  },
]

const headers = Object.fromEntries(
  [{ id: 'name', header: t('reference.name') }, ...figures].map(({ id, header }) => [id, header]),
)

const sortOptions = sortable.flatMap((id) => {
  const column = headers[id] ?? ''
  return id === 'name'
    ? [
        { value: id, label: t('comparison.fromA', { column }) },
        { value: `-${id}`, label: t('comparison.fromZ', { column }) },
      ]
    : [
        { value: `-${id}`, label: t('comparison.highest', { column }) },
        { value: id, label: t('comparison.lowest', { column }) },
      ]
})

interface CellProps {
  figure: Figure
  item: BreakdownItem
  // Undefined if it had no leads in the previous period.
  before: BreakdownItem | undefined
  highest: number
  comparable: Comparable
}

const contactedShare = ({ contacted, leads }: BreakdownItem) =>
  leads === 0 ? null : contacted / leads

function FigureCell({ figure: { id, kind, bar }, item, before, highest, comparable }: CellProps) {
  const value = item[id]
  // The unit is in the header.
  const write = kind === 'rupiah' ? formatNumber : formats[kind]
  const result =
    before &&
    compare(kind, value, before[id], {
      ...comparable,
      contacted: { now: contactedShare(item), before: contactedShare(before) },
    })
  const change = typeof result === 'object' ? result : undefined
  let note: string | undefined
  // Without any leads before, saying so once per row is enough.
  if (before === undefined && id === 'leads') note = t('kpi.before', { value: formatNumber(0) })
  if (result === 'uncountable') note = t('kpi.before', { value: write(before?.[id] ?? 0) })
  if (result === 'nothing' && value !== null) note = t('kpi.nothingBefore')
  // Too early to compare is said once, below the tables.
  return (
    <div>
      <div className="flex items-center justify-end gap-3">
        {bar === true && (
          <span aria-hidden="true" className="block h-2.5 w-14 rounded-titik bg-latar xl:w-28">
            <span
              className="block h-full rounded-titik bg-aksen"
              style={{ width: `${String(highest === 0 ? 0 : ((value ?? 0) / highest) * 100)}%` }}
            />
          </span>
        )}
        <span className={bar === true ? 'min-w-11' : ''}>
          {value === null ? '\u2013' : write(value)}
        </span>
      </div>
      {change !== undefined && (
        <div className="text-label">
          <Change value={change.text} direction={change.direction} />
        </div>
      )}
      {change === undefined && note !== undefined && <div className="text-label">{note}</div>}
    </div>
  )
}

interface BreakdownSectionProps {
  title: string
  caption: string
  loading: string
  query: UseQueryResult<BreakdownReport>
  // The filter a click on a row sets.
  filter: 'source_id' | 'partner_id'
  sortName: string
  // The name of the row without an ID.
  nameless: string
  // Only sources have colors.
  colorOf?: (id: string) => string | undefined
}

export function BreakdownSection({
  title,
  caption,
  loading,
  query,
  filter,
  sortName,
  nameless,
  colorOf,
}: BreakdownSectionProps) {
  const { filters, changeParams, today } = useReportFilters()
  const { data } = query
  const { items, sort, showSort, sortOf } = useSortedItems(data?.current.items, sortName)
  const titleId = useId()
  const comparable = comparableOf(filters, today)
  const before = new Map(data?.previous?.items.map((item) => [item.id, item]))

  // A click in one table loads the other one again. It keeps its height
  // meanwhile, so the clicked row stays where it is.
  const content = useRef<HTMLDivElement>(null)
  const height = useRef(0)
  useLayoutEffect(() => {
    const box = content.current
    if (box === null) return
    if (query.isPending) {
      if (height.current > 0) box.style.minHeight = `${String(height.current)}px`
    } else {
      box.style.minHeight = ''
      height.current = box.offsetHeight
    }
  })

  const columns: Column<BreakdownItem>[] = [
    {
      header: t('reference.name'),
      sort: sortOf('name'),
      cell: ({ id, name }) =>
        colorOf === undefined || id === null || name === null ? (
          (name ?? nameless)
        ) : (
          <SourceName name={name} color={colorOf(id)} />
        ),
    },
    ...figures.map((figure) => {
      const highest = Math.max(0, ...items.map((item) => item[figure.id] ?? 0))
      return {
        header: figure.header,
        numeric: true,
        sort: sortOf(figure.id),
        cell: (item: BreakdownItem) => (
          <FigureCell
            figure={figure}
            item={item}
            before={before.get(item.id)}
            highest={highest}
            comparable={comparable}
          />
        ),
      }
    }),
  ]

  return (
    <Card aria-labelledby={titleId}>
      <h2 id={titleId} className="text-title">
        {title}
      </h2>
      <div
        ref={content}
        // The first time about as high as four rows, which are cards on phones.
        className={`flex flex-col items-start gap-4 *:w-full ${data === undefined && query.errorUpdateCount === 0 ? 'min-h-64 max-sm:min-h-250' : ''}`}
      >
        {data === undefined ? (
          <QueryFallback query={query} loading={loading} />
        ) : items.length === 0 ? (
          <NoLeads />
        ) : (
          <>
            {/* On phones the rows are cards, without headers to click. */}
            <div className="sm:hidden">
              <SelectField
                label={t('comparison.sort')}
                options={sortOptions}
                value={sort}
                onChange={({ target }) => {
                  showSort(target.value)
                }}
              />
            </div>
            <Table
              caption={caption}
              columns={columns}
              rows={items}
              rowKey={({ id }) => id ?? 'none'}
              pick={{
                isPicked: ({ id }) => id !== null && id === filters[filter],
                // Leads without a partner cannot be asked for on their own.
                canPick: ({ id }) => id !== null,
                onPick: ({ id }) => {
                  const next = id === null || id === filters[filter] ? '' : id
                  changeParams((current) => withFilter(current, filter, next))
                },
              }}
            />
          </>
        )}
      </div>
    </Card>
  )
}
