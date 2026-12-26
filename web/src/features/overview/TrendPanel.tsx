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
import { granularityOf, isYoung } from '../reports/filters'
import { axisOf, formats, kinds, metrics, readMetric, type Metric } from '../reports/metrics'
import { overviewQuery, timeseriesQuery, type TimeseriesReport } from '../reports/queries'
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
  // The page has asked for it already, for the figures above.
  const { data } = useQuery({ ...overviewQuery(api, filters), enabled: median })
  let text
  if (metric === 'revenue_idr') text = t('trend.revenueBasis')
  if (median && data !== undefined) {
    const { leads, contacted } = data.current
    text = t('trend.medianBasis', {
      contacted: formatNumber(contacted),
      missing: formatNumber(leads - contacted),
    })
  }
  if (text === undefined) return null
  return <p className="max-w-prose text-label text-redup">{text}</p>
}

export function TrendPanel({ api }: { api: Api }) {
  const { filters, params, changeParams, today } = useReportFilters()
  const metric = readMetric(params)
  const granularity = granularityOf(filters)
  // A line of the previous period would invite a comparison that cannot be made yet.
  const early = isYoung(filters, today) && ['rate', 'rupiah'].includes(kinds[metric])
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
          axis={axisOf(kinds[metric], highestOf(points))}
          format={formats[kinds[metric]]}
        />
        <Basis api={api} metric={metric} />
        {early && <p className="text-label text-redup">{t('trend.early')}</p>}
        {granularity === 'month' ? (
          <p className="text-label text-redup">{t('trend.partMonths')}</p>
        ) : (
          filters.to === today && <p className="text-label text-redup">{t('trend.partDay')}</p>
        )}
      </>
    )
  }

  return (
    <div ref={ref} className="min-w-0">
      <ChartPanel
        title={title}
        controls={
          <div className="w-60">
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
              <Basis api={api} metric={metric} />
            </>
          )
        }}
      />
    </div>
  )
}
