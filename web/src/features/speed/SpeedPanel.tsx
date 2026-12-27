import { useQuery } from '@tanstack/react-query'

import { ChartPanel } from '../../components/ChartPanel'
import { EmptyState } from '../../components/EmptyState'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { responseTimeQuery } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'
import { SpeedBars } from './SpeedBars'
import { waitGroups, type WaitGroup } from './waits'

const columns: Column<WaitGroup>[] = [
  { header: t('speed.wait'), cell: ({ label }) => label },
  { header: t('speed.leads'), numeric: true, cell: ({ leads }) => formatNumber(leads) },
  { header: t('stage.won'), numeric: true, cell: ({ won }) => formatNumber(won) },
  {
    header: t('speed.winRate'),
    numeric: true,
    cell: ({ winRate, mostlyOpen }) => (
      <div>
        {winRate === null ? '\u2013' : formatPercent(winRate)}
        {mostlyOpen && (
          <span className="block text-label whitespace-normal text-redup">
            {t('sources.mostlyOpen')}
          </span>
        )}
      </div>
    ),
  },
]

export function SpeedPanel({ api }: { api: Api }) {
  const { filters } = useReportFilters()
  const query = useQuery(responseTimeQuery(api, filters))
  return (
    <ChartPanel
      title={t('speed.caption')}
      query={query}
      loading={t('speed.loading')}
      empty={({ current }) =>
        current.leads === current.not_contacted ? (
          <EmptyState title={t('speed.none')}>
            <p>{t('speed.noneAdvice')}</p>
          </EmptyState>
        ) : undefined
      }
      chart={({ current }) => <SpeedBars groups={waitGroups(current)} />}
      table={({ current }) => (
        <Table
          caption={t('speed.tableCaption')}
          columns={columns}
          rows={waitGroups(current)}
          rowKey={({ key }) => key}
        />
      )}
    />
  )
}
