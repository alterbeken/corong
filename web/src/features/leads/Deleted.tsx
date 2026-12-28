import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { Notice } from '../../components/Notice'
import { t } from '../../lib/i18n'
import { deletedName } from './justAdded'

// Says that the lead is gone, on the list somebody comes back to. Only once: the address
// forgets it right away, or the back button would bring the message back later. It goes when
// the list changes.
export function Deleted() {
  const { search, state } = useLocation() as { search: string; state: unknown }
  const navigate = useNavigate()
  const [shown] = useState(() => ({ name: deletedName(state), search }))
  const isNews = deletedName(state) !== undefined
  useEffect(() => {
    if (isNews) void navigate({ search }, { replace: true, state: null, preventScrollReset: true })
  }, [isNews, navigate, search])
  if (shown.name === undefined || shown.search !== search) return null
  return <Notice>{t('lead.deleted', { name: shown.name })}</Notice>
}
