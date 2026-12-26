import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { t } from '../../lib/i18n'
import { FakeApi, problem } from '../../test/fakeApi'
import { darma, instagram, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { breakdownItem, november, responseTimeOf } from '../../test/reports'
import { apiUrl, server } from '../../test/server'

const timezone = 'Asia/Jakarta'
const breakdownUrl = apiUrl('/api/v1/analytics/breakdown')

let asked: string[]
let items: Record<string, unknown[]>

beforeEach(() => {
  localStorage.clear()
  asked = []
  items = {
    source: [breakdownItem(whatsapp, 141, 45, 30), breakdownItem(instagram, 118, 9, 61)],
    partner: [
      breakdownItem(darma, 150, 32, 40),
      breakdownItem({ id: null, name: null }, 109, 22, 51),
    ],
  }
  const fake = new FakeApi()
  fake.signedInBefore()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [instagram, whatsapp] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [darma] })),
    // The rest of the page is not what this is about.
    ...['overview', 'funnel', 'timeseries'].map((name) =>
      http.get(apiUrl(`/api/v1/analytics/${name}`), () => problem(422)),
    ),
    http.get(apiUrl('/api/v1/analytics/response-time'), () =>
      HttpResponse.json({
        timezone,
        current: responseTimeOf([100, 100, 100, 100, 60, 40], [40, 30, 20, 8, 2, 0], 80),
      }),
    ),
    http.get(breakdownUrl, ({ request }) => {
      const by = new URL(request.url).searchParams.get('by') ?? ''
      asked.push(by)
      return HttpResponse.json({ timezone, current: { ...november, items: items[by] } })
    }),
  )
})

const card = () => within(screen.getByRole('region', { name: t('insights.title') }))
const lines = async () => (await card().findAllByRole('listitem')).map((line) => line.textContent)

describe('insights on the overview', () => {
  it('are sentences with both numbers, the widest gap first', async () => {
    renderApp('/')
    await screen.findByRole('region', { name: t('insights.title') })
    expect(await lines()).toEqual([
      'Yang dihubungi dalam 1 jam lebih sering menangDari prospek yang dihubungi dalam 1 jam, 30,0% menang. Dari yang dihubungi setelahnya, 5,0%.90 dari 300 (105 masih jalan), dibandingkan dengan 10 dari 200 (95 masih jalan)Buka kecepatan respons',
      'WhatsApp lebih sering menangDari prospek WhatsApp, 31,9% menang. Dari sumber lainnya, 7,6%.45 dari 141 (66 masih jalan), dibandingkan dengan 9 dari 118 (48 masih jalan)Buka perbandingan',
    ])
    expect(card().getByText(t('insights.note'))).toBeInTheDocument()
  })

  it('say nothing about open leads when all have an outcome', async () => {
    items = {
      source: [breakdownItem(whatsapp, 141, 45, 96), breakdownItem(instagram, 118, 9, 109)],
      partner: [],
    }
    renderApp('/')
    await screen.findByRole('region', { name: t('insights.title') })
    expect((await lines()).join()).toContain('45 dari 141, dibandingkan dengan 9 dari 118Buka')
  })

  it('do not name a cause', () => {
    const texts = (
      ['source', 'partner', 'wait', 'source.more', 'partner.less', 'wait.more', 'note'] as const
    ).map((key) => t(`insights.${key}`))
    for (const text of texts) {
      expect(text).not.toMatch(/karena|sebab|akibat|membuat|berkat|gara-gara|sehingga|menyebabkan/i)
    }
  })

  it('leave out the sources when the page is about one of them', async () => {
    renderApp(`/?source_id=${whatsapp.id}`)
    await screen.findByRole('region', { name: t('insights.title') })
    expect(await lines()).toEqual([expect.stringContaining('dalam 1 jam')])
    expect(asked).toEqual(['partner'])
    expect(card().getByRole('link', { name: t('insights.openSpeed') })).toHaveAttribute(
      'href',
      `/kecepatan?source_id=${whatsapp.id}`,
    )
  })

  it('only compare waits when the page is about one source and one partner', async () => {
    renderApp(`/?source_id=${whatsapp.id}&partner_id=${darma.id}`)
    await screen.findByRole('region', { name: t('insights.title') })
    expect(await lines()).toEqual([expect.stringContaining('dalam 1 jam')])
    expect(asked).toEqual([])
  })

  it('leave out the partners when the page is about one of them', async () => {
    renderApp(`/?partner_id=${darma.id}`)
    await screen.findByRole('region', { name: t('insights.title') })
    expect(await lines()).toHaveLength(2)
    expect(asked).toEqual(['source'])
  })

  it('do not explain their rules when no leads came in', async () => {
    items = { source: [], partner: [] }
    server.use(
      http.get(apiUrl('/api/v1/analytics/response-time'), () =>
        HttpResponse.json({ timezone, current: responseTimeOf([], [], 0) }),
      ),
    )
    renderApp('/')
    expect(await screen.findByText(t('insights.none'))).toBeInTheDocument()
    expect(screen.queryByText(t('insights.empty'))).not.toBeInTheDocument()
  })

  it('say so when nothing stands out', async () => {
    items = { source: [breakdownItem(whatsapp, 20, 9, 3)], partner: [] }
    server.use(
      http.get(apiUrl('/api/v1/analytics/response-time'), () =>
        HttpResponse.json({ timezone, current: responseTimeOf([9, 9], [5, 1], 2) }),
      ),
    )
    renderApp('/')
    expect(await screen.findByText(t('insights.empty'))).toBeInTheDocument()
  })

  it('fail together and ask again only for what is missing', async () => {
    server.use(http.get(breakdownUrl, () => problem(422), { once: true }))
    renderApp('/')
    await screen.findByRole('region', { name: t('insights.title') })
    expect(await card().findByRole('alert')).toHaveTextContent(t('failure.server'))
    await waitFor(() => {
      expect(asked).toHaveLength(1)
    })
    const retry = card().getByRole('button', { name: t('action.retry') })
    retry.focus()
    fireEvent.click(retry)
    expect(await lines()).toHaveLength(2)
    // The button is gone, and with it would be the focus.
    expect(screen.getByRole('heading', { name: t('insights.title') })).toHaveFocus()
    expect(asked).toHaveLength(2)
  })
})
