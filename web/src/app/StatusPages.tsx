import { useRevalidator, useRouteError } from 'react-router'

import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { TextLink } from '../components/TextLink'
import { ApiError } from '../lib/api/errors'
import { failureMessage } from '../lib/api/failureMessage'
import { t } from '../lib/i18n'
import { useOverdue } from '../lib/useOverdue'
import { usePageTitle } from '../lib/usePageTitle'
import { PageCodeError } from './page'
import { pageLayout } from './pageLayout'

export function Loading() {
  const overdue = useOverdue(true)
  return (
    <main className={pageLayout}>
      <Card as="div">
        <p role="status">{t(overdue ? 'waking' : 'loading.page')}</p>
      </Card>
    </main>
  )
}

export function LoadFailed() {
  usePageTitle(t('loadFailed.title'))
  const { revalidate, state } = useRevalidator()
  // Anything else may be the connection or a fault in the app itself.
  const error = useRouteError()
  const advice = error instanceof ApiError ? failureMessage(error) : t('loadFailed.advice')

  return (
    <main className={pageLayout}>
      <Card as="div">
        <h1 className="text-judul">{t('loadFailed.title')}</h1>
        <p className="max-w-prose">{advice}</p>
        <div>
          <Button
            busy={state === 'loading'}
            onClick={() => {
              // After a deploy the old files are gone. Only a new index.html knows
              // the names of the new ones.
              if (error instanceof PageCodeError) window.location.reload()
              else void revalidate()
            }}
          >
            {t('action.retry')}
          </Button>
        </div>
      </Card>
    </main>
  )
}

// Goes inside the app shell or a page of its own.
export function NotFound() {
  usePageTitle(t('notFound.title'))

  return (
    <Card as="div">
      <h1 className="text-judul">{t('notFound.title')}</h1>
      <p className="max-w-prose">{t('notFound.advice')}</p>
      <div>
        <TextLink to="/">{t('notFound.home')}</TextLink>
      </div>
    </Card>
  )
}
