import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { comparableOf, type ReportFilters } from '../reports/filters'
import { groupOf, stageLabel, type FunnelStage } from '../reports/funnelSteps'
import { HeldUp, OpenCount } from '../reports/HeldUp'
import { NoLeads } from '../reports/NoLeads'
import { funnelQuery, type FunnelReport } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'
import { LostReasons } from './LostReasons'

interface Row {
  now: FunnelStage
  before: FunnelStage | undefined
}

const share = (ratio: number | null | undefined) =>
  ratio === null || ratio === undefined ? '\u2013' : formatPercent(ratio)

const columnsFor = (filters: ReportFilters, today: string): Column<Row>[] => [
  { header: t('funnel.stage'), cell: ({ now }) => stageLabel(now.stage) },
  { header: t('funnel.reached'), numeric: true, cell: ({ now }) => formatNumber(now.reached) },
  { header: t('funnel.fromPrevious'), numeric: true, cell: ({ now }) => share(now.from_previous) },
  { header: t('funnel.fromAll'), numeric: true, cell: ({ now }) => share(now.from_first) },
  { header: t('funnel.lostHere'), numeric: true, cell: ({ now }) => formatNumber(now.lost_here) },
  {
    header: t('funnel.openHere'),
    numeric: true,
    cell: ({ now: { stage, open_here: open } }) =>
      stage === 'won' ? (
        formatNumber(open)
      ) : (
        <OpenCount count={open} stage={stage} filters={filters} today={today} />
      ),
  },
]

const columnsBefore: Column<Row>[] = [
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

export function HeldUpPanel({ api }: { api: Api }) {
  const { filters, today } = useReportFilters()
  const query = useQuery(funnelQuery(api, filters))
  const columns = columnsFor(filters, today)

  const table = ({ current, previous }: FunnelReport) => {
    const rows = current.stages.map((now, index) => ({ now, before: previous?.stages[index] }))
    // How far leads got depends on their age, like the win rate.
    const compared =
      previous !== undefined &&
      groupOf(previous).leads > 0 &&
      !comparableOf(filters, today, groupOf(current)).young
    return (
      <Table
        caption={t('funnel.tableCaption')}
        columns={compared ? [...columns, ...columnsBefore] : columns}
        rows={rows.slice(0, -1)}
        rowKey={({ now }) => now.stage}
        result={rows.at(-1)}
      />
    )
  }

  return (
    <ChartPanel
      title={t('funnel.caption')}
      tall
      query={query}
      loading={t('funnel.loading')}
      empty={(report) =>
        groupOf(report.current).leads === 0 ? <NoLeads report={report} /> : undefined
      }
      chart={({ current }) => <HeldUp funnel={current} filters={filters} today={today} />}
      table={table}
      footer={({ current }) => current.lost > 0 && <LostReasons api={api} />}
    />
  )
}
