import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { PageHeader } from '../../components/PageHeader'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { FunnelBars } from '../reports/FunnelBars'
import { stageLabel, type FunnelStage } from '../reports/funnelSteps'
import { NoLeads } from '../reports/NoLeads'
import { funnelQuery } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'

interface Row {
  now: FunnelStage
  before: FunnelStage | undefined
}

const share = (ratio: number | null | undefined) =>
  ratio === null || ratio === undefined ? '\u2013' : formatPercent(ratio)

const columns: Column<Row>[] = [
  { header: t('funnel.stage'), cell: ({ now }) => stageLabel(now.stage) },
  { header: t('funnel.reached'), numeric: true, cell: ({ now }) => formatNumber(now.reached) },
  { header: t('funnel.fromPrevious'), numeric: true, cell: ({ now }) => share(now.from_previous) },
  { header: t('funnel.fromAll'), numeric: true, cell: ({ now }) => share(now.from_first) },
  { header: t('funnel.lostHere'), numeric: true, cell: ({ now }) => formatNumber(now.lost_here) },
  { header: t('funnel.openHere'), numeric: true, cell: ({ now }) => formatNumber(now.open_here) },
  {
    header: t('funnel.reachedBefore'),
    numeric: true,
    cell: ({ before }) => (before === undefined ? '\u2013' : formatNumber(before.reached)),
  },
  {
    header: t('funnel.fromPreviousBefore'),
    numeric: true,
    cell: ({ before }) => share(before?.from_previous),
  },
]

export function FunnelPage({ api }: { api: Api }) {
  usePageTitle(t('funnel.title'))
  const { filters } = useReportFilters()
  const query = useQuery(funnelQuery(api, filters))

  return (
    <>
      <PageHeader title={t('funnel.title')} about={t('funnel.about')} />
      <ReportFilterBar api={api} />
      <ChartPanel
        title={t('funnel.caption')}
        query={query}
        loading={t('funnel.loading')}
        empty={({ current }) => (current.stages[0]?.reached === 0 ? <NoLeads /> : undefined)}
        chart={({ current, previous }) => <FunnelBars current={current} previous={previous} />}
        table={({ current, previous }) => {
          const rows = current.stages.map((now, index) => ({
            now,
            before: previous?.stages[index],
          }))
          return (
            <Table
              caption={t('funnel.tableCaption')}
              columns={columns}
              rows={rows.slice(0, -1)}
              rowKey={({ now }) => now.stage}
              result={rows.at(-1)}
            />
          )
        }}
      />
    </>
  )
}
