import { onlineManager } from '@tanstack/react-query'
import { act, fireEvent, screen } from '@testing-library/react'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { t } from '../lib/i18n'
import { FakeApi, problem } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { apiUrl, server } from '../test/server'

const { limits } = vi.hoisted(() => ({
  limits: { noticeAfterMs: 30, wakingMs: 2_000, askAgainMs: 40 },
}))
vi.mock('../lib/patience', () => limits)

const sources = apiUrl('/api/v1/sources')
const some = {
  items: [
    {
      id: '0197a1c0-0000-7000-8000-0000000000a1',
      name: 'Pameran',
      kind: 'other',
      created_at: '2026-01-05T03:00:00Z',
    },
  ],
}

beforeEach(() => {
  localStorage.clear()
  limits.wakingMs = 2_000
  const fake = new FakeApi()
  server.use(
    ...fake.handlers,
    http.get(sources, () => HttpResponse.json(some)),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [] })),
  )
  fake.signedInBefore()
})

afterEach(() => {
  onlineManager.setOnline(true)
})

const title = () => screen.findByRole('heading', { level: 1, name: t('reference.title') })

it('says so once, and goes on by itself, while the server wakes up again', async () => {
  let asked = 0
  server.use(
    http.get(sources, () => {
      asked += 1
      return asked > 4 ? undefined : problem(502, undefined, { 'Retry-After': '5' })
    }),
  )
  renderApp('/pengaturan/sumber')
  await title()
  expect(await screen.findByText(t('waking'))).toBeInTheDocument()
  expect(await screen.findByText('Pameran')).toBeInTheDocument()
  expect(screen.queryByText(t('waking'))).not.toBeInTheDocument()
  expect(asked).toBeGreaterThan(4)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('stops waiting for a server that never answers, and can be asked again', async () => {
  limits.wakingMs = 150
  server.use(
    http.get(
      sources,
      async () => {
        await delay('infinite')
      },
      { once: true },
    ),
  )
  renderApp('/pengaturan/sumber')
  await title()
  expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.network'))
  fireEvent.click(screen.getByRole('button', { name: t('action.retry') }))
  expect(await screen.findByText('Pameran')).toBeInTheDocument()
})

it('says that there is no connection, and asks again once there is', async () => {
  onlineManager.setOnline(false)
  let connected = false
  server.use(http.get(sources, () => (connected ? undefined : HttpResponse.error())))
  renderApp('/pengaturan/sumber')
  await title()
  expect(await screen.findByRole('alert', undefined, { timeout: 5_000 })).toHaveTextContent(
    t('failure.network'),
  )
  connected = true
  act(() => {
    onlineManager.setOnline(true)
  })
  expect(await screen.findByText('Pameran')).toBeInTheDocument()
}, 10_000)
