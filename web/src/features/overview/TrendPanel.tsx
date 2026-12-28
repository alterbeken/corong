import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { EmptyState } from '../../components/EmptyState'
import { lineChartCode } from '../../components/lineChartCode'
import type { Point } from '../../components/LineChart'
import { QueryFallback } from '../../components/QueryFallback'
import { SelectField } from '../../components/SelectField'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { formatDays, formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { useNearScreen } from '../../lib/useNearScreen'
import { withFilter } from '../leads/filters'
import { comparableOf, granularityOf } from '../reports/filters'
import { axisOf, formats, kinds, metrics, readMetric, type Metric } from '../reports/metrics'
import { overviewQuery, timeseriesQuery, type TimeseriesReport } from '../reports/queries'
import { pointsOf } from '../reports/series'
import { useReportFilters } from '../reports/useReportFilters'

function tableColumns(
  metric: Metric,
  granularity: 'day' | 'month',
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
  const write = (value: number | null) => {
    if (value === null) return '\u2013'
    return kind === 'rupiah' ? formatNumber(value) : formats[kind](value)
  }
  const unit = kind === 'rupiah' ? ' (Rp)' : ''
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

// A day that has just begun has next to nothing yet. Of a single one there is no line anyway.
const isOpen = ({ current }: TimeseriesReport, today: string) =>
  current.to >= today && current.buckets.length > 1

// Whether there is something yet on the day that is not over.
const hasBegun = ({ current }: TimeseriesReport, metric: Metric) => {
  const value = current.buckets.at(-1)?.value ?? null
  return value !== null && (kinds[metric] === 'rate' || value > 0)
}

// A rate of 0% is an answer. No leads and no revenue are not worth a chart, and neither is
// what came in only today, because that is not drawn.
const nothing = (report: TimeseriesReport, metric: Metric, today: string) => {
  const { current, previous } = report
  const sum = kinds[metric] === 'count' || kinds[metric] === 'rupiah'
  const drawn = isOpen(report, today) ? current.buckets.slice(0, -1) : current.buckets
  return [...drawn, ...(previous?.buckets ?? [])].every(
    ({ value }) => value === null || (sum && value === 0),
  )
}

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
  // Leads are won later than the day they are shown on, which is the one they came in on.
  const perTime =
    metric === 'leads'
      ? ({ day: 'trend.perDay', month: 'trend.perMonth' } as const)
      : ({ day: 'trend.perDayIn', month: 'trend.perMonthIn' } as const)
  const title = t(perTime[granularity], { metric: name })

  const openNote = (report: TimeseriesReport) => {
    const value = report.current.buckets.at(-1)?.value ?? null
    if (!isOpen(report, today) || value === null) return null
    const text = granularity === 'day' ? 'trend.todayOpen' : 'trend.monthOpen'
    return (
      <p className="max-w-prose text-label text-redup">
        {t(text, { value: formats[kind](value) })}
      </p>
    )
  }

  const chart = (report: TimeseriesReport) => {
    // Nothing is loading yet, so nothing says so either.
    // As high as the chart will be, so what is below it stays where it is.
    if (!near) return <div className="min-h-72" />
    if (code.data === undefined) {
      return (
        <div className="min-h-72">
          <QueryFallback query={code} loading={t('chart.loading')} />
        </div>
      )
    }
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
          unfinished={isOpen(report, today)}
          axis={axisOf(kind)}
          format={formats[kind]}
        />
        {openNote(report)}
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
          nothing(report, metric, today) ? (
            <EmptyState title={t('trend.empty')}>
              {report.first_lead_at !== null &&
                // Today is only the reason if there is something today.
                (hasBegun(report, metric) ? openNote(report) : <p>{t('trend.emptyAdvice')}</p>)}
            </EmptyState>
          ) : undefined
        }
        chart={chart}
        table={(report) => (
          <Table
            caption={title}
            columns={tableColumns(metric, granularity, report.previous !== undefined)}
            rows={pointsOf(report, granularity)}
            rowKey={({ title: day, previousTitle }) => day + previousTitle}
            narrow="table"
          />
        )}
      />
    </div>
  )
}
