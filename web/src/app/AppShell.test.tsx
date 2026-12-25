import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { t } from '../lib/i18n'
import { FakeApi, owner, problem } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { apiUrl, server } from '../test/server'

let fake: FakeApi

beforeEach(() => {
  localStorage.clear()
  fake = new FakeApi()
  server.use(...fake.handlers)
})

const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const nav = () => screen.getByRole('navigation', { name: t('nav.label') })
const linkNames = () =>
  within(nav())
    .getAllByRole('link')
    .map((link) => link.textContent)

const members = [
  { user: owner.user, role: 'owner', joined_at: '2026-12-01T18:30:00Z' },
  {
    user: { ...owner.user, id: 'b', email: 'dewi@renovasirapi.id', display_name: 'Dewi Lestari' },
    role: 'viewer',
    joined_at: '2026-12-09T03:00:00Z',
  },
]
const membersUrl = apiUrl('/api/v1/org/members')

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
      t('members.title'),
    ])
    expect(within(nav()).getByRole('link', { current: 'page' })).toHaveTextContent(
      t('overview.title'),
    )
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
    server.use(http.get(membersUrl, () => HttpResponse.json({ items: members })))
    renderApp('/')
    await heading(t('overview.title'))

    const menu = screen.getByRole('button', { name: t('nav.open') })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(within(nav()).getByRole('link', { name: t('members.title') }))
    expect(menu).toHaveFocus()

    const title = await heading(t('members.title'))
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => {
      expect(title).toHaveFocus()
    })
    expect(document.title).toContain(t('members.title'))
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
    server.use(http.get(membersUrl, () => HttpResponse.json({ items: members })))
    const { address } = renderApp('/anggota')
    await heading(t('members.title'))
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

describe('member list', () => {
  it('lists members with dates in the timezone of the organization', async () => {
    fake.signedInBefore()
    server.use(http.get(membersUrl, () => HttpResponse.json({ items: members })))
    renderApp('/anggota')

    const row = await screen.findByRole('row', { name: /Sari Wulandari/ })
    // 18.30 UTC is already the next day in Jakarta.
    expect(row).toHaveTextContent('2 Des 2026')
    expect(screen.getByRole('row', { name: /Dewi Lestari/ })).toHaveTextContent(t('role.viewer'))
  })

  it('explains the refusal to a viewer who opens the address', async () => {
    fake.signedInBefore({ ...owner, role: 'viewer' })
    server.use(http.get(membersUrl, () => problem(403)))
    renderApp('/anggota')

    expect(await screen.findByText(t('members.forbidden'))).toBeInTheDocument()
  })

  it('disappears when the role no longer allows it', async () => {
    fake.signedInBefore()
    let role = 'admin'
    server.use(
      http.get(membersUrl, () =>
        role === 'admin' ? HttpResponse.json({ items: members }) : problem(403),
      ),
    )
    const { queryClient } = renderApp('/anggota')
    await screen.findByRole('table')

    role = 'viewer'
    await act(() => queryClient.invalidateQueries({ queryKey: ['members'] }))

    expect(await screen.findByText(t('members.forbidden'))).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('can be loaded again after a failure', async () => {
    fake.signedInBefore()
    let broken = true
    server.use(
      http.get(membersUrl, () => (broken ? problem(404) : HttpResponse.json({ items: members }))),
    )
    renderApp('/anggota')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))

    broken = false
    fireEvent.click(screen.getByRole('button', { name: t('action.retry') }))
    await waitFor(() => {
      expect(screen.getByRole('table')).toBeInTheDocument()
    })
  })
})
