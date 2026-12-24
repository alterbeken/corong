import { EmptyState } from '../../components/EmptyState'
import { TextLink } from '../../components/TextLink'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'

export function Overview() {
  usePageTitle(t('overview.title'))

  return (
    <>
      <h1 className="text-title font-semibold">{t('overview.title')}</h1>
      <EmptyState title={t('overview.empty')}>
        <p>{t('overview.emptyAdvice')}</p>
        <TextLink to="/prospek">{t('overview.openLeads')}</TextLink>
      </EmptyState>
    </>
  )
}
