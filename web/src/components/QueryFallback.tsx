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

// Where the content will be. It does not move, the words already say that something is
// coming.
function Placeholder() {
  return (
    <div aria-hidden="true" className="flex max-w-xl flex-col gap-2.5">
      <span className="h-5 w-4/5 rounded-dalam bg-latar" />
      <span className="h-5 w-3/5 rounded-dalam bg-latar" />
      <span className="h-5 w-2/5 rounded-dalam bg-latar" />
    </div>
  )
}

// What stands in for the content while a query has no data yet.
export function QueryFallback({ query, loading }: QueryFallbackProps) {
  if (query.errorUpdateCount === 0) {
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className="text-redup">
          {loading}
        </p>
        <Placeholder />
      </div>
    )
  }
  // Stays while trying again, so the button keeps the keyboard focus.
  return (
    <>
      {query.error !== null && <Notice tone="error">{failureMessage(query.error)}</Notice>}
      <Retry query={query} />
    </>
  )
}
