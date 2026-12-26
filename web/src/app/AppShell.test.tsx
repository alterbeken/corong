import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { t } from '../lib/i18n'
import { biliar, FakeApi, owner, problem } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { apiUrl, server } from '../test/server'

let fake: FakeApi

beforeEach(() => {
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
      t('funnel.title'),
      t('speed.title'),
      t('comparison.title'),
      t('timing.title'),
      t('cohorts.title'),
      t('leads.title'),
      t('import.title'),
      t('reference.title'),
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
      t('funnel.title'),
      t('speed.title'),
      t('comparison.title'),
      t('timing.title'),
      t('cohorts.title'),
      t('leads.title'),
      t('reference.title'),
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
