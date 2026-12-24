import type { UseQueryResult } from '@tanstack/react-query'

import { failureMessage } from '../lib/api/failureMessage'
import { t } from '../lib/i18n'
import { Button } from './Button'
import { Notice } from './Notice'

interface QueryFallbackProps {
  query: Pick<UseQueryResult, 'error' | 'errorUpdateCount' | 'isFetching' | 'refetch'>
  loading: string
}

// What stands in for the content while a query has no data yet.
export function QueryFallback({ query, loading }: QueryFallbackProps) {
  if (query.errorUpdateCount === 0) return <p role="status">{loading}</p>
  // Stays while trying again, so the button keeps the keyboard focus.
  return (
    <>
      {query.error !== null && <Notice tone="error">{failureMessage(query.error)}</Notice>}
      <div>
        <Button busy={query.isFetching} onClick={() => void query.refetch()}>
          {t('action.retry')}
        </Button>
      </div>
    </>
  )
}
