import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { saveAs } from '../../lib/download'
import { t } from '../../lib/i18n'
import { stopClock } from '../../test/clock'
import { FakeApi, problem } from '../../test/fakeApi'
import { darma, instagram, rizal, selaras, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'

// jsdom cannot save files.
vi.mock('../../lib/download', () => ({ saveAs: vi.fn() }))

const leadsUrl = apiUrl('/api/v1/leads')
const exportUrl = `${leadsUrl}/export.csv`

let fake: FakeApi
let asked: string[]

const answerWith = (answer: () => Response | Promise<Response>) =>
  http.get(exportUrl, ({ request }) => {
    asked.push(new URL(request.url).search)
    return answer()
  })

beforeEach(() => {
  stopClock()
  localStorage.clear()
  vi.mocked(saveAs).mockClear()
  asked = []
  fake = new FakeApi()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [instagram, whatsapp] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [selaras, darma] })),
    http.get(leadsUrl, () => HttpResponse.json({ items: [rizal], next_cursor: null })),
  )
  fake.signedInBefore()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const download = async () => {
  await screen.findByRole('table')
  fireEvent.click(screen.getByRole('button', { name: t('export.action') }))
}

describe('downloading the leads', () => {
  it('takes the filters of the address along', async () => {
    server.use(
      answerWith(
        () => new HttpResponse('nama\r\nRizal\r\n', { headers: { 'Content-Type': 'text/csv' } }),
      ),
    )
    renderApp('/prospek?stage=won&from=2026-11-01&q=rizal')
    await download()

    expect(
      await screen.findByText(t('export.done', { filename: 'prospek.csv' })),
    ).toBeInTheDocument()
    // Until today, as on the page.
    expect(asked).toEqual(['?stage=won&q=rizal&from=2026-11-01&to=2026-12-26&sort=-created_at'])
    expect(saveAs).toHaveBeenCalledOnce()
    const [blob, filename] = vi.mocked(saveAs).mock.calls[0] ?? []
    expect(filename).toBe('prospek.csv')
    expect(await blob?.text()).toBe('nama\r\nRizal\r\n')

    fireEvent.change(screen.getByLabelText(t('filter.stage')), { target: { value: 'new' } })
    await waitFor(() => {
      expect(
        screen.queryByText(t('export.done', { filename: 'prospek.csv' })),
      ).not.toBeInTheDocument()
    })
  })

  it('comes after the list, without a word about the limit', async () => {
    vi.stubEnv('VITE_EXPORT_MAX_ROWS', '5000')
    renderApp('/prospek')
    const table = await screen.findByRole('table')
    const button = screen.getByRole('button', { name: t('export.action') })
    expect(table.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    expect(document.body).not.toHaveTextContent('5.000')
  })

  it('says how many fit in one file when there are too many, if the build knows', async () => {
    vi.stubEnv('VITE_EXPORT_MAX_ROWS', '5000')
    server.use(
      answerWith(() => problem(422, [{ field: 'rows', code: 'too_many_rows', message: '' }])),
    )
    renderApp('/prospek')
    await download()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Paling banyak 5\.000 prospek per berkas.*Persempit filternya/,
    )
  })

  it.each(['', '0', 'banyak', '5.000', '-5'])('says no number when it is "%s"', async (value) => {
    vi.stubEnv('VITE_EXPORT_MAX_ROWS', value)
    server.use(
      answerWith(() => problem(422, [{ field: 'rows', code: 'too_many_rows', message: '' }])),
    )
    renderApp('/prospek')
    await download()
    expect(await screen.findByRole('alert')).toHaveTextContent(t('export.tooMany'))
    expect(saveAs).not.toHaveBeenCalled()
  })

  it('says that it was too often, and can be tried again', async () => {
    server.use(answerWith(() => problem(429)))
    renderApp('/prospek')
    await download()
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.tooManySoon'))
    expect(saveAs).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: t('export.action') })).toBeEnabled()
  })

  it('does not save a file for filters that are gone', async () => {
    let arrive = () => undefined as unknown
    const held = new Promise((resolve) => {
      arrive = () => {
        resolve(undefined)
      }
    })
    server.use(
      answerWith(async () => {
        await held
        return new HttpResponse('nama\r\n', { headers: { 'Content-Type': 'text/csv' } })
      }),
    )
    renderApp('/prospek?stage=won')
    await download()
    expect(await screen.findByRole('button', { name: t('export.busy') })).toBeInTheDocument()
    await waitFor(() => {
      expect(asked).toEqual(['?stage=won&sort=-created_at'])
    })

    fireEvent.change(screen.getByLabelText(t('filter.stage')), { target: { value: 'new' } })
    expect(await screen.findByRole('button', { name: t('export.action') })).toBeInTheDocument()
    arrive()
    // The next one goes through, so the first had its chance.
    server.use(answerWith(() => new HttpResponse('baru\r\n')))
    await download()
    expect(
      await screen.findByText(t('export.done', { filename: 'prospek.csv' })),
    ).toBeInTheDocument()
    expect(saveAs).toHaveBeenCalledOnce()
    expect(await vi.mocked(saveAs).mock.calls[0]?.[0].text()).toBe('baru\r\n')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('works although the list could not be loaded', async () => {
    server.use(
      http.get(leadsUrl, () => problem(429)),
      answerWith(() => new HttpResponse('nama\r\n')),
    )
    renderApp('/prospek')
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: t('export.action') }))
    expect(
      await screen.findByText(t('export.done', { filename: 'prospek.csv' })),
    ).toBeInTheDocument()
  })

  it('is not offered for a list without leads', async () => {
    server.use(http.get(leadsUrl, () => HttpResponse.json({ items: [], next_cursor: null })))
    renderApp('/prospek')
    await screen.findByText(t('leads.emptyAdvice'))
    expect(screen.queryByRole('button', { name: t('export.action') })).not.toBeInTheDocument()
  })
})
