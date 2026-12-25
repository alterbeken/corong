import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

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

const link = '/undangan#token-undangan'
const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
}

async function expectToHaveJoined(address: () => string) {
  await heading(t('overview.title'))
  expect(address()).toBe('/')
  expect(screen.getByRole('banner')).toHaveTextContent('Biliar 88')
}

describe('accepting an invite without a session', () => {
  it('makes an account', async () => {
    fake.invite = { ...fake.invite, email: 'dewi@renovasirapi.id', hasAccount: false }
    const { address } = renderApp(link)
    await heading(t('invite.title'))
    press(t('invite.create'))
    expect(await screen.findAllByText(t('field.required'))).toHaveLength(2)

    type(t('field.displayName'), 'Dewi Lestari')
    type(t('field.password'), password)
    press(t('invite.create'))
    await expectToHaveJoined(address)
    expect(screen.getByRole('banner')).toHaveTextContent('Dewi Lestari')
  })

  it('takes the password of an account that exists', async () => {
    const { address } = renderApp(link)
    await heading(t('invite.title'))
    press(t('invite.haveAccount'))
    type(t('field.password'), 'bukan sandinya')
    press(t('invite.join'))
    expect(await screen.findByText(t('invite.wrongPassword'))).toBeInTheDocument()

    type(t('field.password'), password)
    press(t('invite.join'))
    await expectToHaveJoined(address)
  })

  it('leads to the other form when that is the right one', async () => {
    renderApp(link)
    await heading(t('invite.title'))
    type(t('field.displayName'), 'Sari Wulandari')
    type(t('field.password'), password)
    press(t('invite.create'))
    expect(await screen.findByText(t('invite.accountFound'))).toBeInTheDocument()
    expect(screen.queryByLabelText(t('field.displayName'))).not.toBeInTheDocument()
    expect(screen.getByLabelText(t('field.password'))).toHaveFocus()

    fake.invite.hasAccount = false
    type(t('field.password'), password)
    press(t('invite.join'))
    expect(await screen.findByText(t('invite.accountMissing'))).toBeInTheDocument()
    expect(screen.getByLabelText(t('field.displayName'))).toBeInTheDocument()
  })

  it('explains an invite that no longer works, and a link without a token', async () => {
    fake.invite.used = true
    renderApp(link)
    await heading(t('invite.title'))
    press(t('invite.haveAccount'))
    type(t('field.password'), password)
    press(t('invite.join'))
    const title = await heading(t('invite.invalid'))
    await waitFor(() => {
      expect(title).toHaveFocus()
    })
    expect(screen.queryByLabelText(t('field.password'))).not.toBeInTheDocument()
  })

  it('notices a link without a token', async () => {
    renderApp('/undangan')
    await heading(t('invite.noToken'))
  })
})

describe('accepting an invite while signed in', () => {
  it('joins with that account, also when the access token has expired', async () => {
    fake.signedInBefore()
    const { address } = renderApp(link)
    expect(
      await screen.findByText(t('invite.signedInAs', { email: owner.user.email })),
    ).toBeInTheDocument()
    fake.expireAccessTokens()
    press(t('invite.title'))
    await expectToHaveJoined(address)
    expect(fake.overlapped).toBe(false)
  })

  it('offers to sign out when the invite is for another email', async () => {
    fake.signedInBefore()
    fake.invite = { ...fake.invite, email: 'dewi@renovasirapi.id', hasAccount: false }
    renderApp(link)
    await screen.findByText(t('invite.signedInAs', { email: owner.user.email }))
    press(t('invite.title'))
    expect(await screen.findByText(t('invite.otherEmail'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('invite.signOut') })).toHaveFocus()

    press(t('invite.signOut'))
    const name = await screen.findByLabelText(t('field.displayName'))
    await waitFor(() => {
      expect(name).toHaveFocus()
    })
  })

  it('says why signing out failed', async () => {
    fake.signedInBefore()
    server.use(
      http.post(apiUrl('/api/v1/auth/logout'), () =>
        problem(429, undefined, { 'Retry-After': '6' }),
      ),
    )
    renderApp(link)
    await screen.findByText(t('invite.signedInAs', { email: owner.user.email }))
    press(t('invite.signOut'))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.tooMany', { seconds: 6 }))
  })

  it('asks for an account when the session has ended meanwhile', async () => {
    fake.signedInBefore()
    const { address } = renderApp(link)
    await screen.findByText(t('invite.signedInAs', { email: owner.user.email }))
    fake.revokeSessions()
    press(t('invite.title'))

    fireEvent.click(await screen.findByRole('button', { name: t('invite.haveAccount') }))
    type(t('field.password'), password)
    press(t('invite.join'))
    await expectToHaveJoined(address)
  })

  it('stays on the page when there is no answer', async () => {
    fake.signedInBefore()
    renderApp(link)
    await screen.findByText(t('invite.signedInAs', { email: owner.user.email }))
    server.use(http.post(apiUrl('/api/v1/invites/:token/accept'), () => HttpResponse.error()))
    press(t('invite.title'))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.network'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: t('invite.title') })).toBeEnabled()
    })
  })
})
