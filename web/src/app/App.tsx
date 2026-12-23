import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'

import { t } from '../lib/i18n'
import { ApiStatus } from './ApiStatus'

export function App() {
  const [queryClient] = useState(() => new QueryClient())

  return (
    <QueryClientProvider client={queryClient}>
      <main>
        <h1>{t('app.name')}</h1>
        <ApiStatus />
      </main>
    </QueryClientProvider>
  )
}
