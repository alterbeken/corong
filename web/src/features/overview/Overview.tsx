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
import { NoLeads } from '../reports/NoLeads'
import { EarlySentence } from '../reports/PageSentence'
import { overviewQuery } from '../reports/queries'
import { recordedSince } from '../reports/recorded'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { countingNotes, stageNotes } from './countingNotes'
import { ContactLine } from './ContactLine'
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

  // Figures of 0 and filters of nothing say less than what to do first.
  if (data?.first_lead_at === null) {
    return (
      <>
        <PageHeader title={t('overview.title')} />
        <Card as="div">
          <NoLeads report={data} />
        </Card>
      </>
    )
  }

  return (
    <>
      <PageHeader title={t('overview.title')}>
        <ContactLine api={api} />
      </PageHeader>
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
      <HeldUpPanel api={api} />
      <InsightsCard api={api} />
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
