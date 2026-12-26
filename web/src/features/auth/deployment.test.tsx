import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { addDays, todayIn } from '../../lib/calendar'
import { t } from '../../lib/i18n'
import { FakeApi, owner, password, problem } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'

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
const button = (name: string) => screen.queryByRole('button', { name })

describe('while registration is closed', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_REGISTRATION', 'closed')
  })

  it('the sign-in page does not lead to it', async () => {
    renderApp('/masuk')
    await heading(t('signIn.title'))
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('its page says so and leads to the sign-in', async () => {
    const { address } = renderApp('/daftar?ke=%2Fcorong')
    await heading(t('register.closed'))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: t('register.signIn') }))
    await heading(t('signIn.title'))
    expect(address()).toBe('/masuk?ke=%2Fcorong')
  })
})

it('explains a refusal if only the API knows that registration is closed', async () => {
  server.use(http.post(apiUrl('/api/v1/auth/register'), () => problem(403)))
  renderApp('/daftar')
  await heading(t('register.title'))
  for (const [label, value] of [
    [t('field.organizationName'), 'Bengkel Sari Motor'],
    [t('field.displayName'), 'Ketut Rahayu'],
    [t('field.email'), 'ketut@sarimotor.id'],
    [t('field.password'), password],
  ] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  fireEvent.click(screen.getByRole('button', { name: t('register.submit') }))

  expect(await screen.findByRole('alert')).toHaveTextContent(t('register.closedAdvice'))
})

describe('the demo', () => {
  const offer = (email: string, secret: string) => {
    vi.stubEnv('VITE_DEMO_EMAIL', email)
    vi.stubEnv('VITE_DEMO_PASSWORD', secret)
  }

  it('is one click away', async () => {
    offer(owner.user.email, password)
    const { address } = renderApp('/corong')
    await heading(t('signIn.title'))
    fireEvent.click(screen.getByRole('button', { name: t('signIn.demo') }))

    await screen.findByText(owner.organization.name)
    expect(address()).toBe('/corong')
  })

  it('opens the overview of the last 90 days', async () => {
    offer(owner.user.email, password)
    const { address } = renderApp('/masuk')
    await heading(t('signIn.title'))
    fireEvent.click(screen.getByRole('button', { name: t('signIn.demo') }))

    await heading(t('overview.title'))
    const today = todayIn(owner.organization.timezone)
    expect(address()).toBe(`/?from=${addDays(today, -89)}&to=${today}`)
    expect(screen.getByRole('button', { name: t('period.days', { count: 90 }) })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('leaves the usual period to everyone else', async () => {
    offer('akuntan@renovasi.example', password)
    const { address } = renderApp('/masuk')
    await heading(t('signIn.title'))
    fireEvent.change(screen.getByLabelText(t('field.email')), {
      target: { value: owner.user.email },
    })
    fireEvent.change(screen.getByLabelText(t('field.password')), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: t('signIn.submit') }))

    await heading(t('overview.title'))
    expect(address()).toBe('/')
  })

  it('is the main button, and signing in the second one', async () => {
    offer(owner.user.email, password)
    renderApp('/masuk')
    await heading(t('signIn.title'))
    expect(button(t('signIn.demo'))).toHaveClass('bg-aksen')
    expect(button(t('signIn.submit'))).not.toHaveClass('bg-aksen')
  })

  it.each([
    ['', ''],
    [owner.user.email, ''],
    ['', password],
  ])('is not offered with "%s" and "%s"', async (email, secret) => {
    offer(email, secret)
    renderApp('/masuk')
    await heading(t('signIn.title'))
    expect(button(t('signIn.demo'))).not.toBeInTheDocument()
    expect(button(t('signIn.submit'))).toHaveClass('bg-aksen')
  })

  it.each([
    [t('signIn.demoRefused'), () => problem(401)],
    [t('failure.tooMany', { seconds: 6 }), () => problem(429, undefined, { 'Retry-After': '6' })],
  ])('says why it does not open: %s', async (message, answer) => {
    offer(owner.user.email, password)
    server.use(http.post(apiUrl('/api/v1/auth/login'), answer))
    renderApp('/masuk')
    await heading(t('signIn.title'))
    fireEvent.click(screen.getByRole('button', { name: t('signIn.demo') }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(button(t('signIn.demo'))).toBeEnabled()

    // The next try with the form is about something else.
    fireEvent.click(screen.getByRole('button', { name: t('signIn.submit') }))
    await waitFor(() => {
      expect(screen.getByLabelText(t('field.email'))).toHaveFocus()
    })
  })
})
