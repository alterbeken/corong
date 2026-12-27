import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { t } from '../lib/i18n'
import { FakeApi, owner, password, problem } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { apiUrl, server } from '../test/server'

const credentials = { email: owner.user.email, password }

let fake: FakeApi

beforeEach(() => {
  localStorage.clear()
  fake = new FakeApi()
  server.use(...fake.handlers)
})

const heading = (name: string) => screen.findByRole('heading', { level: 1, name })

describe('routes', () => {
  it('sends a visitor without a session to the sign-in page', async () => {
    const { address } = renderApp('/')

    await heading(t('signIn.title'))
    expect(address()).toBe('/masuk')
  })

  it('opens the app for someone who signed in earlier', async () => {
    fake.signedInBefore()
    renderApp('/')

    await screen.findByText(owner.organization.name)
    expect(fake.authorized, 'the refresh already said who it is').toEqual([])
  })

  it('takes over a role that changed while the page was open', async () => {
    fake.signedInBefore()
    const { api } = renderApp('/')
    await screen.findByText(t('role.owner'))

    fake.changeRole('viewer')
    fake.expireAccessTokens()
    // The next request of any page gets a new access token.
    await act(() => api.GET('/api/v1/me/organizations'))

    expect(await screen.findByText(t('role.viewer'))).toBeInTheDocument()
    expect(fake.authorized).toEqual([])
  })

  it('goes back to the requested page after signing in', async () => {
    const { address, session } = renderApp('/?sumber=iklan')
    await heading(t('signIn.title'))
    expect(address()).toBe('/masuk?ke=%2F%3Fsumber%3Diklan')

    await act(() => session.signIn(credentials))

    await screen.findByText(owner.organization.name)
    expect(address()).toBe('/?sumber=iklan')
  })

  it.each([
    ['/perbandingan?sort_source=-win_rate', '/asal-prospek?sort_source=-win_rate'],
    ['/kecepatan?from=2026-07-01&to=2026-09-30', '/respons?from=2026-07-01&to=2026-09-30'],
    ['/waktu', '/respons'],
    ['/corong?from=2026-07-01&to=2026-09-30', '/?from=2026-07-01&to=2026-09-30'],
    ['/sumber', '/pengaturan/sumber'],
    ['/impor', '/prospek/impor'],
    [
      '/impor/0197a1c0-0000-7000-8000-0000000000e1',
      '/prospek/impor/0197a1c0-0000-7000-8000-0000000000e1',
    ],
  ])('opens %s at its new address, and does not come back to the old one', async (old, now) => {
    fake.signedInBefore()
    const { address, router } = renderApp(old, ['/pengaturan'])
    await screen.findByRole('navigation', { name: t('nav.label') })
    expect(address()).toBe(now)

    await act(() => router.navigate(-1))
    await heading(t('settings.organizationTitle'))
    expect(address()).toBe('/pengaturan')
  })

  it('remembers the new address of an old one for after signing in', async () => {
    const { address, session } = renderApp('/kecepatan?from=2026-07-01&to=2026-09-30')
    await heading(t('signIn.title'))
    await act(() => session.signIn(credentials))

    await heading(t('response.title'))
    expect(address()).toBe('/respons?from=2026-07-01&to=2026-09-30')
  })

  it('still knows an old address that was kept in one of the sign-in page', async () => {
    const { address, session } = renderApp('/masuk?ke=%2Fperbandingan%3Fsort_source%3Dname')
    await heading(t('signIn.title'))
    await act(() => session.signIn(credentials))

    await heading(t('comparison.title'))
    expect(address()).toBe('/asal-prospek?sort_source=name')
  })

  it('keeps signed-in people away from the sign-in page', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/masuk?ke=//example.com')

    await screen.findByText(owner.organization.name)
    expect(address()).toBe('/')
  })

  it('shows the other person after another tab changed the session', async () => {
    fake.signedInBefore()
    const { api } = renderApp('/')
    await screen.findByText(owner.organization.name)

    fake.signedInBefore({
      ...owner,
      organization: { ...owner.organization, name: 'Bilyar Sudirman' },
    })
    await act(() => api.GET('/api/v1/me'))

    await screen.findByText('Bilyar Sudirman')
  })

  it('takes the previous person off the screen before the next one is loaded', async () => {
    fake.signedInBefore()
    const { api } = renderApp('/')
    await screen.findByText(owner.user.display_name)

    let answer: () => void = () => undefined
    const held = new Promise<undefined>((resolve) => {
      answer = () => {
        resolve(undefined)
      }
    })
    server.use(
      http.get(apiUrl('/api/v1/me'), () => held),
      http.get(apiUrl('/api/v1/org'), () => new HttpResponse(null, { status: 401 })),
    )
    fake.signedInBefore({ ...owner, user: { ...owner.user, display_name: 'I Made Arnawa' } })
    await act(() => api.GET('/api/v1/org'))

    expect(screen.queryByText(owner.user.display_name)).not.toBeInTheDocument()
    // Without an answer of its own the held handler passes the request on.
    answer()
    await screen.findByText('I Made Arnawa')
  })

  it('returns to the sign-in page when the session ends', async () => {
    fake.signedInBefore()
    const { address, api } = renderApp('/?sumber=iklan')
    await screen.findByText(owner.organization.name)

    fake.revokeSessions()
    await act(() => api.GET('/api/v1/me'))

    await heading(t('signIn.title'))
    expect(address()).toBe('/masuk?ke=%2F%3Fsumber%3Diklan')
    expect(screen.getByRole('status')).toHaveTextContent(t('signIn.expired'))
  })

  it('offers another try when the server cannot be reached', async () => {
    fake.signedInBefore()
    server.use(
      http.post(apiUrl('/api/v1/auth/refresh'), () => HttpResponse.error(), { once: true }),
    )
    renderApp('/')

    await heading(t('loadFailed.title'))
    fireEvent.click(screen.getByRole('button', { name: t('action.retry') }))
    // The unanswered request makes the next one wait for a second.
    await screen.findByText(owner.organization.name, undefined, { timeout: 3_000 })
  })

  it('says how long to wait when too many pages were loaded', async () => {
    fake.signedInBefore()
    server.use(
      http.post(
        apiUrl('/api/v1/auth/refresh'),
        () => problem(429, undefined, { 'Retry-After': '12' }),
        { once: true },
      ),
    )
    renderApp('/')

    await heading(t('loadFailed.title'))
    expect(screen.getByText(t('failure.tooMany', { seconds: 12 }))).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t('action.retry') }))
    await screen.findByText(owner.organization.name)
  })

  it('keeps the navigation around a page that does not exist', async () => {
    fake.signedInBefore()
    renderApp('/tidak-ada')

    await heading(t('notFound.title'))
    expect(screen.getByRole('navigation', { name: t('nav.label') })).toBeInTheDocument()
    expect(screen.getAllByRole('main')).toHaveLength(1)
  })

  it('says when a page does not exist, without asking for a sign-in', async () => {
    renderApp('/tidak-ada')

    await heading(t('notFound.title'))
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(document.title).toContain(t('notFound.title'))
    })
  })
})
