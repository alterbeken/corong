import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { t } from '../lib/i18n'
import { stopClock } from '../test/clock'
import { biliar, FakeApi, owner, problem } from '../test/fakeApi'
import { instagram } from '../test/leads'
import { renderApp } from '../test/renderApp'
import { apiUrl, server } from '../test/server'

let fake: FakeApi

beforeEach(() => {
  stopClock()
  localStorage.clear()
  fake = new FakeApi()
  server.use(...fake.handlers)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const nav = () => screen.getByRole('navigation', { name: t('nav.label') })
const linkNames = () =>
  within(nav())
    .getAllByRole('link')
    .map((link) => link.textContent)

describe('app shell', () => {
  it('shows the organization, the person and their role', async () => {
    fake.signedInBefore()
    renderApp('/')
    await heading(t('overview.title'))

    const header = within(screen.getByRole('banner'))
    expect(header.getByText(owner.organization.name)).toBeInTheDocument()
    expect(header.getByText(owner.user.display_name)).toBeInTheDocument()
    expect(header.getByText(t('role.owner'))).toBeInTheDocument()
    expect(linkNames()).toEqual([
      t('overview.title'),
      t('leads.title'),
      t('comparison.title'),
      t('response.title'),
      t('settings.title'),
    ])
    expect(within(nav()).getByRole('link', { current: 'page' })).toHaveTextContent(
      t('overview.title'),
    )
  })

  it.each([
    ['the demo account', owner.user.email, 1],
    ['everyone else', 'akuntan@renovasi.example', 0],
    ['anyone where there is no demo', '', 0],
  ])('says that the data is made up to %s', async (_, demoEmail, times) => {
    vi.stubEnv('VITE_DEMO_EMAIL', demoEmail)
    vi.stubEnv('VITE_DEMO_PASSWORD', 'lihat lihat saja dulu')
    fake.signedInBefore()
    renderApp('/')
    await heading(t('overview.title'))
    const header = within(screen.getByRole('banner'))
    expect(header.getByText(owner.organization.name)).toBeInTheDocument()
    expect(header.queryAllByText(t('demo.note'))).toHaveLength(times)
  })

  it('does not offer viewers what the API would refuse', async () => {
    fake.signedInBefore({ ...owner, role: 'viewer' })
    renderApp('/')
    await heading(t('overview.title'))

    expect(linkNames()).toEqual([
      t('overview.title'),
      t('leads.title'),
      t('comparison.title'),
      t('response.title'),
    ])
  })

  it('closes the menu and moves focus to the title once the new page is there', async () => {
    fake.signedInBefore()
    renderApp('/')
    await heading(t('overview.title'))

    const menu = screen.getByRole('button', { name: t('nav.open') })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(within(nav()).getByRole('link', { name: t('settings.title') }))
    expect(menu).toHaveFocus()

    const title = await heading(t('settings.organizationTitle'))
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => {
      expect(title).toHaveFocus()
    })
    expect(document.title).toContain(t('settings.organizationTitle'))
  })

  it('moves focus out of the menu when the page is already open', async () => {
    fake.signedInBefore()
    renderApp('/')
    await heading(t('overview.title'))
    fireEvent.click(screen.getByRole('button', { name: t('nav.open') }))
    const link = within(nav()).getByRole('link', { name: t('overview.title') })
    link.focus()
    fireEvent.click(link)

    const title = await heading(t('overview.title'))
    await waitFor(() => {
      expect(title).toHaveFocus()
    })
  })

  it.each(['/', '/sumber', '/corong'])(
    'leaves the focus at the top on the first page of a visit: %s',
    async (path) => {
      fake.signedInBefore()
      renderApp(path)
      await screen.findByRole('heading', { level: 1 })
      expect(document.body).toHaveFocus()
      // The next one gets it, as always.
      fireEvent.click(within(nav()).getByRole('link', { name: t('response.title') }))
      const title = await screen.findByRole('heading', { level: 1, name: t('response.title') })
      await waitFor(() => {
        expect(title).toHaveFocus()
      })
    },
  )

  it('moves focus to the title of a page opened from an address that does not exist', async () => {
    fake.signedInBefore()
    renderApp('/tidak-ada')
    const link = await screen.findByRole('link', { name: t('leads.title') })
    expect(document.body).toHaveFocus()
    fireEvent.click(link)
    const title = await heading(t('leads.title'))
    await waitFor(() => {
      expect(title).toHaveFocus()
    })
  })

  it('goes to a plain sign-in page after signing out', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/pengaturan')
    await heading(t('settings.organizationTitle'))
    fireEvent.click(screen.getByRole('button', { name: t('signOut.action') }))

    await heading(t('signIn.title'))
    expect(address()).toBe('/masuk')
    expect(screen.queryByText(t('signIn.expired'))).not.toBeInTheDocument()
  })

  it('says so when signing out did not work', async () => {
    fake.signedInBefore()
    renderApp('/')
    await heading(t('overview.title'))
    server.use(http.post(apiUrl('/api/v1/auth/logout'), () => HttpResponse.error()))
    fireEvent.click(screen.getByRole('button', { name: t('signOut.action') }))

    expect(await screen.findByRole('alert')).toHaveTextContent(t('signOut.failed'))
    expect(screen.getByRole('button', { name: t('signOut.action') })).toBeEnabled()
  })
})

describe('the menu', () => {
  const link = (name: string) => within(nav()).getByRole('link', { name })
  const go = async (name: string, title = name) => {
    fireEvent.click(link(name))
    await heading(title)
  }

  it.each([
    ['/kohort', 'cohorts.title', 'overview.title'],
    ['/prospek/baru', 'newLead.title', 'leads.title'],
    ['/prospek/impor', 'import.title', 'leads.title'],
    ['/pengaturan/sumber', 'reference.title', 'settings.title'],
    ['/pengaturan/anggota', 'members.pageTitle', 'settings.title'],
    ['/pengaturan/aktivitas', 'activity.title', 'settings.title'],
  ] as const)('marks the item that %s belongs to', async (path, title, item) => {
    fake.signedInBefore()
    renderApp(path)
    await heading(t(title))
    const marked = within(nav())
      .getAllByRole('link')
      .filter((one) => one.hasAttribute('aria-current'))
    expect(marked).toEqual([link(t(item))])
    // The item itself leads to another page.
    expect(marked[0]).toHaveAttribute('aria-current', 'true')
  })

  const period = 'from=2026-01-01&to=2026-03-31'

  it('keeps the period on the way through pages without one', async () => {
    fake.signedInBefore()
    const { address } = renderApp(`/kohort?${period}&metric=win_rate`)
    await heading(t('cohorts.title'))
    await go(t('settings.title'), t('settings.organizationTitle'))
    expect(address()).toBe('/pengaturan')
    await go(t('comparison.title'))
    expect(address()).toBe(`/asal-prospek?${period}`)
  })

  it('opens the list of leads with all time, and the reports keep their period', async () => {
    fake.signedInBefore()
    const { address } = renderApp(`/?${period}&source_id=${instagram.id}`)
    await heading(t('overview.title'))
    await go(t('leads.title'))
    expect(address()).toBe(`/prospek?source_id=${instagram.id}`)
    // What is picked on the list counts for the reports too.
    fireEvent.click(screen.getByRole('button', { name: t('filter.clear') }))
    await waitFor(() => {
      expect(address()).toBe('/prospek')
    })
    await go(t('response.title'))
    expect(address()).toBe(`/respons?${period}`)
  })

  it('goes back to the period of the reports once the list is about all time again', async () => {
    fake.signedInBefore()
    const { address } = renderApp(`/?${period}`)
    await heading(t('overview.title'))
    await go(t('leads.title'))
    fireEvent.click(await screen.findByRole('button', { name: 'Q2' }))
    await waitFor(() => {
      expect(address()).toBe('/prospek?from=2026-04-01&to=2026-06-30')
    })
    expect(link(t('response.title'))).toHaveAttribute(
      'href',
      '/respons?from=2026-04-01&to=2026-06-30',
    )
    fireEvent.click(screen.getByRole('button', { name: t('period.all') }))
    await waitFor(() => {
      expect(address()).toBe('/prospek')
    })
    await go(t('response.title'))
    expect(address()).toBe(`/respons?${period}`)
  })

  it('leaves the period of a report behind on the list too', async () => {
    fake.signedInBefore()
    // As after a click on a number of a report.
    const { address } = renderApp(`/prospek?${period}&stage=new`)
    await heading(t('leads.title'))
    fireEvent.click(link(t('leads.title')))
    await waitFor(() => {
      expect(address()).toBe('/prospek')
    })
  })

  it('starts from the list of leads as well', async () => {
    fake.signedInBefore()
    const { address } = renderApp(`/prospek?stage=won&${period}`)
    await heading(t('leads.title'))
    await go(t('settings.title'), t('settings.organizationTitle'))
    await go(t('overview.title'))
    expect(address()).toBe(`/?${period}`)
  })

  it('keeps dates of the list that a report cannot use', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/prospek?to=2026-01-31')
    await heading(t('leads.title'))
    await go(t('overview.title'))
    expect(
      screen.getByText(t('period.unusableNoStart', { quarter: 'Q4 2026' })),
    ).toBeInTheDocument()
    await go(t('leads.title'))
    expect(address()).toBe('/prospek')
  })

  it('writes no period down when nobody picked one', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/')
    await heading(t('overview.title'))
    await go(t('leads.title'))
    expect(address()).toBe('/prospek')
    await go(t('response.title'))
    expect(address()).toBe('/respons')
  })

  it('forgets a period that was cleared', async () => {
    fake.signedInBefore()
    const { address } = renderApp(`/kohort?${period}`)
    await heading(t('cohorts.title'))
    fireEvent.click(screen.getByRole('button', { name: t('filter.clear') }))
    await waitFor(() => {
      expect(address()).toBe('/kohort')
    })
    await go(t('settings.title'), t('settings.organizationTitle'))
    await go(t('response.title'))
    expect(address()).toBe('/respons')
  })
})

describe('signing out too often', () => {
  it('says how long to wait and stays signed in', async () => {
    fake.signedInBefore()
    renderApp('/')
    await heading(t('overview.title'))
    server.use(
      http.post(apiUrl('/api/v1/auth/logout'), () =>
        problem(429, undefined, { 'Retry-After': '3' }),
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: t('signOut.action') }))

    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.tooMany', { seconds: 3 }))
    expect(screen.getByRole('button', { name: t('signOut.action') })).toBeEnabled()
  })
})

describe('several organizations', () => {
  const picker = () => screen.findByRole('button', { name: t('organizations.switch') })

  it('offers no switch to someone with one organization', async () => {
    fake.signedInBefore()
    const { queryClient } = renderApp('/')
    await heading(t('overview.title'))
    await waitFor(() => {
      expect(queryClient.getQueryData(['organizations'])).toHaveLength(1)
    })
    expect(screen.queryByText(t('organizations.switch'))).not.toBeInTheDocument()
  })

  it('switches, forgets the data of the previous one and opens the first page', async () => {
    fake.signedInBefore()
    fake.others = [biliar]
    const { address, queryClient } = renderApp('/pengaturan')
    await heading(t('settings.organizationTitle'))
    queryClient.setQueryData(['leads', 'detail', 'x'], 'milik Renovasi Rapi')
    fireEvent.click(await picker())
    fireEvent.click(await screen.findByRole('button', { name: /Biliar 88/ }))

    await heading(t('overview.title'))
    expect(address()).toBe('/')
    const header = within(screen.getByRole('banner'))
    expect(header.getAllByText('Biliar 88')[0]).toBeInTheDocument()
    expect(header.getByText(t('role.admin'))).toBeInTheDocument()
    expect(queryClient.getQueryData(['leads', 'detail', 'x'])).toBeUndefined()
    fireEvent.click(await picker())
    expect(await screen.findByRole('button', { name: /Renovasi Rapi/ })).toBeInTheDocument()
  })

  it('does not take the filters along to another organization', async () => {
    fake.signedInBefore()
    fake.others = [biliar]
    const { address } = renderApp('/asal-prospek?from=2026-01-01&to=2026-03-31')
    await heading(t('comparison.title'))
    fireEvent.click(await picker())
    fireEvent.click(await screen.findByRole('button', { name: /Biliar 88/ }))
    await heading(t('overview.title'))
    expect(address()).toBe('/')
    fireEvent.click(within(nav()).getByRole('link', { name: t('comparison.title') }))
    await heading(t('comparison.title'))
    expect(address()).toBe('/asal-prospek')
  })

  it('says so when the person was removed there meanwhile', async () => {
    fake.signedInBefore()
    fake.others = [biliar]
    renderApp('/')
    fireEvent.click(await picker())
    const other = await screen.findByRole('button', { name: /Biliar 88/ })
    fake.others = []
    fireEvent.click(other)

    expect(await screen.findByText(t('organizations.gone'))).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).getByText('Renovasi Rapi')).toBeInTheDocument()
  })

  it('asks for a sign-in when the session has ended', async () => {
    fake.signedInBefore()
    fake.others = [biliar]
    renderApp('/')
    fireEvent.click(await picker())
    const other = await screen.findByRole('button', { name: /Biliar 88/ })
    fake.revokeSessions()
    fireEvent.click(other)

    await heading(t('signIn.title'))
    expect(await screen.findByText(t('signIn.expired'))).toBeInTheDocument()
  })
})
