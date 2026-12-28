import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import {
  Link,
  NavigationType,
  Outlet,
  ScrollRestoration,
  useLoaderData,
  useLocation,
  useNavigation,
  useNavigationType,
  useOutletContext,
} from 'react-router'

import { Button } from '../components/Button'
import { Logo } from '../components/Logo'
import { Notice } from '../components/Notice'
import type { Api } from '../lib/api/client'
import { signOutFailure } from '../lib/api/failureMessage'
import type { Session } from '../lib/api/session'
import { isDemoAccount } from '../lib/deployment'
import { t, type MessageKey } from '../lib/i18n'
import { reportSearch, reportSearchFromList, withoutDates } from '../features/reports/filters'
import { contentId, focusTitle } from './focusTitle'
import { OrganizationPicker } from './OrganizationPicker'
import { isMe, meQuery } from './queries'
import { pageLayout } from './pageLayout'
import { SlowNotice } from './SlowNotice'
import { Loading } from './StatusPages'
import type { Me, ShellContext, ShellData } from './useMe'

interface Destination {
  path: string
  label: MessageKey
  // Pages that are not in the menu and do not start with this path, but belong to it.
  also?: string[]
  // Hides pages the API would refuse, see docs/authz.md. The API still decides.
  roles?: Me['role'][]
  // These share their source and partner, and the reports their period too.
  shares?: boolean
}

const leadsPath = '/prospek'

const destinations: Destination[] = [
  { path: '/', label: 'overview.title', also: ['/kohort'], shares: true },
  { path: leadsPath, label: 'leads.title', shares: true },
  { path: '/asal-prospek', label: 'comparison.title', shares: true },
  { path: '/respons', label: 'response.title', shares: true },
  { path: '/pengaturan', label: 'settings.title', roles: ['owner', 'admin'] },
]

const sharing = destinations
  .filter(({ shares }) => shares)
  .flatMap(({ path, also = [] }) => [path, ...also])

const isWithin = ({ path, also = [] }: Destination, pathname: string) =>
  pathname === path || also.includes(pathname) || (path !== '/' && pathname.startsWith(`${path}/`))

// What the last report or list of leads was about. Kept here, because the pages in
// between, such as an import, have no period in their address.
function useLastSeen() {
  const { pathname, search } = useLocation()
  const [filters, setFilters] = useState('')
  // Of a report only. Dates that were picked on the list count while the list has them, and
  // afterwards the reports go on where they were.
  const [report, setReport] = useState('')
  const [leads, setLeads] = useState('')
  const isList = pathname === leadsPath
  if (sharing.includes(pathname)) {
    const next = isList ? reportSearchFromList(search, report) : reportSearch(search)
    if (filters !== next) setFilters(next)
    if (!isList && report !== next) setReport(next)
  }
  if (isList && leads !== search) setLeads(search)
  return { filters, leadsPath: leadsPath + leads }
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
      setFailure(signOutFailure(error))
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

// What was loaded for one role may hold more than the next one may see, such as whole phone
// numbers. So nothing of it is left when somebody changes the role of a person with an open page.
function useForgetOnNewRole(role: Me['role']) {
  const queryClient = useQueryClient()
  const loadedFor = useRef(role)
  useEffect(() => {
    if (loadedFor.current === role) return
    loadedFor.current = role
    void queryClient.resetQueries({ predicate: ({ queryKey }) => !isMe(queryKey) })
  }, [queryClient, role])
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
  // Another organization has other sources, so nothing of its filters may be left.
  return (
    <Shell key={me.organization.id} api={api} session={session} loaded={me} sessionId={sessionId} />
  )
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
  useForgetOnNewRole(me.role)

  const [menuOpen, setMenuOpen] = useState(false)
  const menuId = useId()
  const menuButton = useRef<HTMLButtonElement>(null)

  const { hash, key, pathname } = useLocation()
  const coming = useNavigation().location?.pathname
  const lastSeen = useLastSeen()
  // On the first page of a visit the focus stays at the top. After that a new shell means
  // that a link led here from outside of it, such as from an address that does not exist.
  const first = useOutletContext<string>()
  const arrived = useNavigationType() !== NavigationType.Pop && key !== first
  const shownPath = useRef(arrived ? undefined : pathname)
  useEffect(() => {
    if (shownPath.current === pathname) return
    shownPath.current = pathname
    // By now the code of the page has arrived and its title is there. A link can also lead to
    // a part of the page, which has taken the focus itself.
    if (hash === '' || document.activeElement?.id !== hash.slice(1)) focusTitle()
  }, [pathname, hash])

  return (
    // Menu and content keep their widths and stand in the middle of a wide screen together.
    <div className="lg:mx-auto lg:flex lg:max-w-388">
      <a
        href={`#${contentId}`}
        className="sr-only rounded-unsur bg-aksen font-semibold text-kartu focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10 focus:px-4 focus:py-2"
      >
        {t('nav.skip')}
      </a>
      <header className="px-4 pt-4 sm:px-6 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-68 lg:shrink-0 lg:flex-col lg:gap-6 lg:overflow-y-auto lg:px-4 lg:py-7">
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3 lg:px-2.5">
            <Logo />
            <div className="min-w-0">
              <p className="text-title wrap-anywhere">{me.organization.name}</p>
              <p className="text-label text-redup">
                {t(isDemoAccount(me.user.email) ? 'demo.note' : 'app.name')}
              </p>
            </div>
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
          className={`${menuOpen ? 'flex' : 'hidden'} flex-col gap-6 pt-4 max-lg:pb-4 lg:flex lg:grow lg:justify-between lg:pt-0`}
        >
          <div className="flex flex-col gap-5">
            <OrganizationPicker
              api={api}
              session={session}
              sessionId={sessionId}
              organizationId={me.organization.id}
            />
            <nav aria-label={t('nav.label')}>
              <ul className="grid gap-x-3 gap-y-0.5 sm:max-lg:grid-cols-3">
                {destinations
                  .filter(({ roles }) => roles?.includes(me.role) ?? true)
                  .map((destination) => {
                    const { path, label, shares } = destination
                    const here = isWithin(destination, pathname)
                    const pending = !here && coming !== undefined && isWithin(destination, coming)
                    const shared =
                      path === leadsPath ? withoutDates(lastSeen.filters) : lastSeen.filters
                    return (
                      <li key={path}>
                        <Link
                          to={{
                            pathname: path,
                            search: shares === true ? shared : '',
                          }}
                          // On the pages below it the item is marked too, but it leads elsewhere.
                          aria-current={here ? (path === pathname ? 'page' : 'true') : undefined}
                          onClick={() => {
                            if (!menuOpen) return
                            setMenuOpen(false)
                            // The link disappears with the menu. The focus waits on the
                            // button until the page is there: going to the content now
                            // would read out the page that is about to go.
                            if (path === pathname) focusTitle()
                            else menuButton.current?.focus({ preventScroll: true })
                          }}
                          // Dashed while the code of the page is on its way, like a busy button.
                          className={`flex min-h-10 items-center rounded-unsur border px-3.5 transition-colors hover:text-tinta hover:underline hover:underline-offset-2 max-md:min-h-11 ${here ? 'bg-kartu font-semibold text-tinta' : 'text-sekunder'} ${pending ? 'border-dashed border-tepi' : 'border-transparent'}`}
                        >
                          {t(label)}
                        </Link>
                      </li>
                    )
                  })}
              </ul>
            </nav>
          </div>
          <div className="flex flex-col gap-3 px-3.5">
            <div>
              <p className="font-semibold wrap-break-word">{me.user.display_name}</p>
              <p className="text-label wrap-break-word text-redup">{me.user.email}</p>
              <p className="text-label text-redup">{t(`role.${me.role}`)}</p>
            </div>
            <SignOut session={session} />
          </div>
        </div>
      </header>
      <main
        id={contentId}
        tabIndex={-1}
        className="flex max-w-7xl min-w-0 grow flex-col gap-4.5 px-4 py-6 outline-none sm:px-6 lg:py-7 lg:pr-8 lg:pl-2"
      >
        <SlowNotice />
        <Outlet context={{ me, sessionId, leadsPath: lastSeen.leadsPath } satisfies ShellContext} />
      </main>
      <ScrollRestoration />
    </div>
  )
}
