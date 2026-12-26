import { useEffect, useState } from 'react'
import { useRevalidator } from 'react-router'

import { Notice } from '../../components/Notice'
import { failureMessage } from '../../lib/api/failureMessage'
import type { Session } from '../../lib/api/session'
import { t } from '../../lib/i18n'
import { useOverdue } from '../../lib/useOverdue'

interface WakingNoticeProps {
  session: Session
  // The form is waiting for an answer.
  busy: boolean
}

// The loader of these pages stops waiting for the server after a while, so that there
// is more to see than an empty page. This waits on, and says so.
export function WakingNotice({ session, busy }: WakingNoticeProps) {
  const { revalidate } = useRevalidator()
  // Signed in only happens if the answer came while one page took the place of another.
  const [starting, setStarting] = useState(() => session.current().status !== 'signedOut')
  const [failure, setFailure] = useState<string>()
  const overdue = useOverdue(busy)

  useEffect(() => {
    if (!starting) return
    let shown = true
    session.start().then(
      () => {
        if (!shown) return
        setStarting(false)
        // Whoever has a session already goes on to the page they wanted.
        void revalidate()
      },
      (error: unknown) => {
        if (!shown) return
        setStarting(false)
        setFailure(failureMessage(error))
      },
    )
    return () => {
      shown = false
    }
  }, [session, starting, revalidate])

  // It is about the first request, not about what the form says since.
  useEffect(() => {
    if (!busy) return
    return () => {
      setFailure(undefined)
    }
  }, [busy])

  if (starting || overdue) return <Notice>{t('waking')}</Notice>
  if (failure !== undefined && !busy) return <Notice tone="error">{failure}</Notice>
  return null
}
