import { useCanEdit } from '../../app/useMe'
import { EmptyState } from '../../components/EmptyState'
import { TextLink } from '../../components/TextLink'
import { t } from '../../lib/i18n'
import { NewQuarterLink } from '../period/NewQuarterLink'
import { useReportFilters } from './useReportFilters'

// Another period only helps a business that has had leads.
export function NoLeads({ report }: { report?: { first_lead_at: string | null } }) {
  const canEdit = useCanEdit()
  const { filters } = useReportFilters()
  if (report?.first_lead_at === null) {
    return (
      <EmptyState title={t('leads.empty')}>
        <p>{t(canEdit ? 'leads.emptyAdvice' : 'leads.emptyViewer')}</p>
        {canEdit && (
          <>
            <TextLink to="/prospek/impor">{t('import.title')}</TextLink>
            <TextLink to="/prospek/baru">{t('newLead.title')}</TextLink>
          </>
        )}
      </EmptyState>
    )
  }
  return (
    <EmptyState title={t('report.empty')}>
      <p>{t(canEdit ? 'report.emptyAdvice' : 'report.emptyViewer')}</p>
      <NewQuarterLink period={filters} />
      {canEdit && <TextLink to="/prospek/impor">{t('import.title')}</TextLink>}
    </EmptyState>
  )
}
