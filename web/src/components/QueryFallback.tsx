import { failureMessage } from '../lib/api/failureMessage'
import { t } from '../lib/i18n'
import { Button } from './Button'
import { Notice } from './Notice'

// The part of a query result that says how it is going.
export interface QueryState {
  error: Error | null
  errorUpdateCount: number
  isFetching: boolean
  refetch: () => unknown
}

interface QueryFallbackProps {
  query: QueryState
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
        <Button busy={query.isFetching} onClick={() => query.refetch()}>
          {t('action.retry')}
        </Button>
      </div>
    </>
  )
}
