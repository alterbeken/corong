import { useQuery } from '@tanstack/react-query'

import { Card } from '../../components/Card'
import { KpiLoading } from '../../components/Kpi'
import { PageHeader } from '../../components/PageHeader'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { quickAnswers } from '../insights/rules'
import { StandsOut } from '../insights/StandsOut'
import { CountingNotes } from '../reports/CountingNotes'
import { NoLeads } from '../reports/NoLeads'
import { PageSentence } from '../reports/PageSentence'
import { responseTimeQuery } from '../reports/queries'
import { recordedSince } from '../reports/recorded'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { SpeedPanel } from '../speed/SpeedPanel'
import { TypicalWait } from '../speed/TypicalWait'
import { ArrivalPanel } from '../timing/ArrivalPanel'
import { countingNotes } from './countingNotes'

export function ResponsePage({ api }: { api: Api }) {
  usePageTitle(t('response.title'))
  const { filters, today } = useReportFilters()
  const { data, errorUpdateCount } = useQuery(responseTimeQuery(api, filters))
  const [difference] = data === undefined ? [] : quickAnswers(data.current)

  return (
    <>
      <PageHeader title={t('response.title')} />
      <ReportFilterBar api={api} />
      {data?.current.leads === 0 ? (
        // Both parts are about the same leads, so it is said once.
        <Card as="div">
          <NoLeads report={data} />
        </Card>
      ) : (
        <>
          {data === undefined ? (
            // That it failed is said where the bars would be.
            errorUpdateCount === 0 && <KpiLoading />
          ) : (
            <section aria-label={t('overview.figures')} className="flex flex-col gap-3 md:gap-3.5">
              <TypicalWait report={data} filters={filters} today={today} />
              {difference !== undefined && (
                <>
                  <StandsOut insight={difference} />
                  <PageSentence>{t('response.cause')}</PageSentence>
                </>
              )}
            </section>
          )}
          <SpeedPanel api={api} />
          <ArrivalPanel api={api} />
          <CountingNotes notes={countingNotes(filters, today, data && recordedSince(data))} />
        </>
      )}
    </>
  )
}
