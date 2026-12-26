import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { todayIn } from '../../lib/calendar'
import { t } from '../../lib/i18n'
import { FakeApi, owner, problem } from '../../test/fakeApi'
import { darma, instagram, rizal, rizalDetail, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import {
  breakdownItem,
  daily,
  funnelOf,
  november,
  october,
  overviewBefore,
  overviewNow,
  responseTimeBefore,
  responseTimeNow,
  responseTimeOf,
} from '../../test/reports'
import { apiUrl, server } from '../../test/server'
import { lastDays } from './filters'

const timezone = 'Asia/Jakarta'
const report = (name: string) => apiUrl(`/api/v1/analytics/${name}`)
const today = todayIn(timezone)
const usual = lastDays(30, today)

let asked: { name: string; query: Record<string, string> }[]

const answer = (name: string, body: unknown) =>
  http.get(report(name), ({ request }) => {
    asked.push({ name, query: Object.fromEntries(new URL(request.url).searchParams) })
    return HttpResponse.json(body as object)
  })

beforeEach(() => {
  localStorage.clear()
  asked = []
  const fake = new FakeApi()
  fake.signedInBefore()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [instagram, whatsapp] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [darma] })),
    http.get(apiUrl('/api/v1/leads'), () =>
      HttpResponse.json({ items: [rizal], next_cursor: null }),
    ),
    answer('overview', { timezone, current: overviewNow, previous: overviewBefore }),
    answer('funnel', {
      timezone,
      current: funnelOf([347, 268, 151, 102, 64], [12, 71, 23, 19]),
      previous: funnelOf([312, 251, 149, 108, 71], [9, 80, 31, 28], october),
    }),
    answer('response-time', {
      timezone,
      current: responseTimeNow,
      previous: responseTimeBefore,
    }),
    answer('breakdown', { timezone, current: { ...november, items: [] } }),
    answer('timeseries', {
      timezone,
      current: daily(november, [11, 17, null]),
      previous: daily(october, [9, 12, 14]),
    }),
  )
})

const queryOf = (name: string) => asked.filter((one) => one.name === name).at(-1)?.query
const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
}
const figure = async (label: string) => {
  const term = await screen.findByText(label, { selector: 'dt' })
  return term.parentElement?.textContent
}
const arrivesAt = (address: () => string, expected: string) =>
  waitFor(() => {
    expect(address()).toBe(expected)
  })

const emptyOverview = {
  ...overviewNow,
  leads: 0,
  contacted: 0,
  qualified: 0,
  won: 0,
  lost: 0,
  contacted_rate: null,
  qualified_rate: null,
  win_rate: null,
  closed_win_rate: null,
  revenue_idr: 0,
  won_without_value: 0,
  median_seconds_to_contact: null,
}

describe('overview', () => {
  it('shows every figure next to the previous period', async () => {
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk347+11,2% dari 312')
    // The last 30 days: too early to compare a rate or the revenue.
    expect(await figure(t('metric.win_rate'))).toBe(
      'Menang dari semua prospek18,4%64 dari 347belum bisa dibandingkanDari yang sudah selesai: 33,9% (64 dari 189)',
    )
    await screen.findByText(t('funnel.leak'))
    expect(await figure(t('metric.median_seconds_to_contact'))).toBe(
      'Median kontak pertama47 menitdari 268 yang sudah dihubungi, 79 belum, 12 di antaranya sudah gugur+9 menit memburuk dari 38 menit',
    )
    expect(screen.getByText(/158 prospek masih jalan dan masih bisa menang\.$/)).toHaveTextContent(
      'Periode ini berakhir hari ini, jadi',
    )
    const revenue = await figure(t('metric.revenue_idr'))
    expect(revenue).toContain('dari prospek yang masuk di periode ini')
    expect(revenue).toContain('3 yang menang belum diisi nilainya')
  })

  it('judges the rates of a period that ended over a month ago', async () => {
    renderApp('/?from=2024-06-03&to=2024-06-30')
    expect(await figure(t('metric.win_rate'))).toBe(
      'Menang dari semua prospek18,4%64 dari 347\u22124,4 poin memburuk dari 22,8%Dari yang sudah selesai: 33,9% (64 dari 189)',
    )
    expect(screen.getByText(t('report.openNote'))).toBeInTheDocument()
  })

  it.each([
    ['/', 'belum bisa dibandingkan'],
    ['/?from=2024-06-03&to=2024-06-30', '\u22126,8% memburuk dari Rp'],
  ])(
    'compares the revenue only once the period ended over a month ago: %s',
    async (path, change) => {
      // 186.4 million is 6.8% less than 200 million.
      const previous = { ...overviewBefore, revenue_idr: 200_000_000 }
      server.use(answer('overview', { timezone, current: overviewNow, previous }))
      renderApp(path)
      expect(await figure(t('metric.revenue_idr'))).toContain(change)
    },
  )

  it('does not call an old period worse while most of its leads are still open', async () => {
    // 64 won and 109 lost of 347: 174 are open, one more than half.
    const mostlyOpen = { ...overviewNow, lost: 109 }
    server.use(answer('overview', { timezone, current: mostlyOpen, previous: overviewBefore }))
    renderApp('/?from=2024-06-03&to=2024-06-30&metric=win_rate')
    expect(await figure(t('metric.win_rate'))).toContain('belum bisa dibandingkan')
    expect(await figure(t('metric.revenue_idr'))).toContain('belum bisa dibandingkan')
    expect(await figure(t('metric.leads'))).toContain('+11,2% membaik')
    expect(screen.getByText(/separuh prospeknya masih jalan \(174 dari 347\)/)).toBeInTheDocument()
    expect(screen.queryByText(/Periode ini berakhir/)).not.toBeInTheDocument()
    // Neither does the chart, but its right end is not low for being recent.
    expect(await screen.findByText(t('trend.early'))).toBeInTheDocument()
    expect(screen.queryByText(t('trend.recent.win_rate'))).not.toBeInTheDocument()
  })

  it('says nothing about lost leads among those nobody contacted when there are none', async () => {
    const funnel = funnelOf([347, 268, 151, 102, 64], [0, 71, 23, 19])
    server.use(answer('funnel', { timezone, current: funnel }))
    renderApp('/')
    await screen.findByText(t('funnel.leak'))
    expect(await figure(t('metric.median_seconds_to_contact'))).toContain('79 belum+9 menit')
  })

  it('says how many nobody contacted while the funnel is not there', async () => {
    server.use(http.get(report('funnel'), () => problem(422)))
    renderApp('/?metric=median_seconds_to_contact')
    await screen.findByRole('alert')
    expect(await figure(t('metric.median_seconds_to_contact'))).toContain('79 belum+9 menit')
    expect(await screen.findByText(/79 lainnya belum dihubungi, jadi/)).toBeInTheDocument()
  })

  it('says that a figure is the same, and not that it changed by nothing', async () => {
    const previous = { ...overviewBefore, leads: 347, median_seconds_to_contact: 47 * 60 }
    server.use(answer('overview', { timezone, current: overviewNow, previous }))
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk347sama seperti sebelumnya')
    expect(await figure(t('metric.median_seconds_to_contact'))).toMatch(/sama seperti sebelumnya$/)
  })

  it('gives a small change without a color or a word about it', async () => {
    const previous = { ...overviewBefore, leads: 348 }
    server.use(answer('overview', { timezone, current: overviewNow, previous }))
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk347\u22120,3% dari 348')
    const change = screen.getByText('\u22120,3%')
    expect(change).not.toHaveClass('text-buruk')
    expect(change).not.toHaveClass('text-baik')
  })

  it('has no rates for a period without leads', async () => {
    server.use(answer('overview', { timezone, current: emptyOverview, previous: overviewBefore }))
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk0\u2212100,0% dari 312')
    expect(await figure(t('metric.win_rate'))).toBe(
      'Menang dari semua prospek\u2013belum bisa dibandingkan',
    )
    expect(await figure(t('metric.median_seconds_to_contact'))).toBe(
      'Median kontak pertama\u2013sebelumnya 38 menit',
    )
  })

  it('has no change after a period without leads', async () => {
    server.use(answer('overview', { timezone, current: overviewNow, previous: emptyOverview }))
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk347sebelumnya 0')
    expect(await figure(t('metric.win_rate'))).toBe(
      'Menang dari semua prospek18,4%64 dari 347sebelumnya tidak adaDari yang sudah selesai: 33,9% (64 dari 189)',
    )
    expect(await figure(t('metric.revenue_idr'))).toContain('belum bisa dibandingkan')
  })

  it('asks every report for the last 30 days at once', async () => {
    renderApp('/')
    await figure(t('metric.leads'))
    await screen.findByText(t('funnel.leak'))
    const period = { ...usual, compare: 'previous' }
    expect(queryOf('overview')).toEqual(period)
    expect(queryOf('funnel')).toEqual(period)
    expect(queryOf('timeseries')).toEqual({ ...period, metric: 'leads', granularity: 'day' })
  })

  it('does not wait for one report before it asks for the next', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const started: string[] = []
    server.use(
      ...['overview', 'funnel', 'timeseries', 'breakdown', 'response-time'].map((name) =>
        http.get(report(name), async () => {
          started.push(name)
          await held
          return problem(500)
        }),
      ),
    )
    renderApp('/')
    await waitFor(() => {
      expect([...started].sort()).toEqual([
        'breakdown',
        'breakdown',
        'funnel',
        'overview',
        'response-time',
        'timeseries',
      ])
    })
    expect(screen.getByText(t('overview.loading'))).toBeInTheDocument()
    expect(screen.getByText(t('trend.loading'))).toBeInTheDocument()
    expect(screen.getByText(t('funnel.loading'))).toBeInTheDocument()
    expect(screen.getByText(t('insights.loading'))).toBeInTheDocument()
    release?.()
  })

  it('shows the chart as a table, and gaps as gaps', async () => {
    renderApp('/')
    await figure(t('metric.leads'))
    const button = await screen.findByRole('button', { name: t('chart.asTable') })
    await waitFor(() => {
      expect(button).not.toHaveAttribute('aria-disabled')
    })
    fireEvent.click(button)

    const table = screen.getByRole('table', { name: 'Prospek masuk per hari' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      ['1 Nov', '11', '2 Okt', '9'],
      ['2 Nov', '17', '3 Okt', '12'],
      ['3 Nov', '\u2013', '4 Okt', '14'],
    ])
    expect(button).toHaveTextContent(t('chart.asChart'))
  })

  it('changes the number in the chart and remembers it in the address', async () => {
    const { address } = renderApp('/')
    fireEvent.change(await screen.findByLabelText(t('trend.metric')), {
      target: { value: 'win_rate' },
    })
    await screen.findByRole('heading', { name: 'Menang dari semua prospek per hari' })
    await waitFor(() => {
      expect(queryOf('timeseries')?.metric).toBe('win_rate')
    })
    await arrivesAt(address, '/?metric=win_rate')
  })

  it.each([
    ['/?metric=win_rate', 2],
    ['/?metric=revenue_idr', 2],
    ['/?metric=leads', 4],
    ['/?metric=win_rate&from=2024-06-03&to=2024-06-30', 4],
  ])('draws the previous period only where it can be compared: %s', async (path, columns) => {
    renderApp(path)
    const button = await screen.findByRole('button', { name: t('chart.asTable') })
    await waitFor(() => {
      expect(button).not.toHaveAttribute('aria-disabled')
    })
    expect(screen.queryAllByText(t('trend.early'))).toHaveLength(columns === 2 ? 1 : 0)
    fireEvent.click(button)
    expect(screen.getAllByRole('columnheader')).toHaveLength(columns)
  })

  it.each([
    ['revenue_idr', t('trend.revenueBasis')],
    [
      'median_seconds_to_contact',
      'Dihitung dari 268 prospek yang sudah dihubungi. 79 lainnya belum dihubungi, 12 di antaranya sudah gugur, jadi tidak ikut dihitung.',
    ],
    ['win_rate', t('trend.recent.win_rate')],
    ['qualified_rate', t('trend.recent.qualified_rate')],
  ])('says what the chart is made of, also as a table: %s', async (metric, basis) => {
    renderApp(`/?metric=${metric}`)
    const button = await screen.findByRole('button', { name: t('chart.asTable') })
    expect(await screen.findByText(basis)).toBeInTheDocument()
    fireEvent.click(button)
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.getByText(basis)).toBeInTheDocument()
  })

  it.each([
    // Up to today, and long over. The first is by day and the second by month.
    [usual, 'win_rate', ['recent.win_rate']],
    [lastDays(365, today), 'win_rate', ['recent.win_rate']],
    [lastDays(365, today), 'contacted_rate', ['recent.contacted_rate']],
    [usual, 'revenue_idr', ['recent.revenue_idr']],
    // The first month is short as well.
    [lastDays(365, today), 'revenue_idr', ['recent.revenue_idr', 'partMonths']],
    [usual, 'leads', ['partDay']],
    [lastDays(365, today), 'leads', ['partMonths']],
    [usual, 'median_seconds_to_contact', ['partDay']],
    [{ from: '2024-01-01', to: '2024-06-30' }, 'win_rate', []],
    [{ from: '2024-01-01', to: '2024-06-30' }, 'revenue_idr', ['partMonths']],
  ] as const)('says why the chart ends low: %o %s', async ({ from, to }, metric, expected) => {
    renderApp(`/?from=${from}&to=${to}&metric=${metric}`)
    const all = [
      'recent.win_rate',
      'recent.contacted_rate',
      'recent.revenue_idr',
      'partMonths',
      'partDay',
    ] as const
    // The sentences about winning are the same for the rate and the revenue.
    const texts = [...new Set(all.map((key) => t(`trend.${key}`)))]
    // The key of the chart is there once it is drawn.
    const panel = await screen.findByRole('region', {
      name: new RegExp(`^${t(`metric.${metric}`)} per`),
    })
    await within(panel).findByRole('list')
    await figure(t('metric.leads'))
    const shown = texts.filter((text) => within(panel).queryByText(text) !== null)
    expect(shown).toEqual(expected.map((key) => t(`trend.${key}`)))
  })

  it('says nothing about it for the number of leads', async () => {
    renderApp('/')
    await screen.findByRole('button', { name: t('chart.asTable') })
    await figure(t('metric.leads'))
    expect(screen.queryByText(t('trend.revenueBasis'))).not.toBeInTheDocument()
    expect(screen.queryByText(/tidak ikut dihitung/)).not.toBeInTheDocument()
  })

  it('names the sources by how many were won, and says which are too young', async () => {
    const items = [breakdownItem(instagram, 100, 2, 18), breakdownItem(whatsapp, 1000, 184, 500)]
    server.use(answer('breakdown', { timezone, current: { ...november, items } }))
    renderApp('/')
    const card = await screen.findByRole('region', { name: t('sources.whichWin') })
    const rows = await within(card).findAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      `${whatsapp.name}18,4%184 dari 1.000 menang (316 masih jalan)`,
      `${instagram.name}2,0%2 dari 100 menang (sebagian besar masih jalan: 80)`,
    ])
    expect(within(card).queryByText(/tanpa persentase/)).not.toBeInTheDocument()
  })

  it('puts sources with too few leads last, without a percentage', async () => {
    const website = { id: '0197a1c0-0000-7000-8000-0000000000a3', name: 'Formulir situs' }
    const items = [
      breakdownItem(instagram, 1, 1, 0),
      breakdownItem(website, 49, 40, 9),
      breakdownItem(whatsapp, 50, 10, 40),
    ]
    server.use(answer('breakdown', { timezone, current: { ...november, items } }))
    renderApp('/')
    const card = await screen.findByRole('region', { name: t('sources.whichWin') })
    const rows = await within(card).findAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      `${whatsapp.name}20,0%10 dari 50 menang`,
      `${website.name}40 dari 49 menang, terlalu sedikit untuk dibandingkan`,
      `${instagram.name}1 dari 1 menang, terlalu sedikit untuk dibandingkan`,
    ])
    expect(within(card).getByText(/kurang dari 50 prospek/)).toBeInTheDocument()
  })

  it('does not compare the sources when it is about one of them', async () => {
    renderApp(`/?source_id=${whatsapp.id}`)
    await figure(t('metric.leads'))
    expect(screen.queryByRole('region', { name: t('sources.whichWin') })).not.toBeInTheDocument()
  })

  it('fails and recovers one report at a time', async () => {
    server.use(http.get(report('funnel'), () => problem(422), { once: true }))
    renderApp('/')
    await figure(t('metric.leads'))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    click(t('action.retry'))
    expect(await screen.findByText(t('funnel.leak'))).toBeInTheDocument()
  })

  it('says what to do when no leads came in', async () => {
    const nothing = funnelOf([0, 0, 0, 0, 0], [])
    server.use(
      answer('funnel', { timezone, current: nothing, previous: nothing }),
      answer('timeseries', { timezone, current: daily(november, [0, 0]) }),
    )
    renderApp('/')
    expect(await screen.findByText(t('report.empty'))).toBeInTheDocument()
    expect(await screen.findByText(t('trend.empty'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('chart.asTable') })).toBeDisabled()
  })
})

describe('chart below the edge of the screen', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is drawn once it is almost in view, its numbers are there before', async () => {
    let scrollThere: () => void = () => undefined
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          callback([{ isIntersecting: false }])
          scrollThere = () => {
            callback([{ isIntersecting: true }])
          }
        }
        observe = () => undefined
        disconnect = () => undefined
      },
    )
    renderApp('/')
    const name = t('trend.perDay', { metric: t('metric.leads') })
    const panel = await screen.findByRole('region', { name })
    const asTable = within(panel).getByRole('button', { name: t('chart.asTable') })
    await waitFor(() => {
      expect(asTable).not.toHaveAttribute('aria-disabled')
    })
    expect(within(panel).queryByRole('list')).not.toBeInTheDocument()
    expect(panel).not.toHaveTextContent(t('chart.loading'))

    fireEvent.click(asTable)
    expect(within(panel).getByRole('table')).toBeInTheDocument()
    fireEvent.click(within(panel).getByRole('button', { name: t('chart.asChart') }))

    act(() => {
      scrollThere()
    })
    expect(await within(panel).findByRole('list')).toBeInTheDocument()
  })
})

describe('chart of a rate', () => {
  it('draws 0%, which is not the same as no number', async () => {
    server.use(answer('timeseries', { timezone, current: daily(november, [0, null]) }))
    renderApp('/?metric=win_rate')
    const button = await screen.findByRole('button', { name: t('chart.asTable') })
    await waitFor(() => {
      expect(button).not.toHaveAttribute('aria-disabled')
    })
    fireEvent.click(button)
    expect(screen.getByRole('rowheader', { name: '1 Nov' }).nextElementSibling).toHaveTextContent(
      '0,0%',
    )
  })
})

describe('a moved lead', () => {
  it('is counted in its new stage when the report is opened again', async () => {
    const detail = { ...rizalDetail, lead: { ...rizal, stage: 'qualified' } }
    server.use(
      http.get(apiUrl(`/api/v1/leads/${rizal.id}`), () => HttpResponse.json(rizalDetail)),
      http.post(apiUrl(`/api/v1/leads/${rizal.id}/events`), () => HttpResponse.json(detail)),
    )
    renderApp('/corong')
    await screen.findByText(t('funnel.leak'))
    fireEvent.click(screen.getByRole('link', { name: t('leads.title') }))
    fireEvent.click(await screen.findByRole('link', { name: rizal.contact_name }))
    fireEvent.change(await screen.findByLabelText(t('lead.moveTo')), {
      target: { value: 'qualified' },
    })
    click(t('lead.moveSubmit'))
    fireEvent.click(await screen.findByRole('button', { name: 'Pindahkan ke Memenuhi syarat' }))
    await screen.findByText('Dipindahkan ke Memenuhi syarat.')

    const before = asked.length
    fireEvent.click(screen.getByRole('link', { name: t('funnel.title') }))
    await waitFor(() => {
      expect(asked).toHaveLength(before + 1)
    })
  })
})

describe('report filters', () => {
  it('go to the address, to every request and to the next report', async () => {
    const { address } = renderApp('/')
    await screen.findByRole('option', { name: whatsapp.name })
    fireEvent.change(screen.getByLabelText(t('leads.source')), { target: { value: whatsapp.id } })
    await screen.findByRole('button', { name: t('filter.clear') })
    click('7 hari')
    const week = lastDays(7, today)
    const search = `?source_id=${whatsapp.id}&from=${week.from}&to=${week.to}`
    await arrivesAt(address, `/${search}`)
    await screen.findByRole('button', { name: '7 hari', pressed: true })
    await waitFor(() => {
      expect(queryOf('overview')).toEqual({
        ...week,
        source_id: whatsapp.id,
        compare: 'previous',
      })
    })

    fireEvent.click(screen.getByRole('link', { name: t('funnel.title') }))
    await screen.findByRole('heading', { level: 1, name: t('funnel.title') })
    expect(new URL(address(), 'http://x').searchParams.get('source_id')).toBe(whatsapp.id)
    expect(new URL(address(), 'http://x').searchParams.get('from')).toBe(week.from)

    fireEvent.click(screen.getByRole('link', { name: t('report.openLeads') }))
    await screen.findByRole('heading', { level: 1, name: t('leads.title') })
    expect(address()).toBe(`/prospek?from=${week.from}&to=${week.to}&source_id=${whatsapp.id}`)
  })

  it('wait for the button before they ask for other dates', async () => {
    const { address } = renderApp('/corong')
    await screen.findByText(t('funnel.leak'))
    expect(asked).toHaveLength(1)
    click(t('period.custom'))
    const from = screen.getByLabelText(t('filter.from'))
    const to = screen.getByLabelText(t('filter.to'))
    fireEvent.change(from, { target: { value: '2024-06-03' } })
    fireEvent.change(to, { target: { value: today } })

    expect(asked).toHaveLength(1)

    click(t('period.apply'))
    expect(screen.getByText(t('period.tooLong'))).toBeInTheDocument()
    expect(address()).toBe('/corong')

    fireEvent.change(to, { target: { value: '2999-12-31' } })
    click(t('period.apply'))
    expect(screen.getByText(t('period.future'))).toBeInTheDocument()

    fireEvent.change(to, { target: { value: '2024-06-01' } })
    click(t('period.apply'))
    expect(screen.getByText(t('filter.toBeforeFrom'))).toBeInTheDocument()

    fireEvent.change(to, { target: { value: '2024-09-30' } })
    click(t('period.apply'))
    await arrivesAt(address, '/corong?from=2024-06-03&to=2024-09-30')
    await waitFor(() => {
      expect(queryOf('funnel')).toMatchObject({ from: '2024-06-03', to: '2024-09-30' })
    })
  })

  it('do not send what the address has wrong, and can clear it', async () => {
    const { address } = renderApp('/corong?from=2026-02-31&to=2026-03-31&source_id=whatsapp')
    await screen.findByRole('button', { name: '30 hari', pressed: true })
    await waitFor(() => {
      expect(queryOf('funnel')).toEqual({ ...usual, compare: 'previous' })
    })
    click(t('filter.clear'))
    await arrivesAt(address, '/corong')
  })

  it.each([
    ['/corong?to=2026-01-31', 'report.unusableNoStart', 30],
    ['/corong?from=2020-01-01', 'report.unusableTooLong', 30],
    ['/kohort?to=2026-01-31', 'report.unusableNoStart', 90],
  ] as const)('say that the dates of %s are not the ones shown', async (path, key, days) => {
    server.use(answer('cohorts', { timezone, current: { ...november, cohorts: [] } }))
    renderApp(path)
    expect(await screen.findByText(t(key, { days }))).toBeInTheDocument()
    click(t('filter.clear'))
    await waitFor(() => {
      expect(screen.queryByText(t(key, { days }))).not.toBeInTheDocument()
    })
  })

  it('need both dates', async () => {
    const { address } = renderApp('/corong?from=2024-06-03&to=2024-09-30')
    const to = await screen.findByLabelText(t('filter.to'))
    fireEvent.change(to, { target: { value: '' } })
    click(t('period.apply'))
    expect(to).toBeInvalid()
    expect(screen.getByLabelText(t('filter.from'))).toBeValid()
    expect(screen.getByText(t('period.missing'))).toBeInTheDocument()
    expect(address()).toBe('/corong?from=2024-06-03&to=2024-09-30')
  })

  it('write the last 30 days down when somebody picks them, by button or by date', async () => {
    const { address } = renderApp('/corong?from=2024-06-03&to=2024-09-30')
    const from = await screen.findByLabelText(t('filter.from'))
    fireEvent.change(from, { target: { value: usual.from } })
    fireEvent.change(screen.getByLabelText(t('filter.to')), { target: { value: usual.to } })
    click(t('period.apply'))
    const written = `/corong?from=${usual.from}&to=${usual.to}`
    await arrivesAt(address, written)
    fireEvent.click(await screen.findByRole('button', { name: '30 hari', pressed: true }))
    await arrivesAt(address, written)
    click('7 hari')
    await screen.findByRole('button', { name: '7 hari', pressed: true })
    click('30 hari')
    await arrivesAt(address, written)
  })

  it('are behind a button on phones, which says how many are set', async () => {
    renderApp(`/corong?from=2024-06-03&to=2024-09-30&source_id=${whatsapp.id}`)
    const button = await screen.findByRole('button', { name: 'Filter, 2 aktif' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    const fields = document.getElementById(button.getAttribute('aria-controls') ?? '')
    expect(fields).toContainElement(screen.getByRole('button', { name: '7 hari' }))
    expect(fields).toHaveClass('hidden')
    // The period stays in sight.
    expect(fields).not.toContainElement(screen.getByText(/^3 Jun.+30 Sep 2024, dibandingkan/))

    fireEvent.click(button)
    expect(button).toHaveAccessibleName(t('filter.close'))
    expect(fields).not.toHaveClass('hidden')
  })

  it('can all be cleared, without losing the focus', async () => {
    const { address } = renderApp(`/corong?from=2024-06-03&to=2024-09-30&source_id=${whatsapp.id}`)
    await screen.findByText(t('funnel.leak'))
    click(t('filter.clear'))
    await arrivesAt(address, '/corong')
    // The page is drawn a moment after the address changes.
    await screen.findByRole('button', { name: '30 hari', pressed: true })
    expect(screen.getByRole('button', { name: '7 hari' })).toHaveFocus()
  })

  it('use the day it is for the organization', async () => {
    // 1 December in Jayapura, still 30 November in Jakarta.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-30T16:00:00Z') })
    try {
      const fake = new FakeApi()
      fake.signedInBefore({
        ...owner,
        organization: { ...owner.organization, timezone: 'Asia/Jayapura' },
      })
      server.use(...fake.handlers)
      renderApp('/corong')
      await waitFor(() => {
        expect(queryOf('funnel')).toMatchObject({ from: '2026-11-02', to: '2026-12-01' })
      })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('funnel page', () => {
  it('says who is held up where, and where most are lost', async () => {
    renderApp('/corong')
    const leak = await screen.findByText(t('funnel.leak'))
    // 71 of 268. More are held up there too, but those can still get further.
    expect(leak.closest('p')).toHaveTextContent(
      'Kebocoran terbesar: dari 268 yang dihubungi, 71 gugur sebelum memenuhi syarat (26,5%).',
    )
    expect(screen.getByText(/^Dari 347 yang masuk/)).toHaveTextContent(
      'Dari 347 yang masuk, 64 sudah menang. Sisanya 283 prospek: 125 gugur, 158 masih jalan.',
    )
    const held = screen.getByRole('heading', { name: t('funnel.notQualified') }).closest('li')
    expect(held).toHaveTextContent('43,7% dari 268 yang dihubungi')
    expect(held).toHaveTextContent(t('stage.contacted.about'))
    expect(held).toHaveTextContent('46 masih jalan71 gugur')
  })

  it('says that the number of before is both the open and the lost leads', async () => {
    renderApp('/corong?from=2024-06-03&to=2024-06-30')
    await screen.findByText(t('funnel.leak'))
    const held = screen.getByRole('heading', { name: t('funnel.notQualified') }).closest('li')
    // 251 were contacted and 149 qualified.
    expect(held).toHaveTextContent('71 gugursebelumnya 102 (masih jalan + gugur)')
  })

  it('gives no percentage of a handful of leads, only where most were lost', async () => {
    server.use(answer('funnel', { timezone, current: funnelOf([10, 7, 5, 3, 1], [2, 1, 0, 0]) }))
    renderApp('/corong')
    const note = await screen.findByText(t('funnel.most.new'))
    expect(note.closest('p')).toHaveTextContent(
      /^Paling banyak gugur sebelum dihubungi: 2 prospek\.$/,
    )
    expect(screen.queryByText(t('funnel.leak'))).not.toBeInTheDocument()
  })

  it('says so when a larger percentage is left out', async () => {
    server.use(
      answer('funnel', { timezone, current: funnelOf([60, 50, 30, 20, 5], [5, 0, 0, 10]) }),
    )
    renderApp('/corong')
    const note = await screen.findByText(t('funnel.most.proposal'))
    expect(note.closest('p')).toHaveTextContent(
      'Paling banyak gugur sebelum menang: 10 prospek. Persentase terbesar ada di tahap Baru: 5 dari 60 yang masuk gugur (8,3%). Tahap yang dicapai kurang dari 50 prospek tidak ikut dibandingkan persentasenya.',
    )
  })

  it('says both when most are lost at one step and the largest share at another', async () => {
    const funnel = funnelOf([3462, 3117, 1634, 1010, 378], [107, 941, 388, 407])
    server.use(answer('funnel', { timezone, current: funnel }))
    renderApp('/corong')
    const note = await screen.findByText(t('funnel.most.contacted'))
    expect(note.closest('p')).toHaveTextContent(
      'Paling banyak gugur sebelum memenuhi syarat: 941 prospek. Persentase terbesar ada di tahap Penawaran: 407 dari 1.010 yang dapat penawaran gugur (40,3%).',
    )
    expect(screen.queryByText(t('funnel.leak'))).not.toBeInTheDocument()
  })

  it('does not claim a leak when nobody was lost', async () => {
    server.use(answer('funnel', { timezone, current: funnelOf([9, 7, 5, 3, 0], []) }))
    renderApp('/corong')
    expect(await screen.findByText(/belum ada yang menang/)).toHaveTextContent(
      'Dari 9 yang masuk, belum ada yang menang: 0 gugur, 9 masih jalan.',
    )
    expect(screen.queryByText(t('funnel.leak'))).not.toBeInTheDocument()
  })

  it.each(['chart', 'table'])(
    'opens the list with the leads it counted, in the %s',
    async (view) => {
      renderApp(
        `/corong?from=2024-06-03&to=2024-06-30&source_id=${whatsapp.id}&partner_id=${darma.id}`,
      )
      await screen.findByText(t('funnel.leak'))
      if (view === 'table') click(t('chart.asTable'))
      const links = screen.getAllByRole('link', { name: /tahapnya sekarang/ })
      expect(links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams)).toEqual(
        ['new', 'contacted', 'qualified', 'proposal'].map(
          (stage) =>
            new URLSearchParams({
              from: '2024-06-03',
              to: '2024-06-30',
              stage,
              source_id: whatsapp.id,
              partner_id: darma.id,
            }),
        ),
      )
      expect(links[1]).toHaveAccessibleName(
        `${view === 'table' ? '46' : '46 masih jalan'}, buka daftar yang tahapnya sekarang Dihubungi`,
      )
    },
  )

  it('does not link to an empty list', async () => {
    // Everybody was contacted, or was lost before that.
    server.use(answer('funnel', { timezone, current: funnelOf([9, 7, 5, 3, 1], [2, 0, 0, 0]) }))
    renderApp('/corong')
    await screen.findByText(t('funnel.most.new'))
    expect(screen.getAllByRole('link', { name: /tahapnya sekarang/ })).toHaveLength(3)
    expect(screen.getByText('0 masih jalan')).toBeInTheDocument()
  })

  it('has the same numbers as a table', async () => {
    renderApp('/corong?from=2024-06-03&to=2024-06-30')
    await screen.findByText(t('funnel.leak'))
    click(t('chart.asTable'))
    const row = screen.getByRole('rowheader', { name: t('stage.qualified') }).closest('tr')
    expect([...(row?.children ?? [])].map((cell) => cell.textContent)).toEqual([
      'Memenuhi syarat',
      '151',
      '56,3%',
      '43,5%',
      '23',
      '26',
      '149',
      '59,4%',
    ])
  })

  it('leaves the previous period out while it cannot be compared', async () => {
    renderApp('/corong')
    const note =
      /tidak ditampilkan.+ berakhir hari ini\. 158 prospek masih jalan dan masih bisa maju/
    expect(await screen.findByText(note)).toBeInTheDocument()
    expect(screen.queryByText(/^sebelumnya/)).not.toBeInTheDocument()
    click(t('chart.asTable'))
    expect(screen.getAllByRole('columnheader')).toHaveLength(6)
  })
})

describe('speed page', () => {
  it('gives the old share of them only once it can be compared', async () => {
    renderApp('/kecepatan?from=2026-06-01&to=2026-08-31')
    expect(await figure(t('speed.notContacted'))).toContain('sebelumnya 61 (19,6%)')
  })

  it('counts the leads nobody contacted, next to how long the others waited', async () => {
    renderApp('/kecepatan')
    expect(await figure(t('speed.notContacted'))).toBe(
      'Belum dihubungi7922,8% dari semua prospektermasuk yang gugur tanpa dihubungisebelumnya 61',
    )
    expect(await figure(t('metric.median_seconds_to_contact'))).toBe(
      'Median kontak pertama47 menitdari 268 yang sudah dihubungi, 79 belum+9 menit memburuk dari 38 menit',
    )
    const groups = screen.getAllByRole('listitem').map((item) => item.textContent)
    expect(groups).toContain('5\u201315 menit42 (12,1%)33,3% menang')
    expect(groups.at(-1)).toBe('Belum dihubungi79 (22,8%)')
    expect(queryOf('response-time')).toEqual({ ...usual, compare: 'previous' })
  })

  it('has the same numbers as a table', async () => {
    renderApp('/kecepatan?from=2024-06-03&to=2024-06-30')
    await figure(t('speed.notContacted'))
    expect(screen.queryByText(/tidak ditampilkan/)).not.toBeInTheDocument()
    click(t('chart.asTable'))
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    const cells = rows.map((row) => [...row.children].map((cell) => cell.textContent))
    expect(cells).toHaveLength(7)
    expect(cells[1]).toEqual(['5\u201315 menit', '42', '12,1%', '14', '33,3%', '47', '36,2%'])
    expect(cells[6]).toEqual(['Belum dihubungi', '79', '22,8%', '0', '\u2013', '61', '\u2013'])
  })

  it('leaves the win rates of the previous period out while they cannot be compared', async () => {
    renderApp('/kecepatan')
    await figure(t('speed.notContacted'))
    expect(screen.getByText(/tidak ditampilkan/)).toHaveTextContent(t('speed.early'))
    click(t('chart.asTable'))
    expect(screen.queryByRole('columnheader', { name: t('speed.winRateBefore') })).toBeNull()
    // Of the leads that waited as long, not of all.
    expect(screen.getByRole('columnheader', { name: 'Menang di kelompok ini' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: t('speed.leadsBefore') })).toBeInTheDocument()
  })

  it('says which win rates are of leads that are mostly still open', async () => {
    const { buckets } = responseTimeNow
    // 12 won and 3 lost of 31: 16 are open. With 4 lost it would be 15.
    const young = buckets.map((bucket, index) => (index === 0 ? { ...bucket, lost: 3 } : bucket))
    server.use(
      answer('response-time', { timezone, current: { ...responseTimeNow, buckets: young } }),
    )
    renderApp('/kecepatan')
    await figure(t('speed.notContacted'))
    const open = screen.getByText(t('sources.mostlyOpen'))
    expect(open.closest('li')).toHaveTextContent('Di bawah 5 menit')
    click(t('chart.asTable'))
    expect(screen.getByText(t('sources.mostlyOpen')).closest('tr')).toHaveTextContent(
      'Di bawah 5 menit',
    )
  })

  it('has no times when nobody was contacted, but still says how many are waiting', async () => {
    const waiting = { ...responseTimeOf([], [], 6), median_seconds: null, p90_seconds: null }
    server.use(answer('response-time', { timezone, current: waiting }))
    renderApp('/kecepatan')
    expect(await figure(t('speed.notContacted'))).toContain('6100,0% dari semua prospek')
    expect(await figure(t('speed.p90'))).toBe(
      '90% kontak pertama dalam\u2013dari 0 yang sudah dihubungi, 6 belum',
    )
  })

  it('says what to do when no leads came in', async () => {
    const nothing = { ...responseTimeOf([], [], 0), median_seconds: null, p90_seconds: null }
    server.use(answer('response-time', { timezone, current: nothing, previous: nothing }))
    renderApp('/kecepatan')
    expect(await screen.findByText(t('report.empty'))).toBeInTheDocument()
    expect(screen.queryByText(t('speed.p90'))).not.toBeInTheDocument()
  })

  it('fails and recovers', async () => {
    server.use(http.get(report('response-time'), () => problem(422), { once: true }))
    renderApp('/kecepatan')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    click(t('action.retry'))
    expect(await figure(t('metric.leads'))).toContain('347')
  })
})
