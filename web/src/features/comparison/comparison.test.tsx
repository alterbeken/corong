import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { t } from '../../lib/i18n'
import { stopClock } from '../../test/clock'
import { FakeApi, problem } from '../../test/fakeApi'
import { darma, instagram, selaras, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { breakdownItem, november, october } from '../../test/reports'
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
        timezone: 'Asia/Jakarta',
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
      '22,0%Dari yang selesai: 44,9%sebagian besar masih jalan',
      '39.525.000',
      '47 menit113 dari 141 dihubungisama seperti sebelumnya',
    ])
    // 48 of 118 are, so this one is judged.
    const ads = within(await section('source')).getByRole('row', { name: /Iklan Instagram/ })
    expect([...ads.children].map((cell) => cell.textContent).slice(2, 4)).toEqual([
      '7,6%\u22123,4 poin memburukDari yang selesai: 12,9%',
      '11.475.000\u221235,7% memburuk',
    ])
    expect(screen.getByText(/separuh prospek di satu baris/)).toBeInTheDocument()
    expect(screen.queryByText(/Periode ini berakhir/)).not.toBeInTheDocument()
    const fresh = within(await section('source')).getByRole('row', { name: /Formulir situs/ })
    expect([...fresh.children].map((cell) => cell.textContent)).toEqual([
      'Formulir situs',
      '6sebelumnya 0',
      '0,0%sebagian besar masih jalan',
      '0',
      '\u20135 dari 6 dihubungi',
    ])
  })

  it('only compares what a young period can be compared by', async () => {
    renderApp('/asal-prospek')
    const row = within(await section('source')).getByRole('row', { name: /WhatsApp/ })
    expect([...row.children].map((cell) => cell.textContent)).toEqual([
      'WhatsApp',
      '141+18,5%',
      '22,0%Dari yang selesai: 44,9%sebagian besar masih jalan',
      '39.525.000',
      '47 menit113 dari 141 dihubungisama seperti sebelumnya',
    ])
    // Why is said once, not in every cell: 72, 48 and 6 of the sources are open.
    expect(screen.getByText(/belum bisa dibandingkan/)).toHaveTextContent(
      'Periode ini berakhir hari ini, jadi persentase dan nilai menangnya belum bisa dibandingkan dengan periode sebelumnya. 126 prospek masih jalan dan masih bisa menang.',
    )
  })

  it('counts the open leads of the picked source', async () => {
    renderApp(`/asal-prospek?source_id=${instagram.id}`)
    await section('source')
    expect(screen.getByText(/belum bisa dibandingkan/)).toHaveTextContent('48 prospek masih jalan')
  })

  it('does not explain what is not left out', async () => {
    const { source, partner } = current
    current.source = [breakdownItem(whatsapp, 141, 31, 110)]
    current.partner = [breakdownItem(darma, 141, 31, 110)]
    try {
      renderApp('/asal-prospek?from=2024-06-03&to=2024-06-30')
      await section('partner')
      expect(screen.queryByText(/separuh prospek di satu baris/)).not.toBeInTheDocument()
    } finally {
      Object.assign(current, { source, partner })
    }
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
      const median = first?.closest('tr')?.lastElementChild
      expect(median).toHaveTextContent('5 menit20 dari 163 dihubungi\u221242 menit')
      expect(median).not.toHaveTextContent(t('change.better'))
    } finally {
      current.partner = partner
    }
  })

  it('keeps its usual order for an address that sorts by a column of before', async () => {
    renderApp('/asal-prospek?sort_source=-closed_win_rate')
    const table = await section('source')
    expect(header(table, 'Prospek')).toHaveAttribute('aria-sort', 'descending')
    expect(within(table).getAllByRole('columnheader')).toHaveLength(5)
  })

  it('sorts by any column, remembers it in the address, and puts nothing last', async () => {
    const { address } = renderApp('/asal-prospek')
    const table = await section('source')
    expect(namesIn(table)).toEqual(['WhatsApp', 'Iklan Instagram', 'Formulir situs'])
    expect(header(table, 'Prospek')).toHaveAttribute('aria-sort', 'descending')

    const median = t('metric.median_seconds_to_contact')
    sortBy(table, median)
    await waitFor(() => {
      expect(namesIn(table)).toEqual(['Iklan Instagram', 'WhatsApp', 'Formulir situs'])
    })
    expect(address()).toBe('/asal-prospek?sort_source=-median_seconds_to_contact')
    expect(header(table, median)).toHaveAttribute('aria-sort', 'descending')
    expect(header(table, 'Prospek')).not.toHaveAttribute('aria-sort')

    sortBy(table, median)
    await waitFor(() => {
      expect(namesIn(table)).toEqual(['WhatsApp', 'Iklan Instagram', 'Formulir situs'])
    })
    expect(address()).toBe('/asal-prospek?sort_source=median_seconds_to_contact')

    sortBy(table, t('reference.name'))
    await waitFor(() => {
      expect(namesIn(table)).toEqual(['Formulir situs', 'Iklan Instagram', 'WhatsApp'])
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

  it('filters every report by a clicked row, and keeps the others to compare with', async () => {
    const { address } = renderApp('/asal-prospek')
    const table = await section('source')
    fireEvent.click(within(table).getByRole('button', { name: whatsapp.name }))
    await waitFor(() => {
      expect(address()).toBe(`/asal-prospek?source_id=${whatsapp.id}`)
    })
    await waitFor(() => {
      expect(askedLast('partner')).toMatchObject({ source_id: whatsapp.id })
    })
    expect(askedLast('source')).not.toHaveProperty('source_id')
    expect(namesIn(await section('source'))).toHaveLength(3)
    expect(
      within(await section('source')).getByRole('button', { name: whatsapp.name, pressed: true }),
    ).toBeInTheDocument()

    const link = screen.getByRole('link', { name: t('response.title') })
    expect(link).toHaveAttribute('href', `/respons?source_id=${whatsapp.id}`)

    fireEvent.click(within(await section('source')).getByRole('button', { name: whatsapp.name }))
    await waitFor(() => {
      expect(address()).toBe('/asal-prospek')
    })
  })

  it('keeps the order through a pick and through clearing, without scrolling away', async () => {
    const { address } = renderApp('/asal-prospek?sort_source=name&sort_partner=-win_rate')
    const table = await section('source')
    const scrollTo = vi.spyOn(window, 'scrollTo')
    fireEvent.click(within(table).getByRole('button', { name: whatsapp.name }))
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
      '47 menit113 dari 141 dihubungisebelumnya tidak ada',
    ])
    expect((await cells(/Formulir situs/)).slice(3)).toEqual([
      '0sebelumnya 0',
      '\u20135 dari 6 dihubungisebelumnya 40 menit',
    ])
    Object.assign(previous, { source, partner })
    current.source = usual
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
          timezone: 'Asia/Jakarta',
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
