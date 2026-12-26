import { useQuery } from '@tanstack/react-query'

import { Card } from '../../components/Card'
import { PageHeader } from '../../components/PageHeader'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { add } from '../insights/rules'
import { useSourceColor } from '../reference/sourceColors'
import { CountingNotes } from '../reports/CountingNotes'
import { NoLeads } from '../reports/NoLeads'
import { EarlySentence } from '../reports/PageSentence'
import { breakdownQuery, type Breakdown } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { BreakdownSection } from './BreakdownSection'
import { countingNotes } from './countingNotes'

export function ComparisonPage({ api }: { api: Api }) {
  usePageTitle(t('comparison.title'))
  const { filters, today } = useReportFilters()
  const colorOf = useSourceColor(api)
  const { source_id, partner_id, ...period } = filters
  const sumOf = (breakdown: Breakdown | undefined) =>
    breakdown &&
    add(breakdown.items.filter(({ id }) => source_id === undefined || id === source_id))
  // Each table leaves out its own filter. With it only the chosen row would be
  // left, and nothing to compare it with.
  const sources = useQuery(breakdownQuery(api, { ...period, partner_id }, 'source'))
  const partners = useQuery(breakdownQuery(api, { ...period, source_id }, 'partner'))
  // Also while trying again, so the retry buttons stay where they are.
  const failed = [sources, partners].every(
    ({ data, errorUpdateCount }) => data === undefined && errorUpdateCount > 0,
  )
  const nothing = [sources, partners].every(({ data }) => data?.current.items.length === 0)
  // The leads the period above is about, so those of the picked source if there is one.
  const compared = { now: sumOf(sources.data?.current), before: sumOf(sources.data?.previous) }

  return (
    <>
      <PageHeader title={t('comparison.title')} />
      <ReportFilterBar api={api} />
      <EarlySentence
        period={filters}
        today={today}
        compared={compared}
        waiting={sources.data === undefined && sources.errorUpdateCount === 0}
      />
      {nothing ? (
        <Card as="div">
          <NoLeads />
        </Card>
      ) : (
        <>
          <BreakdownSection
            title={t('sources.title')}
            caption={t('comparison.caption', { what: t('comparison.source') })}
            loading={t('comparison.loadingSources')}
            query={sources}
            filter="source_id"
            sortName="sort_source"
            nameless={'\u2013'}
            colorOf={colorOf}
          />
          <BreakdownSection
            title={t('partners.title')}
            caption={t('comparison.caption', { what: t('comparison.partner') })}
            loading={t('comparison.loadingPartners')}
            query={partners}
            filter="partner_id"
            sortName="sort_partner"
            nameless={t('newLead.noPartner')}
          />
          {!failed && <CountingNotes notes={countingNotes(filters, today, compared)} />}
        </>
      )}
    </>
  )
}
