import { useCanEdit } from '../../app/useMe'
import { ButtonLink } from '../../components/ButtonLink'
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
          <div className="flex flex-wrap gap-3 pt-2">
            <ButtonLink to="/prospek/baru">{t('newLead.title')}</ButtonLink>
            <ButtonLink variant="secondary" to="/prospek/impor">
              {t('import.title')}
            </ButtonLink>
          </div>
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
