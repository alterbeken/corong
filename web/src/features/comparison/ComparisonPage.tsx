import { useQuery } from '@tanstack/react-query'

import { Card } from '../../components/Card'
import { PageHeader } from '../../components/PageHeader'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { mostlyOpen, openOf } from '../insights/rules'
import { useSourceColor } from '../reference/sourceColors'
import { isYoung } from '../reports/filters'
import { NoLeads } from '../reports/NoLeads'
import { youngNote } from '../reports/notes'
import { breakdownQuery } from '../reports/queries'
import { ReportFilterBar } from '../reports/ReportFilterBar'
import { useReportFilters } from '../reports/useReportFilters'
import { BreakdownSection } from './BreakdownSection'

export function ComparisonPage({ api }: { api: Api }) {
  usePageTitle(t('comparison.title'))
  const { filters, today } = useReportFilters()
  const colorOf = useSourceColor(api)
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
  // Of the leads the period above is about, so of the picked source if there is one.
  const open = sources.data?.current.items
    .filter(({ id }) => source_id === undefined || id === source_id)
    .reduce((sum, item) => sum + openOf(item), 0)
  const openRow = [sources, partners].some(({ data }) => data?.current.items.some(mostlyOpen))

  return (
    <>
      <PageHeader title={t('comparison.title')} about={t('comparison.about')} />
      <ReportFilterBar api={api} />
      {nothing ? (
        <Card as="div">
          <NoLeads />
        </Card>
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
          {!failed && (
            <p className="max-w-prose text-label text-redup">
              {isYoung(filters, today) ? youngNote(filters, today, open) : t('report.openNote')}{' '}
              {!isYoung(filters, today) && openRow && `${t('comparison.openRow')} `}
              {t('comparison.note')}
            </p>
          )}
        </>
      )}
    </>
  )
}
