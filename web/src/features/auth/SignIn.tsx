import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'

export function SignIn() {
  usePageTitle(t('signIn.title'))

  return (
    <main className="px-4 py-6 sm:px-6">
      <h1 className="text-title font-semibold">{t('signIn.title')}</h1>
    </main>
  )
}
