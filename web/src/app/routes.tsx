import type { QueryClient } from '@tanstack/react-query'
import { Outlet, replace, type LoaderFunctionArgs, type RouteObject } from 'react-router'

import type { Api } from '../lib/api/client'
import type { Session } from '../lib/api/session'
import { AppShell, ShellIfSignedIn } from './AppShell'
import { Loading, LoadFailed, NotFound } from './StatusPages'
import { page } from './page'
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
            {
              path: '/',
              lazy: page(async () => {
                // The largest file of the page. Asked for now, because the chart would
                // only do so after the session and the user. It also handles failures.
                import('../components/LineChart').catch(() => undefined)
                const { Overview } = await import('../features/overview/Overview')
                return <Overview api={api} />
              }),
            },
            {
              path: '/corong',
              lazy: page(async () => {
                const { FunnelPage } = await import('../features/funnel/FunnelPage')
                return <FunnelPage api={api} />
              }),
            },
            {
              path: '/kecepatan',
              lazy: page(async () => {
                const { SpeedPage } = await import('../features/speed/SpeedPage')
                return <SpeedPage api={api} />
              }),
            },
            {
              path: '/perbandingan',
              lazy: page(async () => {
                const { ComparisonPage } = await import('../features/comparison/ComparisonPage')
                return <ComparisonPage api={api} />
              }),
            },
            {
              path: '/waktu',
              lazy: page(async () => {
                const { TimingPage } = await import('../features/timing/TimingPage')
                return <TimingPage api={api} />
              }),
            },
            {
              path: '/kohort',
              lazy: page(async () => {
                const { CohortsPage } = await import('../features/cohorts/CohortsPage')
                return <CohortsPage api={api} />
              }),
            },
            {
              path: '/prospek',
              lazy: page(async () => {
                const { Leads } = await import('../features/leads/Leads')
                return <Leads api={api} />
              }),
            },
            {
              path: '/prospek/baru',
              lazy: page(async () => {
                const { NewLead } = await import('../features/leads/NewLead')
                return <NewLead api={api} />
              }),
            },
            {
              path: '/prospek/:leadId',
              lazy: page(async () => {
                const { LeadPage } = await import('../features/leads/LeadPage')
                return <LeadPage api={api} />
              }),
            },
            {
              path: '/sumber',
              lazy: page(async () => {
                const { ReferenceData } = await import('../features/reference/ReferenceData')
                return <ReferenceData api={api} />
              }),
            },
            {
              path: '/impor',
              lazy: page(async () => {
                const { NewImport } = await import('../features/imports/NewImport')
                return <NewImport api={api} />
              }),
            },
            {
              path: '/impor/:importId',
              lazy: page(async () => {
                const { ImportPage } = await import('../features/imports/ImportPage')
                return <ImportPage api={api} />
              }),
            },
            {
              path: '/anggota',
              lazy: page(async () => {
                const { Members } = await import('../features/members/Members')
                return <Members api={api} />
              }),
            },
          ],
        },
        {
          loader: requireNoSession,
          children: [
            {
              path: '/masuk',
              lazy: page(async () => {
                const { SignIn } = await import('../features/auth/SignIn')
                return <SignIn session={session} />
              }),
            },
            {
              path: '/daftar',
              lazy: page(async () => {
                const { Register } = await import('../features/auth/Register')
                return <Register session={session} />
              }),
            },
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
