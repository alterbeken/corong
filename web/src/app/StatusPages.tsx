import { useRevalidator, useRouteError } from 'react-router'

import { Button } from '../components/Button'
import { TextLink } from '../components/TextLink'
import { ApiError } from '../lib/api/errors'
import { t } from '../lib/i18n'
import { usePageTitle } from '../lib/usePageTitle'

const layout = 'mx-auto flex max-w-6xl flex-col items-start gap-4 px-4 py-6 sm:px-6'

export function Loading() {
  return (
    <main className={layout}>
      <p role="status">{t('loading.page')}</p>
    </main>
  )
}

export function LoadFailed() {
  usePageTitle(t('loadFailed.title'))
  const { revalidate, state } = useRevalidator()
  // Anything else may be the connection or a fault in the app itself.
  const refused = useRouteError() instanceof ApiError

  return (
    <main className={layout}>
      <h1 className="text-title font-semibold">{t('loadFailed.title')}</h1>
      <p className="max-w-prose">{t(refused ? 'failure.server' : 'loadFailed.advice')}</p>
      <Button busy={state === 'loading'} onClick={() => void revalidate()}>
        {t('action.retry')}
      </Button>
    </main>
  )
}

export function NotFound() {
  usePageTitle(t('notFound.title'))

  return (
    <main className={layout}>
      <h1 className="text-title font-semibold">{t('notFound.title')}</h1>
      <p className="max-w-prose">{t('notFound.advice')}</p>
      <TextLink to="/">{t('notFound.home')}</TextLink>
    </main>
  )
}
