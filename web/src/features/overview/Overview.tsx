import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'

import { Card } from '../../components/Card'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { InsightsCard } from '../insights/InsightsCard'
import { isYoung, reportSearch } from '../reports/filters'
import { FunnelSummary } from '../reports/FunnelSummary'
import { NoLeads } from '../reports/NoLeads'
import { funnelQuery, overviewQuery } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { Kpis } from './Kpis'
import { TrendPanel } from './TrendPanel'

export function Overview({ api }: { api: Api }) {
  usePageTitle(t('overview.title'))
  const funnelId = useId()
  const { filters, params, today } = useReportFilters()
  const overview = useQuery(overviewQuery(api, filters))
  const young = isYoung(filters, today)
  const funnel = useQuery(funnelQuery(api, filters))

  return (
    <>
      <PageHeader title={t('overview.title')} about={t('overview.about')} />
      <ReportFilterBar api={api} />
      <section
        aria-label={t('overview.figures')}
        // About as high as the figures, so the page does not jump when they arrive.
        className={`flex flex-col items-start gap-3 *:w-full ${overview.errorUpdateCount === 0 ? 'min-h-120 md:min-h-72' : ''}`}
      >
        {overview.data === undefined ? (
          <Card as="div">
            <QueryFallback query={overview} loading={t('overview.loading')} />
          </Card>
        ) : (
          <>
            <Kpis report={overview.data} young={young} />
            <p className="max-w-prose text-label text-redup">
              {t(young ? 'report.youngNote' : 'report.openNote')}
            </p>
          </>
        )}
      </section>
      <InsightsCard api={api} />
      <div className="grid items-start gap-4.5 xl:grid-cols-[3fr_2fr]">
        <TrendPanel api={api} />
        <Card aria-labelledby={funnelId}>
          <h2 id={funnelId} className="text-title">
            {t('funnel.title')}
          </h2>
          {funnel.data === undefined ? (
            <QueryFallback query={funnel} loading={t('funnel.loading')} />
          ) : funnel.data.current.stages[0]?.reached === 0 ? (
            <NoLeads />
          ) : (
            <FunnelSummary funnel={funnel.data.current} />
          )}
          <div>
            <TextLink to={{ pathname: '/corong', search: reportSearch(params.toString()) }}>
              {t('funnel.open')}
            </TextLink>
          </div>
        </Card>
      </div>
    </>
  )
}
