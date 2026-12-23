import { Link, useRevalidator } from 'react-router'

import { Button } from '../components/Button'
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

  return (
    <main className={layout}>
      <h1 className="text-title font-semibold">{t('loadFailed.title')}</h1>
      <p className="max-w-prose">{t('loadFailed.advice')}</p>
      <Button disabled={state === 'loading'} onClick={() => void revalidate()}>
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
      <Link to="/" className="font-semibold underline underline-offset-2">
        {t('notFound.home')}
      </Link>
    </main>
  )
}
