import { useQuery } from '@tanstack/react-query'

import { Card } from '../../components/Card'
import { PageHeader } from '../../components/PageHeader'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { CountingNotes } from '../reports/CountingNotes'
import { NoLeads } from '../reports/NoLeads'
import { responseTimeQuery } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { SpeedReport } from '../speed/SpeedReport'
import { ArrivalReport } from '../timing/ArrivalReport'
import { countingNotes } from './countingNotes'

export function ResponsePage({ api }: { api: Api }) {
  usePageTitle(t('response.title'))
  const { filters } = useReportFilters()
  const { data } = useQuery(responseTimeQuery(api, filters))

  return (
    <>
      <PageHeader title={t('response.title')} />
      <ReportFilterBar api={api} />
      {data?.current.leads === 0 ? (
        // Both parts are about the same leads, so it is said once.
        <Card as="div">
          <NoLeads />
        </Card>
      ) : (
        <>
          <SpeedReport api={api} />
          <ArrivalReport api={api} />
          <CountingNotes notes={countingNotes(filters)} />
        </>
      )}
    </>
  )
}
