import { useIsFetching } from '@tanstack/react-query'

import { Notice } from '../components/Notice'
import { t } from '../lib/i18n'
import { useOverdue } from '../lib/useOverdue'

// One for the whole page, however many of its parts are still empty. What has its content
// already and only asks again does not count.
export function SlowNotice() {
  const empty = useIsFetching({ predicate: ({ state }) => state.data === undefined })
  const overdue = useOverdue(empty > 0)
  if (!overdue) return null
  return (
    // Above the page and not in it, or everything would move when it comes and goes.
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-10 flex justify-center">
      <Notice>{t('slow')}</Notice>
    </div>
  )
}
