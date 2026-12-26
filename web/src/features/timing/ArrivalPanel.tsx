import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { hourIn, todayIn } from '../../lib/calendar'
import { formatAverage, formatHour, formatNumber, formatWeekday } from '../../lib/format'
import { t } from '../../lib/i18n'
import { NoLeads } from '../reports/NoLeads'
import { heatmapQuery, type HeatmapReport } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'
import { ArrivalGrid } from './ArrivalGrid'
import { arrivalsOf, hours, weekdays, type Arrivals, type Weekday } from './arrivals'
import { BusiestFigures } from './BusiestFigures'

interface Row {
  label: string
  onDay: (weekday: Weekday) => string
  all: string
}

const columns: Column<Row>[] = [
  { header: t('timing.hour'), cell: ({ label }) => label },
  { header: t('timing.all'), numeric: true, cell: ({ all }) => all },
  ...weekdays.map((weekday) => ({
    header: formatWeekday(weekday, 'short'),
    numeric: true,
    cell: ({ onDay }: Row) => onDay(weekday),
  })),
]

function tableRows(now: Arrivals): { rows: Row[]; result: Row } {
  // What has not been in the period has no leads to count.
  const ifThere = (weekday: Weekday, count: number, hour?: number) =>
    now.times(weekday, hour) === 0 ? '\u2013' : formatNumber(count)
  return {
    rows: [
      ...hours.map((hour) => ({
        label: formatHour(hour),
        onDay: (weekday: Weekday) => ifThere(weekday, now.at(weekday, hour), hour),
        all: formatNumber(now.inHour(hour)),
      })),
      {
        label: t('timing.perDay'),
        onDay: (weekday) => {
          const average = now.perDay(weekday)
          return average === null ? '\u2013' : formatAverage(average)
        },
        all: '',
      },
    ],
    result: {
      label: t('timing.all'),
      onDay: (weekday) => ifThere(weekday, now.onDay(weekday)),
      all: formatNumber(now.total),
    },
  }
}

const read = ({ timezone, current }: HeatmapReport) =>
  arrivalsOf(current, { day: todayIn(timezone), hour: hourIn(timezone) })

export function ArrivalPanel({ api }: { api: Api }) {
  const { filters } = useReportFilters()
  const query = useQuery({ ...heatmapQuery(api, filters), select: read })
  const { data } = query

  return (
    <ChartPanel
      title={t('timing.caption')}
      controls={data !== undefined && data.total > 0 && <BusiestFigures arrivals={data} />}
      query={query}
      loading={t('timing.loading')}
      empty={({ total }) => (total === 0 ? <NoLeads /> : undefined)}
      chart={(arrivals) => <ArrivalGrid arrivals={arrivals} />}
      table={(arrivals) => (
        <div
          role="region"
          aria-label={t('timing.tableCaption')}
          // Otherwise only a finger or a mouse can scroll it.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="overflow-x-auto"
        >
          {/* As cards, 24 hours would be ten screens long. */}
          <Table
            caption={t('timing.tableCaption')}
            columns={columns}
            {...tableRows(arrivals)}
            rowKey={({ label }) => label}
            narrow="table"
          />
        </div>
      )}
    />
  )
}
