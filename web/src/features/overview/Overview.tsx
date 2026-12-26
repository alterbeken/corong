import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'

import { Card } from '../../components/Card'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { formatDays } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { InsightsCard } from '../insights/InsightsCard'
import { comparableOf, reportSearch } from '../reports/filters'
import { lostUncontacted } from '../reports/funnelSteps'
import { HeldUp } from '../reports/HeldUp'
import { NoLeads } from '../reports/NoLeads'
import { comparisonNote } from '../reports/notes'
import { funnelQuery, overviewQuery } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { Kpis } from './Kpis'
import { SourcesCard } from './SourcesCard'
import { TrendPanel } from './TrendPanel'

export function Overview({ api }: { api: Api }) {
  usePageTitle(t('overview.title'))
  const funnelId = useId()
  const { filters, params, today } = useReportFilters()
  const overview = useQuery(overviewQuery(api, filters))
  const funnel = useQuery(funnelQuery(api, filters))

  return (
    <>
      <PageHeader title={t('overview.title')} />
      <ReportFilterBar api={api} />
      <div className="grid items-start gap-3 md:gap-4.5 xl:grid-cols-[2fr_1fr]">
        <Card aria-labelledby={funnelId}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 id={funnelId} className="text-title">
              {t('funnel.caption')}
            </h2>
            <p className="text-label text-redup">{formatDays(filters.from, filters.to)}</p>
          </div>
          {funnel.data === undefined ? (
            // About as high as the bars, so the page does not jump when they arrive.
            <div
              className={`flex flex-col gap-4 ${funnel.errorUpdateCount === 0 ? 'min-h-140' : ''}`}
            >
              <QueryFallback query={funnel} loading={t('funnel.loading')} />
            </div>
          ) : funnel.data.current.stages[0]?.reached === 0 ? (
            <NoLeads />
          ) : (
            <HeldUp funnel={funnel.data.current} filters={filters} />
          )}
          <div>
            <TextLink to={{ pathname: '/corong', search: reportSearch(params.toString()) }}>
              {t('funnel.open')}
            </TextLink>
          </div>
        </Card>
        <section aria-label={t('overview.figures')} className="flex flex-col gap-3">
          {overview.data === undefined ? (
            <Card as="div">
              <div
                className={`flex flex-col gap-4 ${overview.errorUpdateCount === 0 ? 'min-h-120' : ''}`}
              >
                <QueryFallback query={overview} loading={t('overview.loading')} />
              </div>
            </Card>
          ) : (
            <>
              <Kpis
                report={overview.data}
                comparable={comparableOf(filters, today, overview.data.current)}
                lostUncontacted={lostUncontacted(funnel.data?.current)}
              />
              <p className="max-w-prose text-label text-redup">
                {comparisonNote(filters, today, overview.data.current)}
              </p>
            </>
          )}
        </section>
      </div>
      {/* One source has no others to be compared with. */}
      {filters.source_id === undefined && <SourcesCard api={api} />}
      <InsightsCard api={api} />
      <TrendPanel api={api} />
      <div>
        <TextLink to={{ pathname: '/kohort', search: reportSearch(params.toString()) }}>
          {t('cohorts.title')}
        </TextLink>
      </div>
    </>
  )
}
