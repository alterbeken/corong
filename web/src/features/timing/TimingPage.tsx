import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { KpiLoading } from '../../components/Kpi'
import { PageHeader } from '../../components/PageHeader'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { hourIn, todayIn } from '../../lib/calendar'
import { formatAverage, formatHour, formatNumber, formatWeekday } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { comparableOf } from '../reports/filters'
import { NoLeads } from '../reports/NoLeads'
import { heatmapQuery, type HeatmapReport } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { ArrivalGrid } from './ArrivalGrid'
import { arrivalsOf, hours, weekdays, type Arrivals, type Weekday } from './arrivals'
import { TimingFigures } from './TimingFigures'

interface Row {
  label: string
  onDay: (weekday: Weekday) => string
  all: string
  before: string
}

const columns: Column<Row>[] = [
  { header: t('timing.hour'), cell: ({ label }) => label },
  { header: t('timing.all'), numeric: true, cell: ({ all }) => all },
  ...weekdays.map((weekday) => ({
    header: formatWeekday(weekday, 'short'),
    numeric: true,
    cell: ({ onDay }: Row) => onDay(weekday),
  })),
  { header: t('timing.before'), numeric: true, cell: ({ before }) => before },
]

function tableRows(now: Arrivals, before: Arrivals | undefined): { rows: Row[]; result: Row } {
  const write = (value: number | undefined) =>
    value === undefined ? '\u2013' : formatNumber(value)
  // What has not been in the period has no leads to count.
  const ifThere = (weekday: Weekday, count: number, hour?: number) =>
    now.times(weekday, hour) === 0 ? '\u2013' : formatNumber(count)
  return {
    rows: [
      ...hours.map((hour) => ({
        label: formatHour(hour),
        onDay: (weekday: Weekday) => ifThere(weekday, now.at(weekday, hour), hour),
        all: formatNumber(now.inHour(hour)),
        before: write(before?.inHour(hour)),
      })),
      {
        label: t('timing.perDay'),
        onDay: (weekday) => {
          const average = now.perDay(weekday)
          return average === null ? '\u2013' : formatAverage(average)
        },
        all: '',
        before: '',
      },
    ],
    result: {
      label: t('timing.all'),
      onDay: (weekday) => ifThere(weekday, now.onDay(weekday)),
      all: formatNumber(now.total),
      before: write(before?.total),
    },
  }
}

const read = ({ timezone, current, previous }: HeatmapReport) => ({
  now: arrivalsOf(current, { day: todayIn(timezone), hour: hourIn(timezone) }),
  before: previous && arrivalsOf(previous),
})

export function TimingPage({ api }: { api: Api }) {
  usePageTitle(t('timing.title'))
  const { filters, today } = useReportFilters()
  const query = useQuery({ ...heatmapQuery(api, filters), select: read })
  const { data } = query
  const note = (about: 'timing.partNote' | 'timing.note') => (
    <p className="max-w-prose text-label text-redup">
      {data?.now.unfinished === true && `${t('timing.today')} `}
      {t(about)}
    </p>
  )

  return (
    <>
      <PageHeader title={t('timing.title')} about={t('timing.about')} />
      <ReportFilterBar api={api} />
      {data === undefined
        ? // About as high as the figures, so the chart does not move when they arrive.
          query.errorUpdateCount === 0 && <KpiLoading />
        : data.now.total > 0 && (
            <section aria-label={t('overview.figures')}>
              <TimingFigures
                now={data.now}
                before={data.before}
                comparable={comparableOf(filters, today)}
              />
            </section>
          )}
      <ChartPanel
        title={t('timing.caption')}
        query={query}
        loading={t('timing.loading')}
        empty={({ now }) => (now.total === 0 ? <NoLeads /> : undefined)}
        chart={({ now }) => (
          <>
            <ArrivalGrid arrivals={now} />
            {note('timing.partNote')}
          </>
        )}
        table={({ now, before }) => (
          <>
            <p className="text-label text-redup sm:hidden">{t('timing.scroll')}</p>
            {/* As cards, 24 hours would be ten screens long. */}
            <div
              role="region"
              aria-label={t('timing.tableCaption')}
              // Otherwise only a finger or a mouse can scroll it.
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
              tabIndex={0}
              className="overflow-x-auto"
            >
              <Table
                caption={t('timing.tableCaption')}
                columns={columns}
                {...tableRows(now, before)}
                rowKey={({ label }) => label}
                narrow="table"
              />
            </div>
            {note('timing.note')}
          </>
        )}
      />
    </>
  )
}
