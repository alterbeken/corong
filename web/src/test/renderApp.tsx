import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'

import { followSession } from '../app/followSession'
import { createQueryClient } from '../app/queries'
import { createRoutes } from '../app/routes'
import { createApi } from '../lib/api/client'

export function renderApp(path: string) {
  const { api, session } = createApi()
  const queryClient = createQueryClient()
  const router = createMemoryRouter(createRoutes({ api, session, queryClient }), {
    initialEntries: [path],
  })
  followSession(session, queryClient, router)
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  const address = () => router.state.location.pathname + router.state.location.search
  return { api, queryClient, address, session }
}
