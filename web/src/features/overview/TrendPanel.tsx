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
import { withFilter } from '../leads/filters'
import { granularityOf } from '../reports/filters'
import { axisOf, formats, kinds, metrics, readMetric, type Metric } from '../reports/metrics'
import { timeseriesQuery, type TimeseriesReport } from '../reports/queries'
import { pointsOf } from '../reports/series'
import { useReportFilters } from '../reports/useReportFilters'

function tableColumns(metric: Metric, granularity: 'day' | 'month'): Column<Point>[] {
  // The year of a day is in the period above. A month that is cut short needs
  // its dates.
  const when = (day: string, title: string) => (granularity === 'day' ? day : title) || '\u2013'
  const rupiah = kinds[metric] === 'rupiah'
  const write = (value: number | null) =>
    value === null ? '\u2013' : (rupiah ? formatNumber : formats[kinds[metric]])(value)
  const unit = rupiah ? ' (Rp)' : ''
  return [
    { header: t('trend.day'), cell: ({ label, title }) => when(label, title) },
    { header: t('trend.current') + unit, numeric: true, cell: ({ value }) => write(value) },
    {
      header: t('trend.previousDay'),
      cell: ({ previousLabel, previousTitle }) => when(previousLabel, previousTitle),
    },
    { header: t('trend.previous') + unit, numeric: true, cell: ({ previous }) => write(previous) },
  ]
}

const nothing = ({ current, previous }: TimeseriesReport) =>
  [...current.buckets, ...(previous?.buckets ?? [])].every(({ value }) => (value ?? 0) === 0)

export function TrendPanel({ api }: { api: Api }) {
  const { filters, params, setParams, today } = useReportFilters()
  const metric = readMetric(params)
  const granularity = granularityOf(filters)
  const query = useQuery(timeseriesQuery(api, filters, metric))
  // Asked for here and not where it is drawn, so it loads next to the numbers.
  const code = useQuery(lineChartCode)
  const name = t(`metric.${metric}`)
  const title = t(granularity === 'day' ? 'trend.perDay' : 'trend.perMonth', { metric: name })

  const chart = (report: TimeseriesReport) => {
    if (code.data === undefined) return <QueryFallback query={code} loading={t('chart.loading')} />
    const { LineChart } = code.data
    const { current, previous = current } = report
    const points = pointsOf(report, granularity)
    const highest = Math.max(...points.flatMap((point) => [point.value ?? 0, point.previous ?? 0]))
    return (
      <>
        <LineChart
          title={title}
          points={points}
          current={formatDays(current.from, current.to)}
          previous={formatDays(previous.from, previous.to)}
          axis={axisOf(kinds[metric], highest)}
          format={formats[kinds[metric]]}
        />
        {granularity === 'month' ? (
          <p className="text-label text-karbon">{t('trend.partMonths')}</p>
        ) : (
          filters.to === today && <p className="text-label text-karbon">{t('trend.partDay')}</p>
        )}
      </>
    )
  }

  return (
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
              setParams((current) => withFilter(current, 'metric', chosen), { replace: true })
            }}
          />
        </div>
      }
      query={query}
      loading={t('trend.loading')}
      empty={(report) =>
        nothing(report) ? (
          <EmptyState title={t('trend.empty')}>
            <p>{t('trend.emptyAdvice')}</p>
          </EmptyState>
        ) : undefined
      }
      chart={chart}
      table={(report) => (
        <Table
          caption={title}
          columns={tableColumns(metric, granularity)}
          rows={pointsOf(report, granularity)}
          rowKey={({ title: day, previousTitle }) => day + previousTitle}
          narrow="table"
        />
      )}
    />
  )
}
