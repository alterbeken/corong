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
  it('are links to the pages with the numbers, the widest gap first', async () => {
    renderApp('/?from=2026-07-01&to=2026-09-30')
    await screen.findByRole('region', { name: t('insights.title') })
    const links = card().getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      [
        'Yang dihubungi dalam 1 jam lebih sering menang',
        '/respons?from=2026-07-01&to=2026-09-30#waktu-menonjol',
      ],
      [
        'WhatsApp lebih sering menang',
        '/asal-prospek?from=2026-07-01&to=2026-09-30#sumber-menonjol',
      ],
    ])
    expect(await lines()).toHaveLength(2)
    expect(card().queryByText(/%/)).not.toBeInTheDocument()
  })

  it('lead to the sentence with the numbers, which takes the focus', async () => {
    renderApp('/?from=2026-07-01&to=2026-09-30')
    await screen.findByRole('region', { name: t('insights.title') })
    await card().findAllByRole('listitem')
    fireEvent.click(card().getByRole('link', { name: 'WhatsApp lebih sering menang' }))
    await screen.findByRole('heading', { level: 1, name: t('comparison.title') })
    // 45 of 141 and 9 of 118.
    const sentence = await screen.findByText(/31,9% dari prospeknya, sumber lainnya 7,6%\./)
    await waitFor(() => {
      expect(sentence).toHaveFocus()
    })
    expect(sentence).toHaveTextContent(/^WhatsApp lebih sering menang: /)
  })

  it('do not name a cause', () => {
    for (const key of ['source.more', 'partner.less', 'wait.more', 'wait.less'] as const) {
      expect(t(`insights.${key}`)).not.toMatch(
        /karena|sebab|akibat|membuat|berkat|gara-gara|sehingga|menyebabkan/i,
      )
    }
  })

  it('leave out the sources when the page is about one of them', async () => {
    renderApp(`/?source_id=${whatsapp.id}`)
    await screen.findByRole('region', { name: t('insights.title') })
    expect(await lines()).toEqual([expect.stringContaining('dalam 1 jam')])
    expect(asked).toEqual(['partner'])
    expect(card().getByRole('link')).toHaveAttribute(
      'href',
      `/respons?source_id=${whatsapp.id}#waktu-menonjol`,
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

  it.each([
    ['no leads came in', [], responseTimeOf([], [], 0)],
    ['nothing stands out', [breakdownItem(whatsapp, 20, 9, 3)], responseTimeOf([9, 9], [5, 1], 2)],
  ])('are not there when %s', async (_, source, current) => {
    items = { source, partner: [] }
    let answered = false
    server.use(
      http.get(apiUrl('/api/v1/analytics/response-time'), () => {
        answered = true
        return HttpResponse.json({ timezone, current })
      }),
    )
    renderApp('/')
    await waitFor(() => {
      expect(answered && asked.length === 2).toBe(true)
    })
    // The other reports fail, which is said after their second answer.
    await screen.findAllByRole('alert')
    expect(screen.queryByRole('region', { name: t('insights.title') })).not.toBeInTheDocument()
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
