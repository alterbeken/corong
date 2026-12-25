import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'

import { followSession } from './app/followSession'
import { createQueryClient, keepMe } from './app/queries'
import { createRoutes } from './app/routes'
import { createApi } from './lib/api/client'
import './styles/base.css'

const root = document.getElementById('root')
if (root === null) {
  throw new Error('index.html is missing #root')
}

const queryClient = createQueryClient()
const { api, session } = createApi(keepMe(queryClient))
const router = createBrowserRouter(createRoutes({ api, session, queryClient }))
followSession(session, queryClient, router)

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
