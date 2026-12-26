import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { EmptyState } from '../../components/EmptyState'
import { lineChartCode } from '../../components/lineChartCode'
import type { Point } from '../../components/LineChart'
import { QueryFallback } from '../../components/QueryFallback'
import { SelectField } from '../../components/SelectField'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { formatDays, formatDecimal, formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { useNearScreen } from '../../lib/useNearScreen'
import { withFilter } from '../leads/filters'
import { comparableOf, granularityOf, isYoung } from '../reports/filters'
import { lostUncontacted } from '../reports/funnelSteps'
import { axisOf, formats, kinds, metrics, readMetric, type Metric } from '../reports/metrics'
import {
  funnelQuery,
  overviewQuery,
  timeseriesQuery,
  type TimeseriesReport,
} from '../reports/queries'
import { pointsOf } from '../reports/series'
import { useReportFilters } from '../reports/useReportFilters'

function tableColumns(
  metric: Metric,
  granularity: 'day' | 'month',
  highest: number,
  compared: boolean,
): Column<Point>[] {
  // The year of a day is in the period above. A month that is cut short needs
  // its dates.
  const when = (day: string, title: string) =>
    granularity === 'day' ? (
      <span className="whitespace-nowrap">{day || '\u2013'}</span>
    ) : (
      title || '\u2013'
    )
  const kind = kinds[metric]
  const axis = axisOf(kind, highest)
  const write = (value: number | null) => {
    if (value === null) return '\u2013'
    if (kind === 'rupiah') return formatNumber(value)
    return kind === 'wait' ? formatDecimal(value / axis.unit) : formats[kind](value)
  }
  const unitName = kind === 'rupiah' ? 'Rp' : axis.name
  const unit = unitName === undefined ? '' : ` (${unitName})`
  const columns: Column<Point>[] = [
    { header: t('trend.day'), cell: ({ label, title }) => when(label, title) },
    { header: t('trend.current') + unit, numeric: true, cell: ({ value }) => write(value) },
  ]
  if (!compared) return columns
  return [
    ...columns,
    {
      header: t('trend.previousDay'),
      cell: ({ previousLabel, previousTitle }) => when(previousLabel, previousTitle),
    },
    { header: t('trend.previous') + unit, numeric: true, cell: ({ previous }) => write(previous) },
  ]
}

const highestOf = (points: Point[]) =>
  Math.max(...points.flatMap(({ value, previous }) => [value ?? 0, previous ?? 0]))

// A rate of 0% is an answer. No leads and no revenue are not worth a chart.
const nothing = ({ current, previous }: TimeseriesReport, metric: Metric) => {
  const sum = kinds[metric] === 'count' || kinds[metric] === 'rupiah'
  return [...current.buckets, ...(previous?.buckets ?? [])].every(
    ({ value }) => value === null || (sum && value === 0),
  )
}

// What the numbers are made of, for the two where that is easily taken for something else.
function Basis({ api, metric }: { api: Api; metric: Metric }) {
  const { filters } = useReportFilters()
  const median = metric === 'median_seconds_to_contact'
  // The page has asked for both already, for what is above.
  const { data } = useQuery({ ...overviewQuery(api, filters), enabled: median })
  const funnel = useQuery({ ...funnelQuery(api, filters), enabled: median })
  let text
  if (metric === 'revenue_idr') text = t('trend.revenueBasis')
  if (median && data !== undefined) {
    const { leads, contacted } = data.current
    const lost = lostUncontacted(funnel.data?.current)
    text = t(lost === 0 ? 'trend.medianBasis' : 'trend.medianBasisLost', {
      contacted: formatNumber(contacted),
      missing: formatNumber(leads - contacted),
      lost: formatNumber(lost),
    })
  }
  if (text === undefined) return null
  return <p className="max-w-prose text-label text-redup">{text}</p>
}

// Leads that have just come in had no time to get that far, so their days and months are
// low for another reason than that they are not over.
const recent = {
  contacted_rate: 'trend.recent.contacted_rate',
  qualified_rate: 'trend.recent.qualified_rate',
  win_rate: 'trend.recent.win_rate',
  revenue_idr: 'trend.recent.revenue_idr',
} as const

export function TrendPanel({ api }: { api: Api }) {
  const { filters, params, changeParams, today } = useReportFilters()
  const metric = readMetric(params)
  const granularity = granularityOf(filters)
  const kind = kinds[metric]
  // The page has asked for it already.
  const { data: overview } = useQuery(overviewQuery(api, filters))
  // A line of the previous period would invite a comparison that cannot be made yet.
  const early =
    comparableOf(filters, today, overview?.current).young && (kind === 'rate' || kind === 'rupiah')
  const query = useQuery({
    ...timeseriesQuery(api, filters, metric),
    select: (report) => (early ? { ...report, previous: undefined } : report),
  })
  // On a phone the chart is far below the figures, and its code blocks the browser
  // for longer than the rest of the page together.
  const { near, ref } = useNearScreen()
  // Asked for here and not where it is drawn, so it loads next to the numbers.
  const code = useQuery({ ...lineChartCode, enabled: near })
  const name = t(`metric.${metric}`)
  const title = t(granularity === 'day' ? 'trend.perDay' : 'trend.perMonth', { metric: name })

  const notes = (
    <>
      <Basis api={api} metric={metric} />
      {isYoung(filters, today) && metric in recent && (
        <p className="max-w-prose text-label text-redup">
          {t(recent[metric as keyof typeof recent])}
        </p>
      )}
    </>
  )
  // What a day or month that is not complete does to a sum. A rate is not lower for it.
  const cutShort =
    kind === 'rate'
      ? undefined
      : granularity === 'month'
        ? t('trend.partMonths')
        : filters.to === today && kind !== 'rupiah'
          ? t('trend.partDay')
          : undefined

  const chart = (report: TimeseriesReport) => {
    // Nothing is loading yet, so nothing says so either.
    if (!near) return null
    if (code.data === undefined) return <QueryFallback query={code} loading={t('chart.loading')} />
    const { LineChart } = code.data
    const { current, previous } = report
    const points = pointsOf(report, granularity)
    return (
      <>
        <LineChart
          title={title}
          points={points}
          current={formatDays(current.from, current.to)}
          previous={previous && formatDays(previous.from, previous.to)}
          axis={axisOf(kind, highestOf(points))}
          format={formats[kind]}
        />
        {notes}
        {early && <p className="text-label text-redup">{t('trend.early')}</p>}
        {cutShort !== undefined && <p className="text-label text-redup">{cutShort}</p>}
      </>
    )
  }

  return (
    <div ref={ref} className="min-w-0">
      <ChartPanel
        title={title}
        controls={
          <div className="w-72 max-w-full">
            <SelectField
              label={t('trend.metric')}
              options={metrics.map((one) => ({ value: one, label: t(`metric.${one}`) }))}
              value={metric}
              onChange={({ target }) => {
                const chosen = target.value === 'leads' ? '' : target.value
                changeParams((current) => withFilter(current, 'metric', chosen))
              }}
            />
          </div>
        }
        query={query}
        loading={t('trend.loading')}
        empty={(report) =>
          nothing(report, metric) ? (
            <EmptyState title={t('trend.empty')}>
              <p>{t('trend.emptyAdvice')}</p>
            </EmptyState>
          ) : undefined
        }
        chart={chart}
        table={(report) => {
          const points = pointsOf(report, granularity)
          return (
            <>
              <Table
                caption={title}
                columns={tableColumns(metric, granularity, highestOf(points), !early)}
                rows={points}
                rowKey={({ title: day, previousTitle }) => day + previousTitle}
                narrow="table"
              />
              {notes}
            </>
          )
        }}
      />
    </div>
  )
}
