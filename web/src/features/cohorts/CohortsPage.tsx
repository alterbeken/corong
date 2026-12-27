import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { KpiLoading } from '../../components/Kpi'
import { PageHeader } from '../../components/PageHeader'
import { Table, type Column } from '../../components/Table'
import { TextLink } from '../../components/TextLink'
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
import { CountingNotes } from '../reports/CountingNotes'
import { reportSearch, type Period } from '../reports/filters'
import { NoLeads } from '../reports/NoLeads'
import { PageSentence } from '../reports/PageSentence'
import { cohortsQuery, type Cohort } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { CohortFigures } from './CohortFigures'
import { CohortGrid } from './CohortGrid'
import { countingNotes } from './countingNotes'
import { leadsIn, spans, wonWithin } from './weeks'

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
  const { filters, params } = useReportFilters()
  const query = useQuery(cohortsQuery(api, filters))
  const { data } = query
  const weeks = data?.current.cohorts ?? []
  const someYoung = weeks.some((week) =>
    spans.some((days) => wonWithin(week, days).state === 'young'),
  )

  return (
    <>
      <PageHeader title={t('cohorts.title')}>
        <TextLink to={{ pathname: '/', search: reportSearch(params.toString()) }}>
          {t('cohorts.back')}
        </TextLink>
      </PageHeader>
      <ReportFilterBar api={api}>
        {someYoung && <PageSentence>{t('cohorts.young')}</PageSentence>}
      </ReportFilterBar>
      {data === undefined
        ? // About as high as the figures, so the chart does not move when they arrive.
          query.errorUpdateCount === 0 && <KpiLoading />
        : leadsIn(weeks) > 0 && (
            <section aria-label={t('overview.figures')}>
              <CohortFigures report={data} />
            </section>
          )}
      <ChartPanel
        title={t('cohorts.caption')}
        query={query}
        loading={t('cohorts.loading')}
        empty={(report) =>
          leadsIn(report.current.cohorts) === 0 ? <NoLeads report={report} /> : undefined
        }
        chart={({ current }) => <CohortGrid weeks={current.cohorts} weekLabel={labelIn(current)} />}
        table={({ current }) => (
          <Table
            caption={t('cohorts.tableCaption')}
            columns={columnsIn(current)}
            rows={current.cohorts}
            rowKey={({ start }) => start}
          />
        )}
      />
      {data !== undefined && leadsIn(weeks) > 0 && (
        <CountingNotes notes={countingNotes(filters, data)} />
      )}
    </>
  )
}
