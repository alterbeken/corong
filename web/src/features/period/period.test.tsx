import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { t } from '../../lib/i18n'
import { stopClock } from '../../test/clock'
import { FakeApi, owner, problem } from '../../test/fakeApi'
import { rizal } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { heatmapOf, reportOf, responseTimeNow, responseTimeOf } from '../../test/reports'
import { apiUrl, server } from '../../test/server'

// The days, quarters and addresses are those of docs/analytics.md, "The period".

const leadsUrl = apiUrl('/api/v1/leads')
const responseTimeUrl = apiUrl('/api/v1/analytics/response-time')

let asked: { report: Record<string, string>[]; list: Record<string, string>[] }
let fake: FakeApi
// When the oldest lead came in, or undefined without a lead.
let oldest: string | undefined

beforeEach(() => {
  stopClock()
  localStorage.clear()
  asked = { report: [], list: [] }
  oldest = '2025-06-26T03:00:00Z'
  fake = new FakeApi()
  fake.signedInBefore()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [] })),
    http.get(leadsUrl, ({ request }) => {
      const query = Object.fromEntries(new URL(request.url).searchParams)
      if (query.sort === 'created_at') {
        const items = oldest === undefined ? [] : [{ ...rizal, created_at: oldest }]
        return HttpResponse.json({ items, next_cursor: null })
      }
      asked.list.push(query)
      return HttpResponse.json({ items: [rizal], next_cursor: null })
    }),
    http.get(responseTimeUrl, ({ request }) => {
      asked.report.push(Object.fromEntries(new URL(request.url).searchParams))
      return HttpResponse.json({ ...reportOf, current: responseTimeNow })
    }),
    http.get(apiUrl('/api/v1/analytics/heatmap'), () =>
      HttpResponse.json({ ...reportOf, current: heatmapOf([[1, 9, 40]]) }),
    ),
  )
})

const control = async () => within(await screen.findByRole('group', { name: t('period.label') }))
const quarters = async () =>
  (await control())
    .getAllByRole('button')
    .filter((one) => one.hasAttribute('aria-pressed'))
    .map((one) => `${one.textContent}${one.getAttribute('aria-pressed') === 'true' ? '*' : ''}`)
const years = async () => {
  const select = await (await control()).findByLabelText(t('period.year'))
  return within(select)
    .getAllByRole('option')
    .map((one) => one.textContent)
}
const pickYear = async (year: string) => {
  fireEvent.change(await (await control()).findByLabelText(t('period.year')), {
    target: { value: year },
  })
}
const click = async (name: string) => {
  fireEvent.click((await control()).getByRole('button', { name }))
}
const phoneButton = () => screen.getByRole('button', { name: /^Periode: / })
const arrivesAt = (address: () => string, expected: string) =>
  waitFor(() => {
    expect(address()).toBe(expected)
  })
const dates = async (from: string, to: string) => {
  const form = within(await screen.findByRole('form', { name: t('period.narrow') }))
  fireEvent.change(form.getByLabelText(t('filter.from')), { target: { value: from } })
  fireEvent.change(form.getByLabelText(t('filter.to')), { target: { value: to } })
  fireEvent.click(form.getByRole('button', { name: t('period.apply') }))
  return form
}

const usual = [
  {
    day: '1 January',
    now: '2027-01-01T03:00:00Z',
    name: 'Q4 2026',
    period: { from: '2026-10-01', to: '2026-12-31' },
    text: '1 Okt – 31 Des 2026',
    buttons: ['Q1', 'Q2', 'Q3', 'Q4*'],
    firstYear: '2027',
  },
  {
    day: '14 January',
    now: '2027-01-14T03:00:00Z',
    name: 'Q4 2026',
    period: { from: '2026-10-01', to: '2026-12-31' },
    text: '1 Okt – 31 Des 2026',
    buttons: ['Q1', 'Q2', 'Q3', 'Q4*'],
    firstYear: '2027',
  },
  {
    day: '15 January',
    now: '2027-01-15T03:00:00Z',
    name: 'Q1 2027',
    period: { from: '2027-01-01', to: '2027-01-15' },
    text: '1–15 Jan 2027',
    buttons: ['Q1*'],
    firstYear: '2027',
  },
  {
    day: '31 March',
    now: '2027-03-31T03:00:00Z',
    name: 'Q1 2027',
    period: { from: '2027-01-01', to: '2027-03-31' },
    text: '1 Jan – 31 Mar 2027',
    buttons: ['Q1*'],
    firstYear: '2027',
  },
  {
    day: '29 February',
    now: '2028-02-29T03:00:00Z',
    name: 'Q1 2028',
    period: { from: '2028-01-01', to: '2028-02-29' },
    text: '1 Jan – 29 Feb 2028',
    buttons: ['Q1*'],
    firstYear: '2028',
  },
]

describe('the period nobody picked', () => {
  it.each(usual)('is $name on $day, on a report', async (expected) => {
    stopClock(expected.now)
    renderApp('/respons')
    await waitFor(() => {
      expect(asked.report).toEqual([{ ...expected.period, compare: 'previous' }])
    })
    expect(await quarters()).toEqual(expected.buttons)
    expect((await years())[0]).toBe(expected.firstYear)
    expect(phoneButton()).toHaveAccessibleName(`Periode: ${expected.name}`)
    const shown = screen.getAllByRole('status').map((one) => one.textContent.replace(/\s/g, ' '))
    expect(shown).toContain(expected.text)
    expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
  })

  it.each(usual)('is $name on $day, on the list of leads', async (expected) => {
    stopClock(expected.now)
    renderApp('/prospek')
    await waitFor(() => {
      expect(asked.list).toEqual([expected.period])
    })
    expect(await quarters()).toEqual([...expected.buttons, t('period.all')])
    expect(phoneButton()).toHaveAccessibleName(`Periode: ${expected.name}`)
    expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
  })

  it.each(usual)('has nothing to clear on $day when it is written down', async (expected) => {
    stopClock(expected.now)
    const { from, to } = expected.period
    renderApp(`/respons?from=${from}&to=${to}`)
    expect(await quarters()).toEqual(expected.buttons)
    expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
  })

  it.each([
    ['Asia/Jakarta', '2027-01-15', 'Q1 2027'],
    ['America/New_York', '2026-12-31', 'Q4 2026'],
  ])('goes by the clock in %s', async (zone, to, name) => {
    // Early on 15 January in Jakarta, still the evening of the 14th in New York.
    stopClock('2027-01-14T18:00:00Z')
    fake.signedInBefore({ ...owner, organization: { ...owner.organization, timezone: zone } })
    renderApp('/respons')
    await waitFor(() => {
      expect(asked.report[0]).toMatchObject({ to })
    })
    expect(phoneButton()).toHaveAccessibleName(`Periode: ${name}`)
  })
})

describe('picking a period', () => {
  it('writes the last day of a quarter that is not over, and asks until today', async () => {
    const { address } = renderApp('/respons?from=2026-07-01&to=2026-09-30')
    expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3*', 'Q4'])
    await click('Q4')
    await arrivesAt(address, '/respons?from=2026-10-01&to=2026-12-31')
    await waitFor(() => {
      expect(asked.report.at(-1)).toMatchObject({ from: '2026-10-01', to: '2026-12-26' })
    })
    expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3', 'Q4*'])
  })

  it('has no quarter that has not begun', async () => {
    stopClock('2026-09-30T03:00:00Z')
    renderApp('/respons')
    expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3*'])
  })

  it('goes back to the oldest lead, and keeps the quarter in another year', async () => {
    const { address } = renderApp('/respons')
    expect(await years()).toEqual(['2026', '2025'])
    await pickYear('2025')
    await arrivesAt(address, '/respons?from=2025-10-01&to=2025-12-31')
    await waitFor(async () => {
      expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3', 'Q4*'])
    })
  })

  it('takes the newest quarter when the same one has not begun in that year', async () => {
    stopClock('2027-01-05T03:00:00Z')
    const { address } = renderApp('/respons')
    await pickYear('2027')
    await arrivesAt(address, '/respons?from=2027-01-01&to=2027-03-31')
    await waitFor(async () => {
      expect(await quarters()).toEqual(['Q1*'])
    })
    await waitFor(() => {
      expect(asked.report.at(-1)).toMatchObject({ from: '2027-01-01', to: '2027-01-05' })
    })
  })

  it('writes the year as a word when there is only one', async () => {
    oldest = '2026-02-01T03:00:00Z'
    renderApp('/respons')
    expect((await control()).getByText('2026')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByLabelText(t('period.year'))).not.toBeInTheDocument()
    })
  })

  it('works without the years of the leads', async () => {
    server.use(http.get(leadsUrl, () => problem(422)))
    const { address } = renderApp('/respons?from=2025-10-01&to=2025-12-31')
    // The year that is shown is always there.
    expect(await years()).toEqual(['2026', '2025'])
    await pickYear('2026')
    await arrivesAt(address, '/respons?from=2026-10-01&to=2026-12-31')
    // Now it is the only one, and the field with the focus is gone.
    await waitFor(() => {
      expect(screen.queryByLabelText(t('period.year'))).not.toBeInTheDocument()
    })
    expect((await control()).getByRole('button', { name: 'Q1' })).toHaveFocus()
  })

  it('is behind one button on phones, which names it', async () => {
    renderApp('/respons')
    await control()
    const button = phoneButton()
    expect(button).toHaveAttribute('aria-expanded', 'false')
    const fields = document.getElementById(button.getAttribute('aria-controls') ?? '')
    expect(fields).toHaveClass('hidden')

    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(fields).not.toHaveClass('hidden')

    // What was clicked is folded away, so the focus goes to the button.
    await click('Q2')
    await waitFor(() => {
      expect(button).toHaveAccessibleName('Periode: Q2 2026')
    })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveFocus()
  })
})

describe('narrowing a quarter', () => {
  it('waits for the button, and the picked quarter brings the whole one back', async () => {
    const { address } = renderApp('/respons')
    await waitFor(() => {
      expect(asked.report).toHaveLength(1)
    })
    const narrow = (await control()).getByRole('button', { name: t('period.narrow') })
    expect(narrow).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(narrow)
    expect(narrow).toHaveAttribute('aria-expanded', 'true')
    const from = screen.getByLabelText(t('filter.from'))
    expect(from).toHaveValue('2026-10-01')
    expect(from).toHaveAttribute('min', '2026-10-01')
    expect(from).toHaveAttribute('max', '2026-12-26')
    fireEvent.change(from, { target: { value: '2026-10-05' } })
    expect(asked.report).toHaveLength(1)

    await dates('2026-10-05', '2026-10-31')
    await arrivesAt(address, '/respons?from=2026-10-05&to=2026-10-31')
    await waitFor(() => {
      expect(asked.report.at(-1)).toMatchObject({ from: '2026-10-05', to: '2026-10-31' })
    })
    // Still in its quarter, and what is shown says which days.
    expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3', 'Q4*'])
    expect(phoneButton().textContent.replace(/\s/g, ' ')).toContain('5–31 Okt 2026')
    expect(screen.getByRole('button', { name: t('filter.clear') })).toBeInTheDocument()

    await click('Q4')
    await arrivesAt(address, '/respons?from=2026-10-01&to=2026-12-31')
    await waitFor(() => {
      expect(screen.queryByLabelText(t('filter.from'))).not.toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
  })

  it.each([
    ['', '2026-10-31', t('period.missing'), t('filter.from')],
    ['2026-10-05', '', t('period.missing'), t('filter.to')],
    ['2026-09-30', '2026-10-31', /^Pilih antara 1\sOkt\s–\s26\sDes\s2026\.$/, t('filter.from')],
    ['2026-10-05', '2026-12-27', /^Pilih antara 1\sOkt\s–\s26\sDes\s2026\.$/, t('filter.to')],
    ['2026-10-31', '2026-10-05', t('filter.toBeforeFrom'), t('filter.to')],
  ])('takes no days outside of it: "%s" to "%s"', async (from, to, message, field) => {
    const { address } = renderApp('/respons')
    await click(t('period.narrow'))
    const form = await dates(from, to)
    const wrong = form.getByLabelText(field)
    expect(wrong).toHaveAccessibleDescription(message)
    expect(wrong).toBeInvalid()
    expect(wrong).toHaveFocus()
    expect(address()).toBe('/respons')
  })

  it('may be a single day', async () => {
    const { address } = renderApp('/prospek')
    await click(t('period.narrow'))
    await dates('2026-12-26', '2026-12-26')
    await arrivesAt(address, '/prospek?from=2026-12-26&to=2026-12-26')
    await waitFor(() => {
      expect(asked.list.at(-1)).toEqual({ from: '2026-12-26', to: '2026-12-26' })
    })
  })

  it('opens with the dates of the address', async () => {
    renderApp('/respons?from=2026-08-03&to=2026-08-09')
    expect(await screen.findByLabelText(t('filter.from'))).toHaveValue('2026-08-03')
    expect(screen.getByLabelText(t('filter.to'))).toHaveValue('2026-08-09')
    expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3*', 'Q4'])
  })
})

describe('addresses from before there were quarters', () => {
  it('show their dates and no quarter when they are across two', async () => {
    renderApp('/respons?from=2026-08-14&to=2026-11-02')
    await waitFor(() => {
      expect(asked.report[0]).toMatchObject({ from: '2026-08-14', to: '2026-11-02' })
    })
    expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3', 'Q4'])
    expect(phoneButton().textContent.replace(/\s/g, ' ')).toContain('14 Agu – 2 Nov 2026')
    expect(
      (await control()).queryByRole('button', { name: t('period.narrow') }),
    ).not.toBeInTheDocument()
  })

  it('may only have an end on the list', async () => {
    renderApp('/prospek?to=2026-01-31')
    await waitFor(() => {
      expect(asked.list).toEqual([{ to: '2026-01-31' }])
    })
    expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3', 'Q4', t('period.all')])
    expect(phoneButton()).toHaveAccessibleName(/Masuk sampai 31 Jan 2026/)
  })

  it('say which quarter is shown instead of dates that cannot be used', async () => {
    stopClock('2027-01-14T03:00:00Z')
    renderApp('/prospek?from=2026-02-30&to=2026-03-31')
    expect(
      await screen.findByText(t('period.unusable', { quarter: 'Q4 2026' })),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(asked.list).toEqual([{ from: '2026-10-01', to: '2026-12-31' }])
    })
  })
})

describe('all time', () => {
  it('is only on the list', async () => {
    const { address } = renderApp('/prospek?stage=won')
    await click(t('period.all'))
    await arrivesAt(address, '/prospek?stage=won&period=all')
    await waitFor(() => {
      expect(asked.list.at(-1)).toEqual({ stage: 'won' })
    })
    expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3', 'Q4', `${t('period.all')}*`])
    expect(phoneButton()).toHaveAccessibleName('Periode: Semua waktu')
    // No quarter, so nothing to narrow.
    expect(
      (await control()).queryByRole('button', { name: t('period.narrow') }),
    ).not.toBeInTheDocument()

    await click('Q3')
    await arrivesAt(address, '/prospek?stage=won&from=2026-07-01&to=2026-09-30')
  })

  it('is ignored by the reports', async () => {
    renderApp('/respons?period=all')
    expect(await quarters()).toEqual(['Q1', 'Q2', 'Q3', 'Q4*'])
    expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
  })
})

describe('the first two weeks of a quarter', () => {
  const link = { name: 'Lihat yang masuk di Q1 2027' }

  it.each([
    ['2027-01-01T03:00:00Z', 1],
    ['2027-01-14T03:00:00Z', 1],
    ['2027-01-15T03:00:00Z', 0],
  ])('link from the list to the new one: %s', async (now, times) => {
    stopClock(now)
    renderApp('/prospek')
    await screen.findByRole('table')
    expect(screen.queryAllByRole('link', link)).toHaveLength(times)
  })

  it('keep the other filters on the way, and do not lose the focus', async () => {
    stopClock('2027-01-03T03:00:00Z')
    const { address } = renderApp('/prospek?stage=new')
    fireEvent.click(await screen.findByRole('link', link))
    await arrivesAt(address, '/prospek?stage=new&from=2027-01-01&to=2027-03-31')
    await waitFor(() => {
      expect(asked.list.at(-1)).toEqual({ stage: 'new', from: '2027-01-01', to: '2027-01-03' })
    })
    expect(screen.queryByRole('link', link)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('link from a report without a lead', async () => {
    stopClock('2027-01-03T03:00:00Z')
    const nothing = { ...responseTimeOf([], [], 0), median_seconds: null, p90_seconds: null }
    server.use(
      http.get(responseTimeUrl, () => HttpResponse.json({ ...reportOf, current: nothing })),
    )
    renderApp('/respons')
    expect(await screen.findByText(t('report.empty'))).toBeInTheDocument()
    expect(screen.getByRole('link', link)).toHaveAttribute(
      'href',
      '/respons?from=2027-01-01&to=2027-03-31',
    )
  })

  it('do not from a report that has leads', async () => {
    stopClock('2027-01-03T03:00:00Z')
    renderApp('/respons')
    await screen.findByText(t('metric.median_seconds_to_contact'), { selector: 'dt' })
    expect(screen.queryByRole('link', link)).not.toBeInTheDocument()
  })
})
