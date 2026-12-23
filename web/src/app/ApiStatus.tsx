import { useQuery } from '@tanstack/react-query'

import { api } from '../lib/api/client'
import { t } from '../lib/i18n'

async function fetchReady(): Promise<true> {
  const { error } = await api.GET('/readyz')
  if (error !== undefined) {
    throw new Error(`not ready: ${error.title}`)
  }
  return true
}

export function ApiStatus() {
  const { isPending, isError } = useQuery({
    queryKey: ['readyz'],
    queryFn: fetchReady,
    retry: false,
  })

  let message = t('apiStatus.ready')
  if (isPending) message = t('apiStatus.checking')
  else if (isError) message = t('apiStatus.down')

  return (
    <p role="status" aria-live="polite">
      {message}
    </p>
  )
}
