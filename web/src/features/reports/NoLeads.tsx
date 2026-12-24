import { useCanEdit } from '../../app/useMe'
import { EmptyState } from '../../components/EmptyState'
import { TextLink } from '../../components/TextLink'
import { t } from '../../lib/i18n'

export function NoLeads() {
  const canEdit = useCanEdit()
  return (
    <EmptyState title={t('report.empty')}>
      <p>{t(canEdit ? 'report.emptyAdvice' : 'report.emptyViewer')}</p>
      {canEdit && <TextLink to="/impor">{t('import.title')}</TextLink>}
    </EmptyState>
  )
}
