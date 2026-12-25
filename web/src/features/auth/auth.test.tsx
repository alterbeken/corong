import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { t, type MessageKey } from '../../lib/i18n'
import { FakeApi, owner, password, problem } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'

let fake: FakeApi

beforeEach(() => {
  localStorage.clear()
  fake = new FakeApi()
  server.use(...fake.handlers)
})

const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const field = (label: MessageKey) => screen.getByLabelText(t(label))
const fill = (label: MessageKey, value: string) =>
  fireEvent.change(field(label), { target: { value } })
const press = (label: MessageKey) => fireEvent.click(screen.getByRole('button', { name: t(label) }))

describe('sign-in page', () => {
  async function open() {
    const app = renderApp('/masuk')
    await heading(t('signIn.title'))
    return app
  }

  it('opens the app after signing in', async () => {
    const { address } = await open()
    fill('field.email', ` ${owner.user.email} `)
    fill('field.password', password)
    press('signIn.submit')

    await screen.findByText(owner.organization.name)
    expect(address()).toBe('/')
  })

  it('asks for what is missing and focuses the first empty field', async () => {
    await open()
    press('signIn.submit')

    await waitFor(() => {
      expect(field('field.email')).toHaveAccessibleDescription(t('field.required'))
    })
    expect(field('field.password')).toHaveAccessibleDescription(t('field.required'))
    expect(field('field.email')).toHaveFocus()
  })

  it('does not say which of the two was wrong', async () => {
    await open()
    fill('field.email', owner.user.email)
    fill('field.password', 'salah sekali')
    press('signIn.submit')

    expect(await screen.findByRole('alert')).toHaveTextContent(t('signIn.wrong'))
    expect(field('field.password')).toHaveFocus()
    expect(screen.getByRole('button', { name: t('signIn.submit') })).toBeEnabled()
  })

  it.each([
    ['signIn.noOrganization', () => problem(403)],
    ['failure.server', () => new HttpResponse('Bad Gateway', { status: 502 })],
    ['failure.network', () => HttpResponse.error()],
  ] as const)('explains %s', async (message, answer) => {
    await open()
    server.use(http.post(apiUrl('/api/v1/auth/login'), answer))
    fill('field.email', owner.user.email)
    fill('field.password', password)
    press('signIn.submit')

    expect(await screen.findByRole('alert')).toHaveTextContent(t(message))
  })

  it.each([
    [t('failure.tooMany', { seconds: 6 }), { 'Retry-After': '6' }],
    [t('failure.tooManySoon'), undefined],
    [t('failure.tooManySoon'), { 'Retry-After': 'Fri, 25 Dec 2026 07:00:00 GMT' }],
  ])('says after too many tries: %s', async (message, headers) => {
    await open()
    server.use(http.post(apiUrl('/api/v1/auth/login'), () => problem(429, undefined, headers)))
    fill('field.email', owner.user.email)
    fill('field.password', password)
    press('signIn.submit')

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('button', { name: t('signIn.submit') })).toBeEnabled()
  })

  it('asks to try again when too many people are signing in', async () => {
    await open()
    server.use(
      http.post(
        apiUrl('/api/v1/auth/login'),
        () => problem(503, undefined, { 'Retry-After': '5' }),
        { once: true },
      ),
    )
    fill('field.email', owner.user.email)
    fill('field.password', password)
    press('signIn.submit')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.busy'))

    press('signIn.submit')
    await screen.findByText(owner.organization.name)
  })

  it('shows the password on request', async () => {
    await open()
    expect(field('field.password')).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('checkbox', { name: t('password.show') }))
    expect(field('field.password')).toHaveAttribute('type', 'text')
  })

  it('keeps the requested page when moving to registration', async () => {
    const { address } = renderApp('/?sumber=iklan')
    await heading(t('signIn.title'))
    fireEvent.click(screen.getByRole('link', { name: t('signIn.register') }))

    await heading(t('register.title'))
    expect(address()).toBe('/daftar?ke=%2F%3Fsumber%3Diklan')
  })
})

describe('registration page', () => {
  async function openAndFill() {
    renderApp('/daftar')
    await heading(t('register.title'))
    fill('field.organizationName', 'Bengkel Sari Motor')
    fill('field.displayName', 'Ketut Rahayu')
    fill('field.email', 'ketut@sarimotor.id')
    fill('field.password', password)
  }

  it('creates the organization and opens it', async () => {
    await openAndFill()
    press('register.submit')

    await screen.findByText('Bengkel Sari Motor')
  })

  it('catches typing mistakes before sending anything', async () => {
    await openAndFill()
    fill('field.organizationName', '   ')
    fill('field.email', 'ketut@sarimotor')
    // Nine characters, although length says 18.
    fill('field.password', '🔧'.repeat(9))
    press('register.submit')

    await waitFor(() => {
      expect(field('field.organizationName')).toHaveAccessibleDescription(t('field.required'))
    })
    expect(field('field.email')).toHaveAccessibleDescription(t('field.invalidEmail'))
    expect(field('field.password')).toHaveAccessibleDescription(t('field.passwordTooShort'))
    expect(field('field.organizationName')).toHaveFocus()
  })

  it('asks for a password before judging its length', async () => {
    await openAndFill()
    fill('field.password', '')
    press('register.submit')

    await waitFor(() => {
      expect(field('field.password')).toHaveAccessibleDescription(t('field.required'))
    })
  })

  it('puts objections of the API next to their fields', async () => {
    await openAndFill()
    server.use(
      http.post(apiUrl('/api/v1/auth/register'), () =>
        problem(422, [
          { field: 'password', code: 'too_common', message: 'is too easy to guess' },
          { field: 'display_name', code: 'something_new', message: 'is odd' },
        ]),
      ),
    )
    press('register.submit')

    await waitFor(() => {
      expect(field('field.password')).toHaveAccessibleDescription(t('field.passwordTooCommon'))
    })
    expect(field('field.displayName')).toHaveAccessibleDescription(t('field.invalid'))
    expect(field('field.password')).toHaveFocus()
  })

  it('says how long to wait after too many tries', async () => {
    await openAndFill()
    server.use(
      http.post(apiUrl('/api/v1/auth/register'), () =>
        problem(429, undefined, { 'Retry-After': '6' }),
      ),
    )
    press('register.submit')

    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.tooMany', { seconds: 6 }))
  })

  it('says when the email already has an account', async () => {
    await openAndFill()
    server.use(http.post(apiUrl('/api/v1/auth/register'), () => problem(409)))
    press('register.submit')

    await waitFor(() => {
      expect(field('field.email')).toHaveAccessibleDescription(t('register.emailTaken'))
    })
    expect(field('field.email')).toHaveFocus()
  })
})
