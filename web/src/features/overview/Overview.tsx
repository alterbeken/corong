import { useQuery } from '@tanstack/react-query'

import { Card } from '../../components/Card'
import { KpiLoading } from '../../components/Kpi'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { InsightsCard } from '../insights/InsightsCard'
import { CountingNotes } from '../reports/CountingNotes'
import { comparableOf, reportSearch } from '../reports/filters'
import { EarlySentence } from '../reports/PageSentence'
import { overviewQuery } from '../reports/queries'
import { recordedSince } from '../reports/recorded'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { countingNotes, stageNotes } from './countingNotes'
import { HeldUpPanel } from './HeldUpPanel'
import { Kpis } from './Kpis'
import { TrendPanel } from './TrendPanel'

export function Overview({ api }: { api: Api }) {
  usePageTitle(t('overview.title'))
  const { filters, params, today } = useReportFilters()
  const overview = useQuery(overviewQuery(api, filters))
  const { data } = overview
  const compared = {
    now: data?.current,
    before: data?.previous,
    since: data && recordedSince(data),
  }

  return (
    <>
      <PageHeader title={t('overview.title')} />
      <ReportFilterBar api={api}>
        <EarlySentence
          period={filters}
          today={today}
          compared={compared}
          waiting={data === undefined && overview.errorUpdateCount === 0}
        />
      </ReportFilterBar>
      <section aria-label={t('overview.figures')}>
        {data !== undefined ? (
          <Kpis report={data} comparable={comparableOf(filters, today, data.current)} />
        ) : overview.errorUpdateCount === 0 ? (
          <KpiLoading />
        ) : (
          <Card as="div">
            <QueryFallback query={overview} loading={t('overview.loading')} />
          </Card>
        )}
      </section>
      <div className="grid items-start gap-3 md:gap-4.5 xl:grid-cols-[2fr_1fr]">
        {/* As wide as the page when nothing stands out. */}
        <div className="min-w-0 xl:only:col-span-2">
          <HeldUpPanel api={api} />
        </div>
        <InsightsCard api={api} />
      </div>
      <TrendPanel api={api} />
      <div>
        <TextLink to={{ pathname: '/kohort', search: reportSearch(params.toString()) }}>
          {t('cohorts.title')}
        </TextLink>
      </div>
      {data?.current.leads !== 0 && (
        <CountingNotes notes={countingNotes(filters, today, compared)} stages={stageNotes} />
      )}
    </>
  )
}
