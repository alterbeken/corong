import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import {
  formatDays,
  formatNumber,
  formatPercent,
  formatShortDay,
  formatShortDays,
} from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { lastDays, type Period } from '../reports/filters'
import { NoLeads } from '../reports/NoLeads'
import { cohortsQuery, type Cohort } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { CohortFigures } from './CohortFigures'
import { CohortGrid } from './CohortGrid'
import { leadsIn, matured, spans, wonWithin } from './weeks'

// The year only when the period has two of them.
const labelIn =
  ({ from, to }: Period) =>
  ({ start, end }: Cohort) =>
    (from.slice(0, 4) === to.slice(0, 4) ? formatShortDays : formatDays)(start, end)

const columnsIn = (period: Period): Column<Cohort>[] => [
  { header: t('cohorts.week'), cell: labelIn(period) },
  { header: t('leads.title'), numeric: true, cell: ({ leads }) => formatNumber(leads) },
  ...spans.map((days): Column<Cohort> => ({
    header: t('cohorts.wonWithin', { days }),
    numeric: true,
    cell: (week) => {
      const won = wonWithin(week, days)
      if (won.state === 'none') return '\u2013'
      if (won.state === 'young') return t('cohorts.ready', { day: formatShortDay(won.ready) })
      return `${formatNumber(won.count)} (${formatPercent(won.share)})`
    },
  })),
]

export function CohortsPage({ api }: { api: Api }) {
  usePageTitle(t('cohorts.title'))
  const { filters, today } = useReportFilters()
  const query = useQuery(cohortsQuery(api, filters))
  const { data } = query
  // A longer period only helps when it is not that long already.
  const tooShort =
    data !== undefined &&
    matured(data.current.cohorts, 30).weeks === 0 &&
    filters.from > lastDays(90, today).from
  const note = (
    <p className="max-w-prose text-label text-karbon">
      {t('cohorts.note')} {tooShort && t('cohorts.longer')}
    </p>
  )

  return (
    <>
      <h1 className="text-total font-bold">{t('cohorts.title')}</h1>
      <ReportFilterBar api={api} />
      {data === undefined
        ? // About as high as the figures, so the chart does not move when they arrive.
          query.errorUpdateCount === 0 && (
            <p className="min-h-50 md:min-h-28.5">{t('overview.loading')}</p>
          )
        : leadsIn(data.current.cohorts) > 0 && (
            <section aria-label={t('overview.figures')}>
              <CohortFigures report={data} />
            </section>
          )}
      <ChartPanel
        title={t('cohorts.caption')}
        query={query}
        loading={t('cohorts.loading')}
        empty={({ current }) => (leadsIn(current.cohorts) === 0 ? <NoLeads /> : undefined)}
        chart={({ current }) => (
          <>
            <CohortGrid weeks={current.cohorts} weekLabel={labelIn(current)} />
            {note}
          </>
        )}
        table={({ current }) => (
          <>
            <Table
              caption={t('cohorts.tableCaption')}
              columns={columnsIn(current)}
              rows={current.cohorts}
              rowKey={({ start }) => start}
            />
            {note}
          </>
        )}
      />
    </>
  )
}
