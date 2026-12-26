import { useCanEdit } from '../../app/useMe'
import { EmptyState } from '../../components/EmptyState'
import { TextLink } from '../../components/TextLink'
import { t } from '../../lib/i18n'
import { NewQuarterLink } from '../period/NewQuarterLink'
import { useReportFilters } from './useReportFilters'

export function NoLeads() {
  const canEdit = useCanEdit()
  const { filters } = useReportFilters()
  return (
    <EmptyState title={t('report.empty')}>
      <p>{t(canEdit ? 'report.emptyAdvice' : 'report.emptyViewer')}</p>
      <NewQuarterLink period={filters} />
      {canEdit && <TextLink to="/prospek/impor">{t('import.title')}</TextLink>}
    </EmptyState>
  )
}
