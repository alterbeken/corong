import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { t } from '../lib/i18n'
import { apiUrl, server } from '../test/server'
import { ApiStatus } from './ApiStatus'

function renderStatus() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ApiStatus />
    </QueryClientProvider>,
  )
}

describe('ApiStatus', () => {
  it('says the server is ready when /readyz returns ok', async () => {
    server.use(http.get(apiUrl('/readyz'), () => HttpResponse.json({ status: 'ok' })))
    renderStatus()

    expect(screen.getByRole('status')).toHaveTextContent(t('apiStatus.checking'))
    expect(await screen.findByText(t('apiStatus.ready'))).toBeInTheDocument()
  })

  it('tells the user what to do when the database is down', async () => {
    server.use(
      http.get(apiUrl('/readyz'), () =>
        HttpResponse.json(
          { type: 'about:blank', title: 'Service Unavailable', status: 503 },
          { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    renderStatus()

    expect(await screen.findByText(t('apiStatus.down'))).toBeInTheDocument()
  })

  it('treats a network failure as down', async () => {
    server.use(http.get(apiUrl('/readyz'), () => HttpResponse.error()))
    renderStatus()

    expect(await screen.findByText(t('apiStatus.down'))).toBeInTheDocument()
  })
})
