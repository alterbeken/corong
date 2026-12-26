import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'

import { followSession } from '../app/followSession'
import { createQueryClient, keepMe } from '../app/queries'
import { createRoutes } from '../app/routes'
import { createApi } from '../lib/api/client'

// Pages and the chart load on demand. Here they are loaded up front, so the first
// test of a file does not have to wait for them.
import.meta.glob(
  ['../components/LineChart.tsx', '../features/**/*.tsx', '!**/*.test.tsx', '!**/styleguide/**'],
  { eager: true },
)

// The pages that were open before, if any, are where the back button leads.
export function renderApp(path: string, before: string[] = []) {
  const queryClient = createQueryClient()
  const { api, session } = createApi(keepMe(queryClient))
  const router = createMemoryRouter(createRoutes({ api, session, queryClient }), {
    initialEntries: [...before, path],
  })
  followSession(session, queryClient, router)
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  const address = () => router.state.location.pathname + router.state.location.search
  return { api, queryClient, address, session, router }
}
