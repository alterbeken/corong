import type { QueryClient } from '@tanstack/react-query'
import { Outlet, replace, type LoaderFunctionArgs, type RouteObject } from 'react-router'

import { lastDays, withPeriod } from '../features/reports/filters'
import type { Api } from '../lib/api/client'
import type { Session } from '../lib/api/session'
import { todayIn } from '../lib/calendar'
import { isDemoAccount } from '../lib/deployment'
import { noticeAfterMs } from '../lib/patience'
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

// In the usual 30 days of the demo data often nothing stands out, because most of those
// leads are still open.
const demoDays = 90

export function createRoutes({ api, session, queryClient }: Services): RouteObject[] {
  const loadMe = () => queryClient.query({ ...meQuery(api), staleTime: 'static' })

  // Where a sign-in leads if nobody asked for a page.
  async function firstPage(): Promise<string> {
    try {
      const { user, organization } = await loadMe()
      if (!isDemoAccount(user.email)) return '/'
      const today = todayIn(organization.timezone)
      const search = withPeriod(new URLSearchParams(), lastDays(demoDays, today), today)
      return `/?${search.toString()}`
    } catch {
      // The overview asks again, and says what is wrong if that fails too.
      return '/'
    }
  }

  // Waits for the session, but not for a server that takes long to wake up. Only the
  // first page takes that time.
  let patience: Promise<void> | undefined
  async function startSoon() {
    patience ??= new Promise((resolve) => setTimeout(resolve, noticeAfterMs))
    await Promise.race([session.start(), patience])
  }

  async function requireSession({ request }: LoaderFunctionArgs) {
    const { pathname, search } = new URL(request.url)
    // This is the address people are given, and most of them have no session. The sign-in
    // page says more than a line about waiting, and whoever has one comes back here.
    if (pathname === '/') await startSoon()
    else await session.start()
    try {
      if (session.current().status === 'signedIn') {
        const sessionId = session.id()
        const me = await loadMe()
        return { me, sessionId }
      }
    } catch (error) {
      // The session can end between the two requests.
      if (session.current().status !== 'signedOut') throw error
    }
    const state = session.current()
    const left = state.status === 'signedOut' && state.reason === 'left'
    return replace(signInPath(left ? '/' : pathname + search))
  }

  // For an invite, and for an address that leads nowhere. Neither is a reason to ask
  // for a sign-in.
  async function sessionIfAny(args: LoaderFunctionArgs) {
    try {
      await session.start()
    } catch {
      return null
    }
    return session.current().status === 'signedIn' ? requireSession(args) : null
  }

  // The page shows its form and WakingNotice if this takes long.
  async function requireNoSession({ request }: LoaderFunctionArgs) {
    await startSoon()
    if (session.current().status === 'signedIn') {
      const path = returnPath(new URL(request.url).searchParams)
      return replace(path === '/' ? await firstPage() : path)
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
              path: '/pengaturan',
              lazy: page(async () => {
                const { OrganizationSettings } =
                  await import('../features/settings/OrganizationSettings')
                return <OrganizationSettings api={api} />
              }),
            },
            {
              path: '/pengaturan/anggota',
              lazy: page(async () => {
                const { Members } = await import('../features/settings/Members')
                return <Members api={api} />
              }),
            },
            {
              path: '/pengaturan/api',
              lazy: page(async () => {
                const { ApiKeys } = await import('../features/settings/ApiKeys')
                return <ApiKeys api={api} />
              }),
            },
            {
              path: '/pengaturan/aktivitas',
              lazy: page(async () => {
                const { Activity } = await import('../features/settings/Activity')
                return <Activity api={api} />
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
        {
          path: '/undangan',
          loader: sessionIfAny,
          lazy: page(async () => {
            const { AcceptInvite } = await import('../features/auth/AcceptInvite')
            return <AcceptInvite session={session} />
          }),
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
