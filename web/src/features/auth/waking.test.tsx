import { fireEvent, screen, waitFor } from '@testing-library/react'
import { delay, http } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { t } from '../../lib/i18n'
import { createApi } from '../../lib/api/client'
import { FakeApi, owner, password, problem } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'

// A server that takes two minutes to wake up, in a fraction of a second.
const { limits } = vi.hoisted(() => ({
  limits: { noticeAfterMs: 30, wakingMs: 2_000, askAgainMs: 20 },
}))
vi.mock('../../lib/patience', () => limits)

let fake: FakeApi
let awake: () => void

const refreshUrl = apiUrl('/api/v1/auth/refresh')
const loginUrl = apiUrl('/api/v1/auth/login')
const asleep = () => problem(502, undefined, { 'Retry-After': '5' })

// Until awake is called these addresses answer as the proxy does.
function sleepAt(...urls: string[]) {
  let sleeping = true
  let asked = 0
  awake = () => {
    sleeping = false
  }
  server.use(
    ...urls.map((url) =>
      http.post(url, async () => {
        if (!sleeping) return undefined
        asked += 1
        // The page must have given up waiting before the first answer.
        await delay(limits.noticeAfterMs * 3)
        return asleep()
      }),
    ),
  )
  return () => asked
}

beforeEach(() => {
  localStorage.clear()
  limits.askAgainMs = 20
  fake = new FakeApi()
  server.use(...fake.handlers)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const heading = (name: string) => screen.findByRole('heading', { level: 1, name })

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText(t('field.email')), { target: { value: owner.user.email } })
  fireEvent.change(screen.getByLabelText(t('field.password')), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: t('signIn.submit') }))
}

describe('a server that is still waking up', () => {
  it('does not keep the sign-in page from showing', async () => {
    const asked = sleepAt(refreshUrl)
    renderApp('/masuk')
    await heading(t('signIn.title'))
    expect(await screen.findByText(t('waking'))).toBeInTheDocument()

    await waitFor(() => {
      expect(asked()).toBeGreaterThan(1)
    })
    awake()
    await waitFor(() => {
      expect(screen.queryByText(t('waking'))).not.toBeInTheDocument()
    })
    fillAndSubmit()
    await screen.findByText(owner.organization.name)
  })

  it('lets whoever has a session through once it answers', async () => {
    fake.signedInBefore()
    sleepAt(refreshUrl)
    const { address } = renderApp('/masuk?ke=%2Fkohort')
    await screen.findByText(t('waking'))
    awake()

    await screen.findByText(owner.organization.name)
    expect(address()).toBe('/kohort')
  })

  it('takes a sign-in that was sent too early', async () => {
    sleepAt(refreshUrl, loginUrl)
    renderApp('/masuk')
    await heading(t('signIn.title'))
    fillAndSubmit()
    await screen.findByRole('button', { name: t('signIn.busy') })
    awake()

    await screen.findByText(owner.organization.name)
  })

  it('is explained while a sign-in waits for it', async () => {
    renderApp('/masuk')
    await heading(t('signIn.title'))
    // The first request may have been slow enough for a notice of its own.
    await waitFor(() => {
      expect(screen.queryByText(t('waking'))).not.toBeInTheDocument()
    })
    sleepAt(loginUrl)
    fillAndSubmit()
    expect(await screen.findByText(t('waking'))).toBeInTheDocument()
    awake()

    await screen.findByText(owner.organization.name)
  })

  it('is explained on every other page', async () => {
    fake.signedInBefore()
    sleepAt(refreshUrl)
    renderApp('/kohort')
    expect(await screen.findByText(t('waking'))).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: t('signIn.title') })).not.toBeInTheDocument()
    awake()

    await screen.findByText(owner.organization.name)
  })

  it('shows the sign-in page to whoever opens the first address', async () => {
    sleepAt(refreshUrl)
    renderApp('/')
    await heading(t('signIn.title'))
    expect(await screen.findByText(t('waking'))).toBeInTheDocument()
    awake()

    await waitFor(() => {
      expect(screen.queryByText(t('waking'))).not.toBeInTheDocument()
    })
    fillAndSubmit()
    await screen.findByText(owner.organization.name)
  })

  it('brings whoever has a session back to the first address, with its filters', async () => {
    fake.signedInBefore()
    sleepAt(refreshUrl)
    const { address } = renderApp('/?from=2026-11-01&to=2026-11-10')
    await heading(t('signIn.title'))
    awake()

    await screen.findByText(owner.organization.name)
    expect(address()).toBe('/?from=2026-11-01&to=2026-11-10')
  })

  it('that never does is reported, and the form still works afterwards', async () => {
    limits.askAgainMs = limits.wakingMs
    sleepAt(refreshUrl)
    renderApp('/masuk')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.waking'))
    expect(screen.queryByText(t('waking'))).not.toBeInTheDocument()

    server.use(http.post(loginUrl, () => problem(401), { once: true }))
    fillAndSubmit()
    expect(await screen.findByText(t('signIn.wrong'))).toBeInTheDocument()
    expect(screen.queryByText(t('failure.waking'))).not.toBeInTheDocument()
    fillAndSubmit()
    await screen.findByText(owner.organization.name)
  })

  it('lets whoever has a session through where registration is closed', async () => {
    vi.stubEnv('VITE_REGISTRATION', 'closed')
    fake.signedInBefore()
    sleepAt(refreshUrl)
    renderApp('/daftar')
    await heading(t('register.closed'))
    awake()

    await screen.findByText(owner.organization.name)
  })

  it('does not keep the other tabs waiting between two tries', async () => {
    fake.signedInBefore()
    limits.askAgainMs = 300
    const asked = sleepAt(refreshUrl)
    const waiting = createApi().session.start()
    await waitFor(() => {
      expect(asked()).toBe(1)
    })
    await delay(limits.noticeAfterMs * 3 + 60)
    let turn = false
    await navigator.locks.request('corong-session', () => {
      turn = true
      return Promise.resolve()
    })
    expect(turn).toBe(true)
    expect(asked()).toBe(1)
    awake()
    await waiting
  })

  // The browser drops the lock of a page that goes away, but not its request.
  it('does not end the session if the page is reloaded just when it answers', async () => {
    fake.signedInBefore()
    limits.askAgainMs = 1_200
    let tries = 0
    let arrived: () => void = () => undefined
    const answering = new Promise<void>((resolve) => {
      arrived = resolve
    })
    server.use(
      http.post(refreshUrl, () => {
        tries += 1
        if (tries === 1) return asleep()
        arrived()
        return undefined
      }),
    )
    void createApi().session.start()
    await answering
    vi.spyOn(navigator.locks, 'request').mockImplementation(((_: string, call: () => unknown) =>
      call()) as typeof navigator.locks.request)
    const { session } = createApi()
    await session.start()

    expect(session.current().status).toBe('signedIn')
  })
})
