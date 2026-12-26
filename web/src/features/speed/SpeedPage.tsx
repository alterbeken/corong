import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { KpiLoading } from '../../components/Kpi'
import { PageHeader } from '../../components/PageHeader'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { comparableOf } from '../reports/filters'
import { NoLeads } from '../reports/NoLeads'
import { responseTimeQuery } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { SpeedBars } from './SpeedBars'
import { SpeedFigures } from './SpeedFigures'
import { waitGroups, type WaitGroup } from './waits'

interface Row {
  now: WaitGroup
  before: WaitGroup | undefined
}

const ratio = (value: number | null | undefined) =>
  value === null || value === undefined ? '\u2013' : formatPercent(value)

const columns: Column<Row>[] = [
  { header: t('speed.wait'), cell: ({ now }) => now.label },
  { header: t('speed.leads'), numeric: true, cell: ({ now }) => formatNumber(now.leads) },
  { header: t('funnel.fromAll'), numeric: true, cell: ({ now }) => ratio(now.share) },
  { header: t('stage.won'), numeric: true, cell: ({ now }) => formatNumber(now.won) },
  {
    header: t('metric.win_rate'),
    numeric: true,
    cell: ({ now }) => (
      <div>
        {ratio(now.winRate)}
        {now.mostlyOpen && (
          <span className="block text-label whitespace-normal text-redup">
            {t('sources.mostlyOpen')}
          </span>
        )}
      </div>
    ),
  },
  {
    header: t('speed.leadsBefore'),
    numeric: true,
    cell: ({ before }) => (before === undefined ? '\u2013' : formatNumber(before.leads)),
  },
]

const winRateBefore: Column<Row> = {
  header: t('speed.winRateBefore'),
  numeric: true,
  cell: ({ before }) => ratio(before?.winRate),
}

export function SpeedPage({ api }: { api: Api }) {
  usePageTitle(t('speed.title'))
  const { filters, today } = useReportFilters()
  const query = useQuery(responseTimeQuery(api, filters))
  const { data } = query
  const comparable = comparableOf(filters, today)
  const { young } = comparable
  // Below the chart and the table: both show the win rates it is about.
  const note = (
    <p className="max-w-prose text-label text-redup">
      {t('speed.note')} {young && t('speed.early')}
    </p>
  )

  return (
    <>
      <PageHeader title={t('speed.title')} about={t('speed.about')} />
      <ReportFilterBar api={api} />
      {data === undefined
        ? // About as high as the figures, so the chart does not move when they arrive.
          query.errorUpdateCount === 0 && <KpiLoading />
        : data.current.leads > 0 && (
            <section aria-label={t('overview.figures')}>
              <SpeedFigures report={data} comparable={comparable} />
            </section>
          )}
      <ChartPanel
        title={t('speed.caption')}
        query={query}
        loading={t('speed.loading')}
        empty={({ current }) => (current.leads === 0 ? <NoLeads /> : undefined)}
        chart={({ current, previous }) => (
          <>
            <SpeedBars current={current} previous={previous} young={young} />
            {note}
          </>
        )}
        table={({ current, previous }) => {
          const before = previous === undefined ? [] : waitGroups(previous)
          return (
            <>
              <Table
                caption={t('speed.tableCaption')}
                columns={young ? columns : [...columns, winRateBefore]}
                rows={waitGroups(current).map((now, index) => ({ now, before: before[index] }))}
                rowKey={({ now }) => now.key}
              />
              {note}
            </>
          )
        }}
      />
    </>
  )
}
