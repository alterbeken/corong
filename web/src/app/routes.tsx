import type { QueryClient } from '@tanstack/react-query'
import { Outlet, replace, type LoaderFunctionArgs, type RouteObject } from 'react-router'

import { Register } from '../features/auth/Register'
import { SignIn } from '../features/auth/SignIn'
import { FunnelPage } from '../features/funnel/FunnelPage'
import { ImportPage } from '../features/imports/ImportPage'
import { NewImport } from '../features/imports/NewImport'
import { LeadPage } from '../features/leads/LeadPage'
import { Leads } from '../features/leads/Leads'
import { NewLead } from '../features/leads/NewLead'
import { Members } from '../features/members/Members'
import { Overview } from '../features/overview/Overview'
import { ReferenceData } from '../features/reference/ReferenceData'
import type { Api } from '../lib/api/client'
import type { Session } from '../lib/api/session'
import { AppShell, ShellIfSignedIn } from './AppShell'
import { Loading, LoadFailed, NotFound } from './StatusPages'
import { meQuery } from './queries'
import { returnPath, signInPath } from './returnPath'

export interface Services {
  api: Api
  session: Session
  queryClient: QueryClient
}

export function createRoutes({ api, session, queryClient }: Services): RouteObject[] {
  async function requireSession({ request }: LoaderFunctionArgs) {
    await session.start()
    try {
      if (session.current().status === 'signedIn') {
        const sessionId = session.id()
        const me = await queryClient.query({ ...meQuery(api), staleTime: 'static' })
        return { me, sessionId }
      }
    } catch (error) {
      // The session can end between the two requests.
      if (session.current().status !== 'signedOut') throw error
    }
    const state = session.current()
    const { pathname, search } = new URL(request.url)
    const left = state.status === 'signedOut' && state.reason === 'left'
    return replace(signInPath(left ? '/' : pathname + search))
  }

  // An address that leads nowhere is no reason to ask for a sign-in.
  async function sessionIfAny(args: LoaderFunctionArgs) {
    try {
      await session.start()
    } catch {
      return null
    }
    return session.current().status === 'signedIn' ? requireSession(args) : null
  }

  async function requireNoSession({ request }: LoaderFunctionArgs) {
    await session.start()
    if (session.current().status === 'signedIn') {
      return replace(returnPath(new URL(request.url).searchParams))
    }
    return null
  }

  return [
    {
      element: <Outlet />,
      HydrateFallback: Loading,
      ErrorBoundary: LoadFailed,
      children: [
        {
          loader: requireSession,
          element: <AppShell api={api} session={session} />,
          children: [
            { path: '/', element: <Overview api={api} /> },
            { path: '/corong', element: <FunnelPage api={api} /> },
            { path: '/prospek', element: <Leads api={api} /> },
            { path: '/prospek/baru', element: <NewLead api={api} /> },
            { path: '/prospek/:leadId', element: <LeadPage api={api} /> },
            { path: '/sumber', element: <ReferenceData api={api} /> },
            { path: '/impor', element: <NewImport api={api} /> },
            { path: '/impor/:importId', element: <ImportPage api={api} /> },
            { path: '/anggota', element: <Members api={api} /> },
          ],
        },
        {
          loader: requireNoSession,
          children: [
            { path: '/masuk', element: <SignIn session={session} /> },
            { path: '/daftar', element: <Register session={session} /> },
          ],
        },
        // DEV is false at build time, which drops the import from the bundle.
        ...(import.meta.env.DEV
          ? [
              {
                path: '/styleguide',
                lazy: async () => ({
                  Component: (await import('../features/styleguide/Styleguide')).default,
                }),
              },
            ]
          : []),
        {
          loader: sessionIfAny,
          element: <ShellIfSignedIn api={api} session={session} />,
          children: [{ path: '*', element: <NotFound /> }],
        },
      ],
    },
  ]
}
