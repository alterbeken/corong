import { useLayoutEffect, useRef } from 'react'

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

// When the content arrives the button is gone, and the focus would be too. It goes to
// the title of the section, or to the section if that has none.
function useFocusAfter() {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const button = box.current
    return () => {
      if (!button?.contains(document.activeElement)) return
      const section = button.closest<HTMLElement>('section, main')
      const next = section?.querySelector<HTMLElement>('h1, h2') ?? section
      if (!next) return
      next.tabIndex = -1
      next.focus({ preventScroll: true })
    }
  }, [])
  return box
}

function Retry({ query }: { query: QueryState }) {
  const box = useFocusAfter()
  return (
    <div ref={box}>
      <Button busy={query.isFetching} onClick={() => query.refetch()}>
        {t('action.retry')}
      </Button>
    </div>
  )
}

// What stands in for the content while a query has no data yet.
export function QueryFallback({ query, loading }: QueryFallbackProps) {
  if (query.errorUpdateCount === 0) return <p role="status">{loading}</p>
  // Stays while trying again, so the button keeps the keyboard focus.
  return (
    <>
      {query.error !== null && <Notice tone="error">{failureMessage(query.error)}</Notice>}
      <Retry query={query} />
    </>
  )
}
