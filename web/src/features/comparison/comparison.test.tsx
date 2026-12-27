import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { t } from '../../lib/i18n'
import { stopClock } from '../../test/clock'
import { FakeApi, problem } from '../../test/fakeApi'
import { darma, instagram, selaras, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { breakdownItem, november, october, reportOf } from '../../test/reports'
import { apiUrl, server } from '../../test/server'

const url = apiUrl('/api/v1/analytics/breakdown')
const website = { id: '0197a1c0-0000-7000-8000-0000000000a3', name: 'Formulir situs' }

const current = {
  source: [
    breakdownItem(whatsapp, 141, 31, 38),
    breakdownItem(instagram, 118, 9, 61, { median_seconds_to_contact: 162 * 60 }),
    // Nobody contacted these, so there is no time and no closed lead.
    breakdownItem(website, 6, 0, 0, { median_seconds_to_contact: null }),
  ],
  partner: [
    breakdownItem(darma, 163, 37, 49),
    breakdownItem({ id: null, name: null }, 128, 13, 58),
    breakdownItem(selaras, 56, 14, 18),
  ],
}
const previous = {
  source: [breakdownItem(instagram, 127, 14, 66), breakdownItem(whatsapp, 119, 32, 35)],
  partner: [breakdownItem(darma, 149, 39, 44)],
}

let asked: Record<string, string>[]

beforeEach(() => {
  stopClock()
  localStorage.clear()
  asked = []
  const fake = new FakeApi()
  fake.signedInBefore()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [instagram, whatsapp] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [darma] })),
    http.get(url, ({ request }) => {
      const query = Object.fromEntries(new URL(request.url).searchParams)
      asked.push(query)
      const by = query.by === 'source' ? 'source' : 'partner'
      return HttpResponse.json({
        ...reportOf,
        current: { ...november, items: current[by] },
        previous: { ...october, items: previous[by] },
      })
    }),
  )
})

const section = async (what: 'source' | 'partner') =>
  screen.findByRole('table', {
    name: t('comparison.caption', { what: t(`comparison.${what}`) }),
  })
const namesIn = (table: HTMLElement) =>
  within(table)
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent)
const header = (table: HTMLElement, name: string) =>
  within(table).getByRole('columnheader', { name })
const sortBy = (table: HTMLElement, name: string) => {
  fireEvent.click(within(header(table, name)).getByRole('button'))
}
const askedLast = (by: string) => asked.filter((query) => query.by === by).at(-1)

describe('comparison page', () => {
  it('shows every source next to its previous period, matched by ID', async () => {
    renderApp('/asal-prospek?from=2024-06-03&to=2024-06-30')
    const row = within(await section('source')).getByRole('row', { name: /WhatsApp/ })
    expect([...row.children].map((cell) => cell.textContent)).toEqual([
      'WhatsApp',
      '141+18,5% membaik',
      // 72 of the 141 are open, so nothing is said about these two.
      '22,0%31 dari 141sebagian besar masih jalan',
      '39.525.000',
      'Filter ini WhatsApp',
    ])
    // 48 of 118 are, so this one is judged.
    const ads = within(await section('source')).getByRole('row', { name: /Iklan Instagram/ })
    expect([...ads.children].map((cell) => cell.textContent).slice(2, 4)).toEqual([
      '7,6%9 dari 118\u22123,4 poin memburuk',
      '11.475.000\u221235,7% memburuk',
    ])
    // Most leads of all of them together have an outcome.
    expect(document.body).not.toHaveTextContent(/belum bisa dibandingkan/i)
    const fresh = within(await section('source')).getByRole('row', { name: /Formulir situs/ })
    expect([...fresh.children].map((cell) => cell.textContent)).toEqual([
      'Formulir situs',
      '6sebelumnya 0',
      '0 dari 6',
      '0',
      'Filter ini Formulir situs',
    ])
  })

  it('only compares what a young period can be compared by', async () => {
    renderApp('/asal-prospek')
    const row = within(await section('source')).getByRole('row', { name: /WhatsApp/ })
    expect([...row.children].map((cell) => cell.textContent)).toEqual([
      'WhatsApp',
      '141+18,5%',
      '22,0%31 dari 141sebagian besar masih jalan',
      '39.525.000',
      'Filter ini WhatsApp',
    ])
    // Why is said once for the page, not in every cell.
    expect(document.body.textContent.match(/belum bisa dibandingkan/gi)).toHaveLength(1)
    expect(screen.getByText(t('report.early'))).toBeInTheDocument()
  })

  it.each([
    // 72 of the 141 of WhatsApp are open, and 48 of the 118 of Instagram.
    [whatsapp, 1],
    [instagram, 0],
  ])('goes by the leads of the picked source: %o', async ({ id }, times) => {
    renderApp(`/asal-prospek?from=2024-06-03&to=2024-06-30&source_id=${id}`)
    await section('source')
    expect(screen.queryAllByText(t('report.early'))).toHaveLength(times)
  })

  it('shows who was not contacted next to a short wait, and does not praise it', async () => {
    const { partner } = current
    const quick = { contacted: 20, median_seconds_to_contact: 5 * 60 }
    current.partner = [breakdownItem(darma, 163, 10, 120, quick), breakdownItem(selaras, 56, 5, 40)]
    try {
      renderApp('/asal-prospek?sort_partner=median_seconds_to_contact')
      const table = await section('partner')
      // 47 minutes before, when 119 of 149 were contacted.
      const [first] = within(table).getAllByRole('rowheader')
      expect(first).toHaveTextContent(darma.name)
      const median = first?.closest('tr')?.lastElementChild?.previousElementSibling
      expect(median).toHaveTextContent('5 menit20 dari 163 dihubungi\u221242 menit')
      expect(median).not.toHaveTextContent(t('change.better'))
    } finally {
      current.partner = partner
    }
  })

  it('keeps its usual order for an address that sorts by a column of before', async () => {
    renderApp('/asal-prospek?sort_source=-median_seconds_to_contact&sort_partner=-closed_win_rate')
    // Partners answer, sources do not.
    for (const [what, columns] of [
      ['source', 5],
      ['partner', 6],
    ] as const) {
      const table = await section(what)
      expect(header(table, 'Prospek')).toHaveAttribute('aria-sort', 'descending')
      expect(within(table).getAllByRole('columnheader')).toHaveLength(columns)
    }
  })

  it('sorts by any column, remembers it in the address, and puts a few leads last', async () => {
    const { source } = current
    // The website would win with its two of three.
    const few = breakdownItem({ id: 'aa', name: 'Pameran' }, 3, 2, 1)
    current.source = [few, ...source]
    onTestFinished(() => {
      current.source = source
    })
    const { address } = renderApp('/asal-prospek')
    const table = await section('source')
    const last = ['Formulir situs', 'Pameran']
    expect(namesIn(table)).toEqual(['WhatsApp', 'Iklan Instagram', ...last])
    expect(header(table, 'Prospek')).toHaveAttribute('aria-sort', 'descending')

    sortBy(table, t('metric.win_rate'))
    await waitFor(() => {
      expect(header(table, t('metric.win_rate'))).toHaveAttribute('aria-sort', 'descending')
    })
    expect(address()).toBe('/asal-prospek?sort_source=-win_rate')
    expect(namesIn(table)).toEqual(['WhatsApp', 'Iklan Instagram', ...last])
    expect(header(table, 'Prospek')).not.toHaveAttribute('aria-sort')

    sortBy(table, t('metric.win_rate'))
    await waitFor(() => {
      expect(namesIn(table)).toEqual(['Iklan Instagram', 'WhatsApp', ...last])
    })
    expect(address()).toBe('/asal-prospek?sort_source=win_rate')

    // By another column they are in their place.
    sortBy(table, t('comparison.revenue'))
    await waitFor(() => {
      expect(namesIn(table)).toEqual(['WhatsApp', 'Iklan Instagram', 'Pameran', 'Formulir situs'])
    })
    sortBy(table, t('reference.name'))
    await waitFor(() => {
      expect(namesIn(table)).toEqual(['Formulir situs', 'Iklan Instagram', 'Pameran', 'WhatsApp'])
    })
    // The other table has an order of its own.
    expect(namesIn(await section('partner'))).toEqual([
      darma.name,
      t('newLead.noPartner'),
      selaras.name,
    ])
    // Sorting happens here, not on the server.
    expect(asked).toHaveLength(2)
  })

  it('opens with the order of the address, also from the list on phones', async () => {
    renderApp('/asal-prospek?sort_partner=leads')
    const table = await section('partner')
    expect(namesIn(table)).toEqual([selaras.name, t('newLead.noPartner'), darma.name])
    const [, choice] = await screen.findAllByLabelText(t('comparison.sort'))
    if (choice === undefined) throw new Error('no list to sort the partners by')
    expect(choice).toHaveValue('leads')
    fireEvent.change(choice, { target: { value: '-leads' } })
    await waitFor(() => {
      expect(namesIn(table)).toEqual([darma.name, t('newLead.noPartner'), selaras.name])
    })
  })

  it('filters every report by the button of a row, and keeps the others to compare with', async () => {
    const { address } = renderApp('/asal-prospek')
    const table = await section('source')
    fireEvent.click(within(table).getByRole('cell', { name: '39.525.000' }))
    expect(address()).toBe('/asal-prospek')
    fireEvent.click(within(table).getByRole('button', { name: `Filter ini ${whatsapp.name}` }))
    await waitFor(() => {
      expect(address()).toBe(`/asal-prospek?source_id=${whatsapp.id}`)
    })
    await waitFor(() => {
      expect(askedLast('partner')).toMatchObject({ source_id: whatsapp.id })
    })
    expect(askedLast('source')).not.toHaveProperty('source_id')
    expect(namesIn(await section('source'))).toHaveLength(3)
    const undo = `Lepas filter ${whatsapp.name}`
    expect(
      within(await section('source'))
        .getAllByRole('button', { name: /filter/i })
        .map(({ textContent }) => textContent),
    ).toEqual([undo, 'Filter ini Iklan Instagram', 'Filter ini Formulir situs'])
    expect(
      await screen.findByRole('button', { name: `Hapus filter Sumber: ${whatsapp.name}` }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Filter lain/ })).not.toBeInTheDocument()

    const link = screen.getByRole('link', { name: t('response.title') })
    expect(link).toHaveAttribute('href', `/respons?source_id=${whatsapp.id}`)

    fireEvent.click(within(await section('source')).getByRole('button', { name: undo }))
    await waitFor(() => {
      expect(address()).toBe('/asal-prospek')
    })
  })

  it('keeps the order through a pick and through clearing, without scrolling away', async () => {
    const { address } = renderApp('/asal-prospek?sort_source=name&sort_partner=-win_rate')
    const table = await section('source')
    const scrollTo = vi.spyOn(window, 'scrollTo')
    fireEvent.click(within(table).getByRole('button', { name: `Filter ini ${whatsapp.name}` }))
    const sorts = 'sort_source=name&sort_partner=-win_rate'
    await waitFor(() => {
      expect(address()).toBe(`/asal-prospek?${sorts}&source_id=${whatsapp.id}`)
    })
    fireEvent.click(await screen.findByRole('button', { name: t('filter.clear') }))
    await waitFor(() => {
      expect(address()).toBe(`/asal-prospek?${sorts}`)
    })
    sortBy(await section('source'), t('reference.name'))
    await waitFor(() => {
      expect(address()).toContain('sort_source=-name')
    })
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('says what was there before when there is no change to give', async () => {
    const { source, partner } = previous
    const { source: usual } = current
    // Not mostly open, so all of it can be compared.
    current.source = [
      breakdownItem(whatsapp, 141, 31, 60),
      breakdownItem(website, 6, 0, 3, { median_seconds_to_contact: null }),
    ]
    previous.source = [
      breakdownItem(whatsapp, 119, 32, 35, { revenue_idr: 0, median_seconds_to_contact: null }),
      breakdownItem(website, 4, 0, 0, { median_seconds_to_contact: 40 * 60 }),
    ]
    renderApp('/asal-prospek?from=2024-06-03&to=2024-06-30')
    const cells = async (name: RegExp) =>
      [...within(await section('source')).getByRole('row', { name }).children].map(
        (cell) => cell.textContent,
      )
    expect((await cells(/WhatsApp/)).slice(3)).toEqual([
      '39.525.000sebelumnya 0',
      'Filter ini WhatsApp',
    ])
    expect((await cells(/Formulir situs/)).slice(3)).toEqual([
      // Six leads now and four before are not compared.
      '0',
      'Filter ini Formulir situs',
    ])
    Object.assign(previous, { source, partner })
    current.source = usual
  })

  it('compares the win rate and the revenue only with at least 50 leads now and before', async () => {
    const { source } = previous
    previous.source = [breakdownItem(instagram, 49, 9, 40)]
    onTestFinished(() => {
      previous.source = source
    })
    renderApp('/asal-prospek?from=2024-06-03&to=2024-06-30')
    const row = within(await section('source')).getByRole('row', { name: /Iklan Instagram/ })
    expect(row.children[2]).toHaveTextContent(/^7,6%9 dari 118$/)
    expect(row.children[3]).toHaveTextContent(/^11\.475\.000$/)
  })

  it('does not call it worse when one of a few leads was won before', async () => {
    const { source } = current
    const { source: before } = previous
    current.source = [breakdownItem(instagram, 6, 0, 6), breakdownItem(whatsapp, 50, 5, 45)]
    previous.source = [breakdownItem(instagram, 60, 1, 59), breakdownItem(whatsapp, 50, 10, 40)]
    onTestFinished(() => {
      current.source = source
      previous.source = before
    })
    renderApp('/asal-prospek?from=2024-06-03&to=2024-06-30')
    const table = within(await section('source'))
    const few = table.getByRole('row', { name: /Iklan Instagram/ })
    expect([...few.children].slice(2, 4).map((cell) => cell.textContent)).toEqual(['0 dari 6', '0'])
    const enough = table.getByRole('row', { name: /WhatsApp/ })
    expect(enough.children[3]).toHaveTextContent('50,0% memburuk')
  })

  it('compares no row with a period before that was only partly recorded', async () => {
    server.use(
      http.get(url, ({ request }) => {
        const by = new URL(request.url).searchParams.get('by') === 'source' ? 'source' : 'partner'
        return HttpResponse.json({
          ...reportOf,
          first_lead_at: '2026-10-20T03:00:00Z',
          current: { ...november, items: current[by] },
          previous: { ...october, items: [breakdownItem(whatsapp, 5, 0, 0)] },
        })
      }),
    )
    renderApp('/asal-prospek')
    const table = await screen.findByRole('table', { name: 'Hasil per sumber' })
    expect(screen.getByText(t('report.begun', { day: '20 Okt 2026' }))).toBeInTheDocument()
    expect(table).not.toHaveTextContent(/sebelumnya|\+/)
  })

  it('says which revenue leaves out won leads without a value', async () => {
    const note = (count: number) => t('comparison.withoutValue', { count })
    server.use(
      http.get(url, () =>
        HttpResponse.json({
          ...reportOf,
          current: {
            ...november,
            items: [
              breakdownItem(whatsapp, 141, 31, 38, { won_without_value: 4 }),
              // Also below 50 leads, where nothing else is said about the revenue.
              breakdownItem(instagram, 7, 2, 1, { won_without_value: 2, revenue_idr: 0 }),
              breakdownItem(website, 60, 5, 30),
            ],
          },
          previous: { ...october, items: [] },
        }),
      ),
    )
    renderApp('/asal-prospek')
    const table = within(await section('source'))
    const row = (name: string) =>
      table.getByRole('rowheader', { name }).closest('tr') as HTMLElement
    expect(row(whatsapp.name)).toHaveTextContent(note(4))
    expect(row(instagram.name)).toHaveTextContent(note(2))
    expect(row(website.name)).not.toHaveTextContent('belum diisi')
  })

  it('says first what stands out, with both percentages', async () => {
    const { source } = current
    current.source = [breakdownItem(whatsapp, 141, 45, 30), breakdownItem(instagram, 118, 9, 61)]
    onTestFinished(() => {
      current.source = source
    })
    renderApp('/asal-prospek')
    const table = await section('source')
    const sentence = screen.getByText(/dari prospeknya/)
    expect(sentence).toHaveTextContent(
      'WhatsApp lebih sering menang: 31,9% dari prospeknya, sumber lainnya 7,6%.',
    )
    const order = sentence.compareDocumentPosition(table)
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
  })

  it('cannot filter by the leads without a partner', async () => {
    const { address } = renderApp('/asal-prospek')
    const row = within(await section('partner')).getByRole('row', { name: /Tanpa mitra/ })
    expect(within(row).queryByRole('button')).not.toBeInTheDocument()
    fireEvent.click(row)
    expect(address()).toBe('/asal-prospek')
  })

  it('fails and recovers one table at a time', async () => {
    let broken = true
    server.use(
      http.get(url, ({ request }) =>
        broken && new URL(request.url).searchParams.get('by') === 'partner'
          ? problem(422)
          : undefined,
      ),
    )
    renderApp('/asal-prospek')
    expect(await section('source')).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    broken = false
    fireEvent.click(screen.getByRole('button', { name: t('action.retry') }))
    expect(await section('partner')).toBeInTheDocument()
  })

  it('says once what to do when no leads came in', async () => {
    server.use(
      http.get(url, () =>
        HttpResponse.json({
          ...reportOf,
          current: { ...november, items: [] },
          previous: { ...october, items: [] },
        }),
      ),
    )
    renderApp('/asal-prospek')
    await waitFor(() => {
      expect(screen.getAllByText(t('report.empty'))).toHaveLength(1)
    })
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})
