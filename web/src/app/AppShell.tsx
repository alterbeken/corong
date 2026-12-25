import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import {
  NavigationType,
  NavLink,
  Outlet,
  ScrollRestoration,
  useLoaderData,
  useLocation,
  useNavigationType,
} from 'react-router'

import { Button } from '../components/Button'
import { Notice } from '../components/Notice'
import type { Api } from '../lib/api/client'
import { ApiError } from '../lib/api/errors'
import { failureMessage } from '../lib/api/failureMessage'
import type { Session } from '../lib/api/session'
import { t, type MessageKey } from '../lib/i18n'
import { reportSearch } from '../features/reports/filters'
import { OrganizationPicker } from './OrganizationPicker'
import { meQuery } from './queries'
import { pageLayout } from './pageLayout'
import { Loading } from './StatusPages'
import type { Me, ShellData } from './useMe'

interface Destination {
  path: string
  label: MessageKey
  // Hides pages the API would refuse, see docs/authz.md. The API still decides.
  roles?: Me['role'][]
  // Reports share their filters.
  report?: boolean
}

const destinations: Destination[] = [
  { path: '/', label: 'overview.title', report: true },
  { path: '/corong', label: 'funnel.title', report: true },
  { path: '/kecepatan', label: 'speed.title', report: true },
  { path: '/perbandingan', label: 'comparison.title', report: true },
  { path: '/waktu', label: 'timing.title', report: true },
  { path: '/kohort', label: 'cohorts.title', report: true },
  { path: '/prospek', label: 'leads.title' },
  { path: '/impor', label: 'import.title', roles: ['owner', 'admin'] },
  { path: '/sumber', label: 'reference.title' },
  { path: '/pengaturan', label: 'settings.title', roles: ['owner', 'admin'] },
]

const contentId = 'isi'

// The title says which page this is. Screen readers read out what gets the focus.
function focusTitle(content: HTMLElement | null) {
  const title = content?.querySelector('h1')
  if (title) title.tabIndex = -1
  ;(title ?? content)?.focus({ preventScroll: true })
}

function SignOut({ session }: { session: Session }) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string>()

  async function signOut() {
    setBusy(true)
    setFailure(undefined)
    try {
      await session.signOut()
    } catch (error) {
      const tooMany = error instanceof ApiError && error.status === 429
      setFailure(tooMany ? failureMessage(error) : t('signOut.failed'))
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="secondary" busy={busy} onClick={() => void signOut()}>
        {t(busy ? 'signOut.busy' : 'signOut.action')}
      </Button>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
    </div>
  )
}

interface ShellProps {
  api: Api
  session: Session
}

export function AppShell({ api, session }: ShellProps) {
  const { me, sessionId } = useLoaderData<ShellData>()
  const currentId = useSyncExternalStore(session.subscribe, session.id)
  // Until the loader has run again, everything on the page belongs to the
  // previous session. A click on it would act for the new one.
  if (sessionId !== currentId) return <Loading />
  return <Shell api={api} session={session} loaded={me} sessionId={sessionId} />
}

export function ShellIfSignedIn(props: ShellProps) {
  if (useLoaderData<ShellData | null>() !== null) return <AppShell {...props} />
  return (
    <main className={pageLayout}>
      <Outlet />
    </main>
  )
}

function Shell({
  api,
  session,
  loaded,
  sessionId,
}: ShellProps & { loaded: Me; sessionId: string | undefined }) {
  // Always asked again when the window gets focus, so a tab left open notices
  // a new role or a sign-out elsewhere.
  const { data: me = loaded } = useQuery({ ...meQuery(api), refetchOnWindowFocus: 'always' })

  const [menuOpen, setMenuOpen] = useState(false)
  const menuId = useId()
  const menuButton = useRef<HTMLButtonElement>(null)

  const { pathname, search } = useLocation()
  const onReport = destinations.some(({ path, report }) => report === true && path === pathname)
  const content = useRef<HTMLElement>(null)
  // On the first page of a visit the focus stays at the top. After that a new shell means
  // that a link led here from outside of it, such as from an address that does not exist.
  const arrived = useNavigationType() !== NavigationType.Pop
  const shownPath = useRef(arrived ? undefined : pathname)
  useEffect(() => {
    if (shownPath.current === pathname) return
    shownPath.current = pathname
    // By now the code of the page has arrived and its title is there.
    focusTitle(content.current)
  }, [pathname])

  return (
    <div className="lg:flex">
      <a
        href={`#${contentId}`}
        className="rounded-nota sr-only bg-tinta font-semibold text-kertas focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10 focus:px-3.5 focus:py-1.5"
      >
        {t('nav.skip')}
      </a>
      <header className="border-b border-tinta px-4 py-3 sm:px-6 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col lg:gap-6 lg:overflow-y-auto lg:border-r lg:border-b-0 lg:py-6">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-title font-bold wrap-break-word font-stretch-semi-expanded">
              {me.organization.name}
            </p>
            <p className="text-label text-karbon">{t('app.name')}</p>
          </div>
          <div className="shrink-0 lg:hidden">
            <Button
              ref={menuButton}
              variant="secondary"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              onClick={() => {
                setMenuOpen(!menuOpen)
              }}
            >
              {t(menuOpen ? 'nav.close' : 'nav.open')}
            </Button>
          </div>
        </div>
        <div
          id={menuId}
          className={`${menuOpen ? 'flex' : 'hidden'} flex-col gap-6 pt-4 lg:flex lg:grow lg:justify-between lg:pt-0`}
        >
          <div className="flex flex-col gap-6">
            <OrganizationPicker
              api={api}
              session={session}
              sessionId={sessionId}
              organizationId={me.organization.id}
            />
            <nav aria-label={t('nav.label')}>
              <ul className="flex flex-col gap-1">
                {destinations
                  .filter(({ roles }) => roles?.includes(me.role) ?? true)
                  .map(({ path, label, report }) => (
                    <li key={path}>
                      <NavLink
                        to={{
                          pathname: path,
                          search: report === true && onReport ? reportSearch(search) : '',
                        }}
                        end={path === '/'}
                        onClick={() => {
                          if (!menuOpen) return
                          setMenuOpen(false)
                          // The link disappears with the menu. The focus waits on the
                          // button until the page is there: going to the content now
                          // would read out the page that is about to go.
                          if (path === pathname) focusTitle(content.current)
                          else menuButton.current?.focus({ preventScroll: true })
                        }}
                        // Dashed while the code of the page is on its way, like a busy button.
                        className={({ isPending }) =>
                          `flex min-h-9 max-md:min-h-11 items-center border-l-2 px-2.5 hover:underline hover:underline-offset-2 aria-[current=page]:border-tinta aria-[current=page]:font-semibold ${isPending ? 'border-dashed border-karbon' : 'border-transparent'}`
                        }
                      >
                        {t(label)}
                      </NavLink>
                    </li>
                  ))}
              </ul>
            </nav>
          </div>
          <div className="flex flex-col gap-3">
            <div>
              <p className="font-semibold wrap-break-word">{me.user.display_name}</p>
              <p className="text-label wrap-break-word text-karbon">{me.user.email}</p>
              <p className="text-label text-karbon">{t(`role.${me.role}`)}</p>
            </div>
            <SignOut session={session} />
          </div>
        </div>
      </header>
      <main
        id={contentId}
        ref={content}
        tabIndex={-1}
        className="flex min-w-0 grow flex-col gap-6 px-4 py-6 outline-none sm:px-6"
      >
        <Outlet context={{ me, sessionId } satisfies ShellData} />
      </main>
      <ScrollRestoration />
    </div>
  )
}
