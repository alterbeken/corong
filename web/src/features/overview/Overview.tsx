import { useQuery } from '@tanstack/react-query'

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
  const { filters, params, today } = useReportFilters()
  const overview = useQuery(overviewQuery(api, filters))
  const young = isYoung(filters, today)
  const funnel = useQuery(funnelQuery(api, filters))

  return (
    <>
      <h1 className="text-total font-bold">{t('overview.title')}</h1>
      <ReportFilterBar api={api} />
      <section
        aria-label={t('overview.figures')}
        // About as high as the figures, so the page does not jump when they arrive.
        className={`flex flex-col items-start gap-3 *:w-full ${overview.errorUpdateCount === 0 ? 'min-h-120 md:min-h-72' : ''}`}
      >
        {overview.data === undefined ? (
          <QueryFallback query={overview} loading={t('overview.loading')} />
        ) : (
          <>
            <Kpis report={overview.data} young={young} />
            <p className="max-w-prose text-label text-karbon">
              {t(young ? 'report.youngNote' : 'report.openNote')}
            </p>
          </>
        )}
      </section>
      <InsightsCard api={api} />
      <div className="grid items-start gap-x-12 gap-y-10 xl:grid-cols-[3fr_2fr]">
        <TrendPanel api={api} />
        <section className="flex min-w-0 flex-col items-start gap-4 *:w-full">
          <h2 className="text-title font-semibold">{t('funnel.title')}</h2>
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
        </section>
      </div>
    </>
  )
}
