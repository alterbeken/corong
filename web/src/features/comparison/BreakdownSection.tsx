import type { UseQueryResult } from '@tanstack/react-query'
import { useId, useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Change } from '../../components/Change'
import { QueryFallback } from '../../components/QueryFallback'
import { SelectField } from '../../components/SelectField'
import { Table, type Column } from '../../components/Table'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { furthest, mostlyOpen } from '../insights/rules'
import { StandsOut } from '../insights/StandsOut'
import { withFilter } from '../leads/filters'
import { SourceName } from '../reference/SourceName'
import { comparableOf } from '../reports/filters'
import { compare, formats, type Comparable, type Kind } from '../reports/metrics'
import { NoLeads } from '../reports/NoLeads'
import type { BreakdownItem, BreakdownReport } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'
import { hasRate, type SortableId } from './sorting'
import { useSortedItems } from './useSortedItems'

interface Figure {
  id: Exclude<SortableId, 'name'>
  header: string
  kind: Kind
}

const figures: Figure[] = [
  { id: 'leads', header: t('leads.title'), kind: 'count' },
  { id: 'win_rate', header: t('metric.win_rate'), kind: 'rate' },
  { id: 'revenue_idr', header: t('comparison.revenue'), kind: 'rupiah' },
  {
    id: 'median_seconds_to_contact',
    header: t('metric.median_seconds_to_contact'),
    kind: 'wait',
  },
]

const sortOptionsFor = (columns: { id: SortableId; header: string }[]) =>
  columns.flatMap(({ id, header: column }) =>
    id === 'name'
      ? [
          { value: id, label: t('comparison.fromA', { column }) },
          { value: `-${id}`, label: t('comparison.fromZ', { column }) },
        ]
      : [
          { value: `-${id}`, label: t('comparison.highest', { column }) },
          { value: id, label: t('comparison.lowest', { column }) },
        ],
  )

interface CellProps {
  figure: Figure
  item: BreakdownItem
  // Whether there is a previous period at all.
  compared: boolean
  // Undefined if it had no leads in the previous period.
  before: BreakdownItem | undefined
  comparable: Comparable
}

const contactedShare = ({ contacted, leads }: BreakdownItem) =>
  leads === 0 ? null : contacted / leads

// The line below a number about the previous period.
function ChangeLine({ figure: { id, kind }, item, compared, before, comparable }: CellProps) {
  const value = item[id]
  if (!compared) return null
  // Without any leads before, saying so once per row is enough.
  if (before === undefined) {
    if (id !== 'leads') return null
    return <p>{t('kpi.before', { value: formatNumber(0) })}</p>
  }
  // One won lead more or less would change both of a few by a lot.
  const isOfWon = id === 'win_rate' || id === 'revenue_idr'
  if (isOfWon && !(hasRate(item) && hasRate(before))) return null
  const result = compare(kind, value, before[id], {
    ...comparable,
    contacted: { now: contactedShare(item), before: contactedShare(before) },
  })
  if (typeof result === 'object') {
    return (
      <p>
        <Change value={result.text} direction={result.direction} />
      </p>
    )
  }
  if (result === 'uncountable') {
    return <p>{t('kpi.before', { value: writeShort(kind, before[id] ?? 0) })}</p>
  }
  if (result === 'alike') return <p>{t('kpi.alike')}</p>
  if (result === 'nothing' && value !== null) return <p>{t('kpi.nothingBefore')}</p>
  // Too early to compare is said once, below the period.
  return null
}

// The unit of revenue is in the header.
const writeShort = (kind: Kind, value: number) =>
  kind === 'rupiah' ? formatNumber(value) : formats[kind](value)

function FigureCell(props: CellProps) {
  const { figure, item } = props
  const value = item[figure.id]
  // Below 1280px the lines under a number wrap, or all columns would not fit.
  return (
    <div>
      {value === null ? '\u2013' : writeShort(figure.kind, value)}
      <div className="text-label sm:max-xl:whitespace-normal">
        {/* Who was never contacted has no time, so a short one can hide them. */}
        {figure.id === 'median_seconds_to_contact' && (
          <p className="text-redup">
            {t('comparison.contacted', {
              contacted: formatNumber(item.contacted),
              leads: formatNumber(item.leads),
            })}
          </p>
        )}
        <ChangeLine {...props} />
        {/* Otherwise a source looks as if it brought in less than it did. */}
        {figure.id === 'revenue_idr' && item.won_without_value > 0 && (
          <p className="ml-auto max-w-40 whitespace-normal text-redup max-sm:max-w-none">
            {t('comparison.withoutValue', { count: formatNumber(item.won_without_value) })}
          </p>
        )}
      </div>
    </div>
  )
}

interface WinRateCellProps extends CellProps {
  // Of the bars.
  highest: number
  // Without it the bars have the accent.
  color: string | undefined
}

function WinRateCell({ highest, color, ...props }: WinRateCellProps) {
  const { item } = props
  const rate = item.win_rate ?? 0
  const counts = t('kpi.of', { part: formatNumber(item.won), whole: formatNumber(item.leads) })
  if (!hasRate(item)) return <>{counts}</>
  return (
    <div>
      <div className="flex items-center justify-end gap-3">
        {/* The button of the row has to fit too, and the number says the same. */}
        <span
          aria-hidden="true"
          className="block h-2.5 w-20 sm:max-xl:w-14 sm:max-md:hidden xl:w-28"
        >
          <span
            className="block h-full rounded-titik bg-aksen"
            style={{
              width: `${String(highest === 0 ? 0 : (rate / highest) * 100)}%`,
              backgroundColor: color,
            }}
          />
        </span>
        <span className="min-w-13">{formatPercent(rate)}</span>
      </div>
      <div className="text-label sm:max-xl:whitespace-normal">
        <p className="text-redup">{counts}</p>
        <ChangeLine {...props} />
        {mostlyOpen(item) && <p className="text-redup">{t('sources.mostlyOpen')}</p>}
      </div>
    </div>
  )
}

interface BreakdownSectionProps {
  title: string
  loading: string
  query: UseQueryResult<BreakdownReport>
  about: 'source' | 'partner'
  // The name of the row without an ID.
  nameless: string
  // Only sources have colors.
  colorOf?: (id: string) => string | undefined
}

export function BreakdownSection({
  title,
  loading,
  query,
  about,
  nameless,
  colorOf,
}: BreakdownSectionProps) {
  const { filters, changeParams, today } = useReportFilters()
  const { data } = query
  const filter = `${about}_id` as const
  // People answer, and not a source.
  const shown = figures.filter(
    ({ id }) => about === 'partner' || id !== 'median_seconds_to_contact',
  )
  const sorts = [{ id: 'name' as const, header: t('reference.name') }, ...shown]
  const { items, sort, showSort, sortOf } = useSortedItems(
    data?.current.items,
    `sort_${about}`,
    sorts.map(({ id }) => id),
  )
  const titleId = useId()
  const compared = data?.previous !== undefined
  const before = new Map(data?.previous?.items.map((item) => [item.id, item]))
  const highest = Math.max(0, ...items.filter(hasRate).map(({ win_rate: rate }) => rate ?? 0))
  const isPicked = ({ id }: BreakdownItem) => id !== null && id === filters[filter]

  // A filter in one table loads the other one again. It keeps its height
  // meanwhile, so the button that was clicked stays where it is.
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
          <span className="sm:block sm:min-w-32">
            <SourceName name={name} color={colorOf(id)} />
          </span>
        ),
    },
    ...shown.map((figure) => ({
      header: figure.header,
      numeric: true,
      sort: sortOf(figure.id),
      cell: (item: BreakdownItem) => {
        const props = {
          figure,
          item,
          compared,
          before: before.get(item.id),
          // By the row: one source can be mostly open while the others are not.
          comparable: comparableOf(filters, today, item),
        }
        if (figure.id !== 'win_rate') return <FigureCell {...props} />
        const color = item.id === null ? undefined : colorOf?.(item.id)
        return <WinRateCell {...props} highest={highest} color={color} />
      },
    })),
    {
      header: t('comparison.filter'),
      action: true,
      // Leads without a partner cannot be asked for on their own.
      cell: (item) =>
        item.id === null ? null : (
          <Button
            variant={isPicked(item) ? 'primary' : 'secondary'}
            onClick={() => {
              const next = isPicked(item) ? '' : (item.id ?? '')
              changeParams((current) => withFilter(current, filter, next))
            }}
          >
            <span className="inline-block whitespace-nowrap max-sm:min-w-22 xl:min-w-22">
              {t(isPicked(item) ? 'comparison.unpick' : 'comparison.pick')}
            </span>{' '}
            <span className="sr-only">{item.name ?? nameless}</span>
          </Button>
        ),
    },
  ]

  return (
    <Card aria-labelledby={titleId}>
      <h2 id={titleId} className="text-title">
        {title}
      </h2>
      <div
        ref={content}
        // The first time about as high as four rows, which are cards on phones.
        className={`flex flex-col items-start gap-4 *:w-full ${data === undefined && query.errorUpdateCount === 0 ? 'min-h-96 max-sm:min-h-250' : ''}`}
      >
        {data === undefined ? (
          <QueryFallback query={query} loading={loading} />
        ) : items.length === 0 ? (
          <NoLeads />
        ) : (
          <>
            {furthest(about, items).map((insight) => (
              <StandsOut key={insight.about} insight={insight} />
            ))}
            {/* On phones the rows are cards, without headers to click. */}
            <div className="sm:hidden">
              <SelectField
                label={t('comparison.sort')}
                options={sortOptionsFor(sorts)}
                value={sort}
                onChange={({ target }) => {
                  showSort(target.value)
                }}
              />
            </div>
            <Table
              caption={t(compared ? 'comparison.caption' : 'comparison.captionAlone', {
                what: t(`comparison.${about}`),
              })}
              columns={columns}
              rows={items}
              rowKey={({ id }) => id ?? 'none'}
              isMarked={isPicked}
            />
          </>
        )}
      </div>
    </Card>
  )
}
