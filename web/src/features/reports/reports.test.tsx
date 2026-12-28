import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { t } from '../../lib/i18n'
import { stopClock } from '../../test/clock'
import { FakeApi, owner, problem } from '../../test/fakeApi'
import { darma, instagram, rizal, rizalDetail, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import {
  breakdownItem,
  daily,
  funnelOf,
  heatmapOf,
  november,
  october,
  overviewBefore,
  overviewNow,
  reportOf,
  responseTimeBefore,
  responseTimeNow,
  responseTimeOf,
} from '../../test/reports'
import { apiUrl, server } from '../../test/server'

const report = (name: string) => apiUrl(`/api/v1/analytics/${name}`)
// The usual quarter on the day of the clock below.
const usual = { from: '2026-10-01', to: '2026-12-26' }

let asked: { name: string; query: Record<string, string> }[]

const answer = (name: string, body: unknown) =>
  http.get(report(name), ({ request }) => {
    asked.push({ name, query: Object.fromEntries(new URL(request.url).searchParams) })
    return HttpResponse.json(body as object)
  })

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
    http.get(apiUrl('/api/v1/leads'), () =>
      HttpResponse.json({ items: [rizal], next_cursor: null }),
    ),
    answer('overview', { ...reportOf, current: overviewNow, previous: overviewBefore }),
    answer('funnel', {
      ...reportOf,
      current: funnelOf([347, 268, 151, 102, 64], [12, 71, 23, 19]),
      previous: funnelOf([312, 251, 149, 108, 71], [9, 80, 31, 28], october),
    }),
    answer('response-time', {
      ...reportOf,
      current: responseTimeNow,
      previous: responseTimeBefore,
    }),
    answer('heatmap', { ...reportOf, current: heatmapOf([[1, 9, 40]]) }),
    answer('breakdown', { ...reportOf, current: { ...november, items: [] } }),
    answer('timeseries', {
      ...reportOf,
      current: daily(november, [11, 17, null]),
      previous: daily(october, [9, 12, 14]),
    }),
  )
})

const queryOf = (name: string) => asked.filter((one) => one.name === name).at(-1)?.query
const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
}
// The chart over time, once its numbers are there.
const trend = async () => {
  const panel = within(await screen.findByRole('region', { name: / per (hari|bulan)( masuk)?$/ }))
  await waitFor(() => {
    expect(panel.getByRole('button')).not.toHaveAttribute('aria-disabled')
  })
  return panel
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
  won_in_period: { leads: 0, revenue_idr: 0, without_value: 0 },
  median_seconds_to_contact: null,
}

describe('overview', () => {
  it('shows every figure next to the previous period', async () => {
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk347+11,2% dari 312')
    // It ends today: too early to compare a rate or the revenue.
    expect(await figure(t('metric.win_rate'))).toBe(
      'Menang18,4%64 dari 347Dari yang sudah selesai: 33,9%',
    )
    expect(await figure(t('metric.revenue_idr'))).toMatch(
      /^Nilai menangRp\s186,41\sjtdari prospek yang masuk di periode ini3 yang menang belum diisi nilainyaYang menang di periode ini, kapan pun masuknya: Rp\s214,5\sjt dari 71 prospek, 2 di antaranya belum diisi nilainya\.Sebelumnya Rp\s171,25\sjt dari 58, 4 di antaranya belum diisi nilainya\.$/,
    )
    const figures = screen.getByRole('region', { name: t('overview.figures') })
    expect([...figures.querySelectorAll('dt')].map((term) => term.textContent)).toEqual([
      'Prospek masuk',
      'Menang',
      'Nilai menang',
    ])
  })

  it.each([
    ['nothing was won', emptyOverview, 1, 0, 0],
    [
      'all were won after it',
      { ...overviewNow, won_in_period: emptyOverview.won_in_period },
      0,
      1,
      0,
    ],
    ['the API does not know it yet', { ...overviewNow, won_in_period: undefined }, 0, 0, 0],
  ])('says what was won in the period, if %s', async (_, current, nothing, later, something) => {
    server.use(answer('overview', { ...reportOf, current }))
    renderApp('/')
    await figure(t('metric.revenue_idr'))
    expect(screen.queryAllByText('Tidak ada yang menang di periode ini.')).toHaveLength(nothing)
    expect(screen.queryAllByText('Semuanya menang sesudah periode ini.')).toHaveLength(later)
    expect(screen.queryAllByText(/kapan pun masuknya/)).toHaveLength(something)
  })

  it('starts a new business with what to do first, without figures and filters', async () => {
    server.use(answer('overview', { ...reportOf, first_lead_at: null, current: emptyOverview }))
    renderApp('/')
    expect(await screen.findByRole('link', { name: t('newLead.title') })).toHaveAttribute(
      'href',
      '/prospek/baru',
    )
    expect(screen.getByRole('link', { name: t('import.title') })).toBeInTheDocument()
    expect(screen.queryByText(t('metric.leads'))).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
  })

  it('judges the rates of a period that ended over a month ago', async () => {
    renderApp('/?from=2024-06-03&to=2024-06-30')
    expect(await figure(t('metric.win_rate'))).toBe(
      'Menang18,4%64 dari 347\u22124,4 poin memburuk dari 22,8%Dari yang sudah selesai: 33,9%',
    )
  })

  it.each([
    ['/', false],
    ['/?from=2024-06-03&to=2024-06-30', true],
  ])('compares the revenue only once the period ended over a month ago: %s', async (path, is) => {
    // 186.4 million is 6.8% less than 200 million.
    const previous = { ...overviewBefore, revenue_idr: 200_000_000 }
    server.use(answer('overview', { ...reportOf, current: overviewNow, previous }))
    renderApp(path)
    const text = (await figure(t('metric.revenue_idr'))) ?? ''
    expect(text.includes('\u22126,8% memburuk dari Rp')).toBe(is)
  })

  describe('says that it is too early to compare', () => {
    const long = '?from=2024-06-03&to=2024-06-30'
    // 64 won and 109 lost of 347: 174 are open, one more than half.
    const mostlyOpen = { ...overviewNow, lost: 109 }
    const funnelThen = funnelOf([347, 268, 151, 102, 64], [12, 55, 23, 19])
    const count = () => (document.body.textContent.match(/belum bisa dibandingkan/gi) ?? []).length

    it.each([
      ['a running quarter', '', overviewNow, overviewBefore, 1],
      ['an old period', long, overviewNow, overviewBefore, 0],
      ['an old period with mostly open leads', long, mostlyOpen, overviewBefore, 1],
      ['a period after one without leads', '', overviewNow, emptyOverview, 0],
      ['a period without leads', '', emptyOverview, overviewBefore, 0],
    ])('once on the page, or not at all: %s', async (_, search, current, previous, times) => {
      server.use(
        answer('overview', { ...reportOf, current, previous }),
        ...(current === mostlyOpen
          ? [answer('funnel', { ...reportOf, current: funnelThen, previous: funnelThen })]
          : []),
      )
      renderApp(`/${search}`)
      await figure(t('metric.leads'))
      await screen.findByText(t('funnel.leak'))
      // The key of the chart is there once it is drawn.
      await screen.findByText(/^1\W+30 Nov 2026$/)
      expect(count()).toBe(times)
      expect(screen.queryAllByText(t('report.early'))).toHaveLength(times)
      for (const button of screen.getAllByRole('button', { name: t('chart.asTable') })) {
        fireEvent.click(button)
      }
      const notes = screen.queryByRole('button', { name: t('notes.open') })
      if (notes !== null) fireEvent.click(notes)
      expect(count()).toBe(times)
    })
  })

  it('compares nothing with a period before that was only partly recorded', async () => {
    // The first lead came in a day after the period before began.
    const begun = { ...reportOf, first_lead_at: '2026-10-03T03:00:00Z' }
    const funnel = funnelOf([347, 268, 151, 102, 64], [12, 71, 23, 19])
    server.use(
      answer('overview', {
        ...begun,
        current: overviewNow,
        previous: { ...overviewBefore, leads: 14, won: 1, revenue_idr: 2_000_000 },
      }),
      answer('funnel', { ...begun, current: funnel, previous: funnel }),
      answer('timeseries', {
        ...begun,
        current: daily(november, [11, 17]),
        previous: daily(october, [0, 14]),
      }),
    )
    renderApp('/?from=2024-06-03&to=2024-06-30')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk347')
    expect(await figure(t('metric.win_rate'))).toBe(
      'Menang18,4%64 dari 347Dari yang sudah selesai: 33,9%',
    )
    expect(screen.getByText(t('report.begun', { day: '3 Okt 2026' }))).toBeInTheDocument()

    // The key of the chart has only the period itself.
    await screen.findByText(/^1\W+30 Nov 2026$/)
    expect(screen.queryByText(/31 Okt 2026/)).not.toBeInTheDocument()
    for (const button of screen.getAllByRole('button', { name: t('chart.asTable') })) {
      fireEvent.click(button)
    }
    expect(
      screen.queryByRole('columnheader', { name: t('trend.previous') }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('columnheader', { name: t('funnel.reachedBefore') }),
    ).not.toBeInTheDocument()

    click(t('notes.open'))
    expect(screen.getByText(/^Belum ada\. Periode sebelumnya/)).toHaveTextContent('3 Okt 2026')
  })

  it('does not call an old period worse while most of its leads are still open', async () => {
    const mostlyOpen = { ...overviewNow, lost: 109 }
    server.use(answer('overview', { ...reportOf, current: mostlyOpen, previous: overviewBefore }))
    renderApp('/?from=2024-06-03&to=2024-06-30&metric=win_rate')
    expect(await figure(t('metric.win_rate'))).toMatch(/^Menang18,4%64 dari 347Dari yang/)
    expect(await figure(t('metric.revenue_idr'))).not.toContain('dari Rp')
    expect(await figure(t('metric.leads'))).toContain('+11,2% membaik')
  })

  it('says that a figure is the same, and not that it changed by nothing', async () => {
    const previous = { ...overviewBefore, leads: 347 }
    server.use(answer('overview', { ...reportOf, current: overviewNow, previous }))
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk347sama seperti sebelumnya')
  })

  it('gives a small change without a color or a word about it', async () => {
    const previous = { ...overviewBefore, leads: 348 }
    server.use(answer('overview', { ...reportOf, current: overviewNow, previous }))
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk347\u22120,3% dari 348')
    const change = screen.getByText('\u22120,3%')
    expect(change).not.toHaveClass('text-buruk')
    expect(change).not.toHaveClass('text-baik')
  })

  it('has no rates for a period without leads', async () => {
    server.use(
      answer('overview', { ...reportOf, current: emptyOverview, previous: overviewBefore }),
    )
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk0\u2212100,0% dari 312')
    expect(await figure(t('metric.win_rate'))).toBe('Menang\u2013')
    // There is nothing to say how it was counted.
    expect(screen.queryByRole('button', { name: t('notes.open') })).not.toBeInTheDocument()
  })

  it('has no change after a period without leads', async () => {
    server.use(answer('overview', { ...reportOf, current: overviewNow, previous: emptyOverview }))
    renderApp('/')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk347sebelumnya 0')
    expect(await figure(t('metric.win_rate'))).toBe(
      'Menang18,4%64 dari 347sebelumnya tidak adaDari yang sudah selesai: 33,9%',
    )
  })

  it('asks every report for the usual quarter at once', async () => {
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
    release?.()
  })

  it('shows the chart as a table, and gaps as gaps', async () => {
    renderApp('/')
    const button = (await trend()).getByRole('button')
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
    await screen.findByRole('heading', { name: 'Menang per hari masuk' })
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
    const panel = await trend()
    await panel.findByRole('list')
    expect(panel.getAllByRole('listitem')).toHaveLength(columns / 2)
    fireEvent.click(panel.getByRole('button'))
    expect(panel.getAllByRole('columnheader')).toHaveLength(columns)
  })

  it('has three numbers for the chart, and shows the usual one for one that is gone', async () => {
    renderApp('/?metric=median_seconds_to_contact')
    const panel = await trend()
    expect(panel.getByRole('heading')).toHaveTextContent('Prospek masuk per hari')
    expect(panel.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Prospek masuk',
      'Menang',
      'Nilai menang',
    ])
    expect(queryOf('timeseries')?.metric).toBe('leads')
  })

  it('fails and recovers one report at a time', async () => {
    server.use(http.get(report('funnel'), () => problem(422), { once: true }))
    renderApp('/')
    await figure(t('metric.leads'))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    click(t('action.retry'))
    expect(await screen.findByText(t('funnel.leak'))).toBeInTheDocument()
  })

  it('does not send a business without any lead to another period', async () => {
    const nothing = { ...reportOf, first_lead_at: null, current: funnelOf([0, 0, 0, 0, 0], []) }
    server.use(
      answer('funnel', nothing),
      answer('timeseries', { ...nothing, current: daily(november, [0, 0]) }),
    )
    renderApp('/')
    expect(await screen.findByText(t('leads.empty'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t('newLead.title') })).toBeInTheDocument()
    await screen.findByText(t('trend.empty'))
    expect(document.body).not.toHaveTextContent(/periode lain/)
  })

  it('says what to do when no leads came in', async () => {
    const nothing = funnelOf([0, 0, 0, 0, 0], [])
    server.use(
      answer('funnel', { ...reportOf, current: nothing, previous: nothing }),
      answer('timeseries', { ...reportOf, current: daily(november, [0, 0]) }),
    )
    renderApp('/')
    expect(await screen.findByText(t('report.empty'))).toBeInTheDocument()
    expect(await screen.findByText(t('trend.empty'))).toBeInTheDocument()
    for (const button of screen.getAllByRole('button', { name: t('chart.asTable') })) {
      expect(button).toBeDisabled()
    }
  })
})

describe('whom to contact, on the first page', () => {
  const counts = { due: 6, new: 12, quiet: 9, new_over_30: 26, quiet_over_30: 41, any_leads: true }
  const show = (body: object | null) => {
    server.use(
      http.get(apiUrl('/api/v1/leads/to-contact/counts'), () =>
        body === null ? problem(404) : HttpResponse.json(body),
      ),
    )
    renderApp('/')
  }

  it('is one line with the number, which leads to them', async () => {
    show(counts)
    expect(
      await screen.findByRole('link', { name: /Perlu dihubungi: 27 prospek/ }),
    ).toHaveAttribute('href', '/prospek?contact=due')
  })

  it('says that there is nobody', async () => {
    show({ ...counts, due: 0, new: 0, quiet: 0 })
    expect(await screen.findByText(t('contact.nobody'))).toBeInTheDocument()
  })

  it.each([
    ['before there are leads', { ...counts, due: 0, new: 0, quiet: 0, any_leads: false }],
    ['when the number is not known', null],
  ])('says nothing %s', async (_, body) => {
    show(body)
    await screen.findByText(t('metric.leads'), { selector: 'dt' })
    await waitFor(() => {
      expect(screen.queryByText(t('contact.nobody'))).not.toBeInTheDocument()
      expect(screen.queryByText(/Perlu dihubungi/)).not.toBeInTheDocument()
    })
  })
})

describe('why leads were lost', () => {
  const reasons = {
    lost: 125,
    reasons: [
      { reason: 'none', leads: 40 },
      { reason: 'no_reply', leads: 31 },
      { reason: 'other', leads: 33 },
      { reason: 'price', leads: 21 },
    ],
  }

  it('has a number for every reason, which opens those leads', async () => {
    server.use(answer('lost-reasons', { ...november, ...reasons }))
    renderApp(`/?from=2026-11-01&to=2026-11-30&source_id=${instagram.id}`)
    const list = within(await screen.findByRole('list', { name: t('lost.title') }))
    // The two that say nothing come last.
    expect(list.getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      'Tidak membalas31',
      'Harga21',
      'Lainnya33',
      'Belum diisi40',
    ])
    const link = list.getByRole('link', {
      name: '40, buka daftar prospek dengan alasan Belum diisi',
    })
    const target = new URL(link.getAttribute('href') ?? '', 'http://x')
    expect(target.pathname).toBe('/prospek')
    expect(Object.fromEntries(target.searchParams)).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      source_id: instagram.id,
      stage: 'lost',
      lost_reason: 'none',
    })
    expect(queryOf('lost-reasons')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      source_id: instagram.id,
    })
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
    server.use(answer('timeseries', { ...reportOf, current: daily(november, [0, null]) }))
    renderApp('/?metric=win_rate')
    fireEvent.click((await trend()).getByRole('button'))
    expect(screen.getByRole('rowheader', { name: '1 Nov' }).nextElementSibling).toHaveTextContent(
      '0,0%',
    )
  })
})

describe('the day that has just begun', () => {
  // It is 26 December 2026, see test/clock.ts.
  const december = (to: string) => ({ from: '2026-12-23', to })
  const said = () => screen.queryByText(/belum ikut digambar/)

  it.each([
    [0, 'Hari ini belum selesai, jadi belum ikut digambar. Sejauh ini: 0.'],
    [3, 'Hari ini belum selesai, jadi belum ikut digambar. Sejauh ini: 3.'],
  ])('is said below the chart and not drawn: %d', async (leads, text) => {
    const current = daily(december('2026-12-26'), [11, 17, 9, leads])
    server.use(answer('timeseries', { ...reportOf, current }))
    renderApp('/?from=2026-12-23&to=2026-12-26')
    const panel = await trend()
    expect(await panel.findByText(text)).toBeInTheDocument()
    fireEvent.click(panel.getByRole('button'))
    expect(screen.getByRole('rowheader', { name: '26 Des' }).nextElementSibling).toHaveTextContent(
      String(leads),
    )
  })

  it('is all there is on the first day of a business', async () => {
    server.use(
      answer('timeseries', { ...reportOf, current: daily(december('2026-12-26'), [0, 0, 0, 2]) }),
    )
    renderApp('/?from=2026-12-23&to=2026-12-26')
    expect(await screen.findByText(t('trend.empty'))).toBeInTheDocument()
    expect(said()).toHaveTextContent('Sejauh ini: 2.')
    expect(screen.queryByText(t('trend.emptyAdvice'))).not.toBeInTheDocument()
  })

  it('does not blame today for a chart that is empty anyway', async () => {
    server.use(
      answer('timeseries', { ...reportOf, current: daily(december('2026-12-26'), [0, 0, 0, 0]) }),
    )
    renderApp('/?from=2026-12-23&to=2026-12-26')
    expect(await screen.findByText(t('trend.emptyAdvice'))).toBeInTheDocument()
    expect(screen.queryByText(/Sejauh ini/)).not.toBeInTheDocument()
  })

  it.each([
    ['a period that is over', '2026-12-25', [11, 17, 9]],
    ['today without a rate', '2026-12-26', [11, 17, 9, null]],
  ])('is no matter for %s', async (_, to, values) => {
    server.use(answer('timeseries', { ...reportOf, current: daily(december(to), values) }))
    renderApp(`/?from=2026-12-23&to=${to}`)
    await (await trend()).findByRole('list')
    expect(said()).not.toBeInTheDocument()
  })
})

describe('a moved lead', () => {
  it('is counted in its new stage when the report is opened again', async () => {
    const detail = { ...rizalDetail, lead: { ...rizal, stage: 'qualified' } }
    server.use(
      http.get(apiUrl(`/api/v1/leads/${rizal.id}`), () => HttpResponse.json(rizalDetail)),
      http.post(apiUrl(`/api/v1/leads/${rizal.id}/events`), () => HttpResponse.json(detail)),
    )
    renderApp('/respons')
    await screen.findByText(t('metric.median_seconds_to_contact'), { selector: 'dt' })
    fireEvent.click(screen.getByRole('link', { name: t('leads.title') }))
    fireEvent.click(await screen.findByRole('link', { name: rizal.contact_name }))
    fireEvent.click(await screen.findByRole('button', { name: t('lead.next.contacted') }))
    await screen.findByText(/^Dipindahkan ke Memenuhi syarat, dicatat pukul/)

    const times = () => asked.filter(({ name }) => name === 'response-time').length
    expect(times()).toBe(1)
    fireEvent.click(screen.getByRole('link', { name: t('response.title') }))
    await waitFor(() => {
      expect(times()).toBe(2)
    })
  })
})

describe('report filters', () => {
  it('go to the address, to every request, to the next report and to the list', async () => {
    const { address } = renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: t('filter.more') }))
    await screen.findByRole('option', { name: whatsapp.name })
    fireEvent.change(screen.getByLabelText(t('leads.source')), { target: { value: whatsapp.id } })
    await screen.findByRole('button', { name: t('filter.clear') })
    click('Q3')
    const quarter = { from: '2026-07-01', to: '2026-09-30' }
    const dates = 'from=2026-07-01&to=2026-09-30'
    await arrivesAt(address, `/?source_id=${whatsapp.id}&${dates}`)
    await waitFor(() => {
      expect(queryOf('overview')).toEqual({
        ...quarter,
        source_id: whatsapp.id,
        compare: 'previous',
      })
    })

    const carried = `?${dates}&source_id=${whatsapp.id}`
    fireEvent.click(screen.getByRole('link', { name: t('response.title') }))
    await screen.findByRole('heading', { level: 1, name: t('response.title') })
    expect(address()).toBe(`/respons${carried}`)
    expect(screen.getByRole('button', { name: 'Q3', pressed: true })).toBeInTheDocument()
    const chip = 'Hapus filter Sumber: WhatsApp'
    expect(await screen.findByRole('button', { name: chip })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: t('leads.title') }))
    await screen.findByRole('heading', { level: 1, name: t('leads.title') })
    // Without the dates: the list opens with every lead.
    expect(address()).toBe(`/prospek?source_id=${whatsapp.id}`)
    expect(await screen.findByRole('button', { name: chip })).toBeInTheDocument()
  })

  it.each(['/', '/asal-prospek', '/respons', '/kohort'])(
    'can be removed one by one on %s, without losing the focus',
    async (path) => {
      const both = `source_id=${whatsapp.id}&partner_id=${darma.id}`
      const { address } = renderApp(`${path}?${both}`)
      const chips = () => screen.findByRole('group', { name: t('filter.active') })
      const chip = (name: string) => within(document.body).findByRole('button', { name })
      fireEvent.click(await chip(`Hapus filter Mitra: ${darma.name}`))
      await arrivesAt(address, `${path}?source_id=${whatsapp.id}`)
      expect(await chips()).toHaveFocus()
      fireEvent.click(await chip(`Hapus filter Sumber: ${whatsapp.name}`))
      await arrivesAt(address, path)
      await waitFor(() => {
        expect(screen.queryByRole('group', { name: t('filter.active') })).not.toBeInTheDocument()
      })
      expect(screen.getByRole('button', { name: 'Periode: Q4 2026' })).toHaveFocus()
    },
  )

  it('do not send what the address has wrong, but say so', async () => {
    const { address } = renderApp('/?from=2026-02-31&to=2026-03-31&source_id=whatsapp')
    await screen.findByRole('button', { name: 'Q4', pressed: true })
    await waitFor(() => {
      expect(queryOf('funnel')).toEqual({ ...usual, compare: 'previous' })
    })
    // What is shown is the usual quarter, so there is nothing to clear. Picking it puts the
    // address right.
    expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
    click('Q4')
    await arrivesAt(address, '/?from=2026-10-01&to=2026-12-31&source_id=whatsapp')
    await waitFor(() => {
      expect(screen.queryByText(/yang ditampilkan Q4 2026/)).not.toBeInTheDocument()
    })
  })

  it.each([
    ['/?to=2026-01-31', 'period.unusableNoStart'],
    ['/?from=2020-01-01', 'period.unusableTooLong'],
    ['/kohort?to=2026-01-31', 'period.unusableNoStart'],
    ['/respons?from=2026-03-31&to=2026-03-01', 'period.unusable'],
  ] as const)('say that the dates of %s are not the ones shown', async (path, key) => {
    server.use(answer('cohorts', { ...reportOf, current: { ...november, cohorts: [] } }))
    renderApp(path)
    expect(await screen.findByText(t(key, { quarter: 'Q4 2026' }))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Q4', pressed: true })).toBeInTheDocument()
  })

  it('can all be cleared, without losing the focus', async () => {
    const { address } = renderApp(`/?from=2024-06-03&to=2024-09-30&source_id=${whatsapp.id}`)
    await screen.findByText(t('funnel.leak'))
    click(t('filter.clear'))
    await arrivesAt(address, '/')
    // The page is drawn a moment after the address changes.
    await screen.findByRole('button', { name: 'Q4', pressed: true })
    expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
    // Without a style sheet the button for phones is there too, and comes last.
    expect(screen.getByRole('button', { name: 'Periode: Q4 2026' })).toHaveFocus()
  })

  it('use the day it is for the organization', async () => {
    // 1 December in Jayapura, still 30 November in Jakarta.
    stopClock('2026-11-30T16:00:00Z')
    const fake = new FakeApi()
    fake.signedInBefore({
      ...owner,
      organization: { ...owner.organization, timezone: 'Asia/Jayapura' },
    })
    server.use(...fake.handlers)
    renderApp('/')
    await waitFor(() => {
      expect(queryOf('funnel')).toMatchObject({ from: '2026-10-01', to: '2026-12-01' })
    })
  })
})

describe('where leads are held up', () => {
  const panel = async () => within(await screen.findByRole('region', { name: t('funnel.caption') }))
  const showTable = async () => {
    fireEvent.click((await panel()).getByRole('button', { name: t('chart.asTable') }))
  }

  it('says who is held up where, and where most are lost', async () => {
    renderApp('/')
    const leak = await screen.findByText(t('funnel.leak'))
    // 71 of 268. More are held up there too, but those can still get further.
    expect(leak.closest('p')).toHaveTextContent(
      'Kebocoran terbesar: dari 268 yang dihubungi, 71 tidak jadi sebelum memenuhi syarat (26,5%).',
    )
    const [key] = (await panel()).getAllByRole('list')
    expect(key).toHaveTextContent(/^Masih jalan 158Tidak jadi 125$/)
    const held = screen.getByRole('heading', { name: t('funnel.notQualified') }).closest('li')
    expect(held).toHaveTextContent('43,7% dari 268 yang dihubungi')
    expect(held).toHaveTextContent('46 masih jalan71 tidak jadi')
  })

  it('gives no percentage of a handful of leads, only where most were lost', async () => {
    server.use(answer('funnel', { ...reportOf, current: funnelOf([10, 7, 5, 3, 1], [2, 1, 0, 0]) }))
    renderApp('/')
    expect(
      await screen.findByText('Paling banyak tidak jadi sebelum dihubungi: 2 prospek.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(t('funnel.leak'))).not.toBeInTheDocument()
  })

  it('does not claim a leak when nobody was lost', async () => {
    server.use(answer('funnel', { ...reportOf, current: funnelOf([9, 7, 5, 3, 0], []) }))
    renderApp('/')
    await screen.findByRole('heading', { name: t('funnel.notWon') })
    expect(screen.queryByText(t('funnel.leak'))).not.toBeInTheDocument()
    expect(screen.queryByText(/^Paling banyak/)).not.toBeInTheDocument()
  })

  it.each(['chart', 'table'])(
    'opens the list with the leads it counted, in the %s',
    async (view) => {
      renderApp(`/?from=2024-06-03&to=2024-06-30&source_id=${whatsapp.id}&partner_id=${darma.id}`)
      await screen.findByText(t('funnel.leak'))
      if (view === 'table') await showTable()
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
    server.use(answer('funnel', { ...reportOf, current: funnelOf([9, 7, 5, 3, 1], [2, 0, 0, 0]) }))
    renderApp('/')
    await screen.findByText(/^Paling banyak/)
    expect(screen.getAllByRole('link', { name: /tahapnya sekarang/ })).toHaveLength(3)
    expect(screen.getByText('0 masih jalan')).toBeInTheDocument()
  })

  it('has the same numbers as a table', async () => {
    renderApp('/?from=2024-06-03&to=2024-06-30')
    await screen.findByText(t('funnel.leak'))
    await showTable()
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

  it.each([
    ['the period is young', '/', funnelOf([312, 251, 149, 108, 71], [9, 80, 31, 28], october)],
    [
      'no leads came in before',
      '/?from=2024-06-03&to=2024-06-30',
      funnelOf([0, 0, 0, 0, 0], [], october),
    ],
  ])('leaves the previous period out of the table while %s', async (_, path, previous) => {
    const current = funnelOf([347, 268, 151, 102, 64], [12, 71, 23, 19])
    server.use(answer('funnel', { ...reportOf, current, previous }))
    renderApp(path)
    await screen.findByText(t('funnel.leak'))
    await showTable()
    expect((await panel()).getAllByRole('columnheader')).toHaveLength(6)
  })
})

describe('how the numbers are counted', () => {
  const open = async () => {
    const button = await screen.findByRole('button', { name: t('notes.open') })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    button.focus()
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(button).toHaveFocus()
    return button
  }
  const note = (term: string) =>
    [...document.querySelectorAll('dt')]
      .filter(({ textContent }) => textContent === term)
      .at(-1)
      // Dates are written with thin spaces.
      ?.nextElementSibling?.textContent.replaceAll('\u2009', ' ')

  it.each(['/', '/asal-prospek', '/respons'])(
    'is folded away at the end of %s, with the dates it is compared with',
    async (path) => {
      const items = [breakdownItem(whatsapp, 141, 45, 96)]
      server.use(answer('breakdown', { ...reportOf, current: { ...november, items } }))
      renderApp(path)
      await screen.findByRole('heading', { level: 1 })
      const button = await open()
      expect(note(t('notes.before'))).toBe(
        '6 Jul – 30 Sep 2026, yaitu 87 hari tepat sebelum periode ini.',
      )
      const controlled = document.getElementById(button.getAttribute('aria-controls') ?? '')
      expect(controlled).toHaveTextContent(t('notes.before'))
      fireEvent.click(button)
      expect(button).toHaveAttribute('aria-expanded', 'false')
      expect(controlled).toBeEmptyDOMElement()
    },
  )

  it('says what each stage means', async () => {
    renderApp('/')
    await open()
    expect(note(t('stage.contacted'))).toBe(t('stage.contacted.about'))
  })

  it.each([
    // A quarter that is running is counted from its last day, narrowed dates from theirs.
    ['/', '31 Jan 2027'],
    ['/?from=2026-12-01&to=2026-12-10', '10 Jan 2027'],
  ])('gives the first day of the comparison for %s', async (path, day) => {
    renderApp(path)
    await screen.findByText(t('report.early'))
    await open()
    expect(note(t('notes.wait'))).toContain(`mulai ${day},`)
  })

  it('has no such day for a period that is compared already', async () => {
    renderApp('/?from=2026-07-01&to=2026-09-30')
    await figure(t('metric.leads'))
    await open()
    expect(note(t('notes.wait'))).toBeUndefined()
  })
})

describe('how fast leads are contacted', () => {
  const chart = async () => within(await screen.findByRole('region', { name: t('speed.caption') }))
  const typical = async () => {
    const label = t('metric.median_seconds_to_contact')
    const term = await screen.findByText(label, { selector: 'dt' })
    return term.parentElement?.textContent
  }
  const showTable = async () => {
    fireEvent.click((await chart()).getByRole('button', { name: t('chart.asTable') }))
  }

  it('says how long they usually wait, and how many are missing from that', async () => {
    renderApp('/respons')
    expect(await typical()).toBe(
      'Biasanya dihubungi dalam47 menitdari 268 yang sudah dihubungiBelum dihubungi: 67 masih jalan, 12 tidak jadi+9 menit memburuk dari 38 menit',
    )
    const groups = (await chart()).getAllByRole('listitem').map((item) => item.textContent)
    expect(groups).toHaveLength(6)
    expect(groups).toContain('5\u201315 menit42 prospek33,3% menang')
    // Said once, above.
    expect(groups.join()).not.toMatch(/belum dihubungi/i)
    expect(queryOf('response-time')).toEqual({ ...usual, compare: 'previous' })
  })

  it('names the difference by waiting time, and that it need not be the reason', async () => {
    renderApp('/respons')
    await typical()
    // 45 of 144 against 19 of 124.
    expect(
      screen.getByText(t('insights.wait.more'), { exact: false }).closest('p'),
    ).toHaveTextContent(
      'Yang dihubungi dalam 1 jam lebih sering menang: 31,3%, yang dihubungi lebih lama 15,3%.',
    )
    expect(screen.getByText(t('response.cause'))).toBeInTheDocument()
  })

  it('links to those still waiting, with the period of the report', async () => {
    renderApp(`/respons?source_id=${whatsapp.id}`)
    await typical()
    expect(screen.getByRole('link', { name: /^67 masih jalan/ })).toHaveAttribute(
      'href',
      `/prospek?from=2026-10-01&to=2026-12-31&stage=new&source_id=${whatsapp.id}`,
    )
  })

  it('is not compared with a period before that was only partly recorded', async () => {
    server.use(
      answer('response-time', {
        ...reportOf,
        first_lead_at: '2026-10-03T03:00:00Z',
        current: responseTimeNow,
        previous: responseTimeBefore,
      }),
    )
    renderApp('/respons')
    expect(await typical()).toBe(
      'Biasanya dihubungi dalam47 menitdari 268 yang sudah dihubungiBelum dihubungi: 67 masih jalan, 12 tidak jadi',
    )
    // Only the notes say why. The sentence of the page is about something else here.
    expect(screen.queryByText(t('report.begun', { day: '3 Okt 2026' }))).not.toBeInTheDocument()
    click(t('notes.open'))
    expect(screen.getByText(/^Belum ada\. Periode sebelumnya/)).toHaveTextContent('3 Okt 2026')
  })

  it('has no line about missing leads when everybody was contacted', async () => {
    const all = responseTimeOf([31, 42, 71, 63, 44, 17], [12, 14, 19, 12, 6, 1], 0)
    server.use(answer('response-time', { ...reportOf, current: all }))
    renderApp('/respons')
    expect(await typical()).toBe('Biasanya dihubungi dalam47 menitdari 268 yang sudah dihubungi')
  })

  it('has no such sentence when the difference is not named', async () => {
    const alike = responseTimeOf([100, 100, 100, 100, 60, 40], [20, 20, 20, 20, 12, 8], 80)
    server.use(answer('response-time', { ...reportOf, current: alike }))
    renderApp('/respons')
    await typical()
    expect(screen.queryByText(t('response.cause'))).not.toBeInTheDocument()
    expect(screen.queryByText(/dalam 1 jam lebih/)).not.toBeInTheDocument()
  })

  it('has the same numbers as a table', async () => {
    renderApp('/respons?from=2024-06-03&to=2024-06-30')
    await typical()
    await showTable()
    const rows = within((await chart()).getByRole('table'))
      .getAllByRole('row')
      .slice(1)
    const cells = rows.map((row) => [...row.children].map((cell) => cell.textContent))
    expect(cells).toHaveLength(6)
    expect(cells[1]).toEqual(['5\u201315 menit', '42', '14', '33,3%'])
    // Of the leads that waited as long, not of all.
    expect(screen.getByRole('columnheader', { name: 'Menang di kelompok ini' })).toBeInTheDocument()
  })

  it('says which win rates are of leads that are mostly still open', async () => {
    const { buckets } = responseTimeNow
    // 12 won and 3 lost of 31: 16 are open. With 4 lost it would be 15.
    const young = buckets.map((bucket, index) => (index === 0 ? { ...bucket, lost: 3 } : bucket))
    server.use(
      answer('response-time', { ...reportOf, current: { ...responseTimeNow, buckets: young } }),
    )
    renderApp('/respons')
    await typical()
    const open = screen.getByText(t('sources.mostlyOpen'))
    expect(open.closest('li')).toHaveTextContent('Di bawah 5 menit')
    await showTable()
    expect(screen.getByText(t('sources.mostlyOpen')).closest('tr')).toHaveTextContent(
      'Di bawah 5 menit',
    )
  })

  it('says that nobody was contacted instead of drawing empty bars', async () => {
    const waiting = { ...responseTimeOf([], [], 6), median_seconds: null, p90_seconds: null }
    server.use(answer('response-time', { ...reportOf, current: waiting }))
    renderApp('/respons')
    expect(await typical()).toBe(
      'Biasanya dihubungi dalam\u2013dari 0 yang sudah dihubungiBelum dihubungi: 6 masih jalan, 0 tidak jadi',
    )
    expect((await chart()).getByText(t('speed.none'))).toBeInTheDocument()
    expect((await chart()).queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('says what to do when no leads came in', async () => {
    const nothing = { ...responseTimeOf([], [], 0), median_seconds: null, p90_seconds: null }
    server.use(answer('response-time', { ...reportOf, current: nothing, previous: nothing }))
    renderApp('/respons')
    expect(await screen.findByText(t('report.empty'))).toBeInTheDocument()
    expect(screen.queryByText(t('metric.median_seconds_to_contact'))).not.toBeInTheDocument()
  })

  it('fails and recovers', async () => {
    server.use(http.get(report('response-time'), () => problem(422), { once: true }))
    renderApp('/respons')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    click(t('action.retry'))
    expect(await typical()).toContain('47 menit')
  })
})
