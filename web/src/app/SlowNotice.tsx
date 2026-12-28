import { useIsFetching } from '@tanstack/react-query'

import { Notice } from '../components/Notice'
import { t } from '../lib/i18n'
import { useOverdue } from '../lib/useOverdue'

// One for the whole page, however many of its parts are still empty. What has its content
// already and only asks again does not count.
export function SlowNotice() {
  const empty = useIsFetching({ predicate: ({ state }) => state.data === undefined })
  return useOverdue(empty > 0) && <Notice>{t('waking')}</Notice>
}
