import { useQuery } from '@tanstack/react-query'

import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { isYoung } from '../reports/filters'
import { NoLeads } from '../reports/NoLeads'
import { breakdownQuery } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { BreakdownSection } from './BreakdownSection'

export function ComparisonPage({ api }: { api: Api }) {
  usePageTitle(t('comparison.title'))
  const { filters, today } = useReportFilters()
  const { source_id, partner_id, ...period } = filters
  // Each table leaves out its own filter. With it only the chosen row would be
  // left, and nothing to compare it with.
  const sources = useQuery(breakdownQuery(api, { ...period, partner_id }, 'source'))
  const partners = useQuery(breakdownQuery(api, { ...period, source_id }, 'partner'))
  // Also while trying again, so the retry buttons stay where they are.
  const failed = [sources, partners].every(
    ({ data, errorUpdateCount }) => data === undefined && errorUpdateCount > 0,
  )
  const nothing = [sources, partners].every(({ data }) => data?.current.items.length === 0)

  return (
    <>
      <h1 className="text-total font-bold">{t('comparison.title')}</h1>
      <ReportFilterBar api={api} />
      {nothing ? (
        <NoLeads />
      ) : (
        <>
          {!failed && <p className="max-w-prose">{t('comparison.intro')}</p>}
          <BreakdownSection
            title={t('sources.title')}
            caption={t('comparison.caption', { what: t('comparison.source') })}
            loading={t('comparison.loadingSources')}
            query={sources}
            filter="source_id"
            sortName="sort_source"
            nameless={'\u2013'}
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
          {!failed && (
            <p className="max-w-prose text-label text-karbon">
              {t(isYoung(filters, today) ? 'report.youngNote' : 'report.openNote')}{' '}
              {t('comparison.note')}
            </p>
          )}
        </>
      )}
    </>
  )
}
