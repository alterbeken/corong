import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { todayIn } from '../../lib/calendar'
import { t } from '../../lib/i18n'
import { FakeApi, owner, problem } from '../../test/fakeApi'
import { darma, instagram } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { cohort, november, october } from '../../test/reports'
import { apiUrl, server } from '../../test/server'
import { lastDays } from '../reports/filters'

const timezone = 'Asia/Jakarta'
const url = apiUrl('/api/v1/analytics/cohorts')
const current = {
  ...november,
  cohorts: [
    cohort('2026-11-01', '2026-11-01', 10, [0, 1, 2]),
    cohort('2026-11-02', '2026-11-08', 40, [4, 6, 7], 2),
    cohort('2026-11-09', '2026-11-15', 0, [0, 0, 0]),
    cohort('2026-11-23', '2026-11-29', 30, [3, 3, 3], 0),
  ],
}
const previous = { ...october, cohorts: [cohort('2026-10-05', '2026-10-11', 50, [10, 10, 10])] }

let asked: Record<string, string>[]
const answer = (body: object) =>
  http.get(url, ({ request }) => {
    asked.push(Object.fromEntries(new URL(request.url).searchParams))
    return HttpResponse.json(body)
  })

beforeEach(() => {
  localStorage.clear()
  asked = []
  const fake = new FakeApi()
  fake.signedInBefore()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [instagram] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [darma] })),
    answer({ timezone, current, previous }),
  )
})

const figure = async (label: string) => {
  const term = await screen.findByText(label, { selector: 'dt' })
  return term.parentElement?.textContent
}
const rows = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.children].map((cell) => cell.textContent))

describe('cohort page', () => {
  it('leaves young weeks empty, with the day they are filled in', async () => {
    renderApp('/kohort')
    await figure('Menang dalam 7 hari')
    expect(rows()).toEqual([
      ['1 Nov 10 prospek', '0,0%', '10,0%', '20,0%'],
      ['2\u20138 Nov 40 prospek', '10,0%', '15,0%', 'mulai 9 Des'],
      ['9\u201315 Nov 0 prospek', '\u2013', '\u2013', '\u2013'],
      ['23\u201329 Nov 30 prospek', 'mulai 7 Des', 'mulai 14 Des', 'mulai 30 Des'],
    ])
    expect(asked).toEqual([{ ...lastDays(90, todayIn(timezone)), compare: 'previous' }])
  })

  it('works all three out from the weeks that are old enough for 30 days', async () => {
    renderApp('/kohort')
    // Only the first week. The 4 of 40 of the second one had 7 days, but not 30.
    expect(await figure('Menang dalam 7 hari')).toBe(
      'Menang dalam 7 hari0,0%0 menang\u221220,0 poin memburuk dari 20,0%',
    )
    expect(await figure('Menang dalam 14 hari')).toContain('14 hari10,0%1 menang')
    expect(await figure('Menang dalam 30 hari')).toBe(
      'Menang dalam 30 hari20,0%2 menangsama seperti sebelumnya',
    )
    expect(
      screen.getAllByText(
        /dari 10 prospek yang sama, dari 1 minggu masuk yang sudah lewat 30 hari/,
      ),
    ).toHaveLength(1)
    expect(screen.queryByText(/Pilih 90 hari/)).not.toBeInTheDocument()
  })

  it('does not compare with a previous period without all three figures', async () => {
    const before = [cohort('2026-10-26', '2026-10-31', 50, [10, 10, 10], 2)]
    server.use(answer({ timezone, current, previous: { ...october, cohorts: before } }))
    renderApp('/kohort')
    expect(await figure('Menang dalam 7 hari')).toBe(
      'Menang dalam 7 hari0,0%0 menangbelum bisa dibandingkan',
    )
    expect(await figure('Menang dalam 30 hari')).toContain('belum bisa dibandingkan')
  })

  it('says how to see a column that is empty for every week', async () => {
    const young = [cohort('2026-11-23', '2026-11-29', 30, [3, 3, 3], 1)]
    server.use(answer({ timezone, current: { ...november, cohorts: young }, previous }))
    const { from, to } = lastDays(30, todayIn(timezone))
    renderApp(`/kohort?from=${from}&to=${to}`)
    expect(await figure('Menang dalam 30 hari')).toBe(
      'Menang dalam 30 hari\u2013belum ada prospek dari minggu yang sudah lewat 30 hari',
    )
    expect(screen.getByText(/Pilih 90 hari/)).toBeInTheDocument()
  })

  it('does not call a week young because it had no leads', async () => {
    // The first week is over 30 days old on 30 November, but only the last has leads.
    const weeks = [
      cohort('2026-10-05', '2026-10-11', 0, [0, 0, 0]),
      cohort('2026-11-23', '2026-11-29', 30, [3, 3, 3], 0),
    ]
    server.use(
      answer({ timezone, current: { from: '2026-10-05', to: '2026-11-30', cohorts: weeks } }),
    )
    renderApp('/kohort?from=2026-10-05&to=2026-11-30')
    const text = await figure('Menang dalam 30 hari')
    expect(text).toMatch(/^Menang dalam 30 hari\u2013/)
    expect(text).toContain('belum ada prospek dari minggu yang sudah lewat 30 hari')
  })

  it('leaves young weeks empty in the table too', async () => {
    renderApp('/kohort')
    await figure('Menang dalam 7 hari')
    fireEvent.click(screen.getByRole('button', { name: t('chart.asTable') }))
    expect(rows()[1]).toEqual([...['2\u20138 Nov', '40', '4 (10,0%)', '6 (15,0%)', 'mulai 9 Des']])
  })

  it('writes the year when the period has two', async () => {
    const weeks = [cohort('2025-12-29', '2026-01-04', 10, [1, 1, 1])]
    server.use(
      answer({ timezone, current: { from: '2025-12-29', to: '2026-01-04', cohorts: weeks } }),
    )
    renderApp('/kohort')
    await figure('Menang dalam 7 hari')
    expect(rows()[0]?.[0]).toMatch(/^29 Des 2025.+4 Jan 2026 10 prospek$/)
  })

  it('says what to do when no leads came in', async () => {
    const nothing = [cohort('2026-11-02', '2026-11-08', 0, [0, 0, 0])]
    server.use(answer({ timezone, current: { ...november, cohorts: nothing }, previous }))
    renderApp('/kohort')
    expect(await screen.findByText(t('report.empty'))).toBeInTheDocument()
    expect(screen.queryByText('Menang dalam 7 hari')).not.toBeInTheDocument()
  })

  it('asks for the last 90 days of the organization, not of Jakarta', async () => {
    // 1 December in Jayapura, still 30 November in Jakarta.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-30T16:00:00Z') })
    try {
      const fake = new FakeApi()
      fake.signedInBefore({
        ...owner,
        organization: { ...owner.organization, timezone: 'Asia/Jayapura' },
      })
      server.use(...fake.handlers)
      renderApp('/kohort')
      await waitFor(() => {
        expect(asked).toEqual([{ from: '2026-09-03', to: '2026-12-01', compare: 'previous' }])
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not suggest 90 days to someone who has picked them', async () => {
    const { from, to } = lastDays(90, todayIn(timezone))
    server.use(
      answer({
        timezone,
        current: { from, to, cohorts: [cohort(to, to, 30, [3, 3, 3], 0)] },
      }),
    )
    renderApp(`/kohort?from=${from}&to=${to}`)
    await figure('Menang dalam 7 hari')
    expect(screen.queryByText(/Pilih 90 hari/)).not.toBeInTheDocument()
  })

  it('fails and recovers', async () => {
    server.use(http.get(url, () => problem(422), { once: true }))
    renderApp('/kohort')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    fireEvent.click(screen.getByRole('button', { name: t('action.retry') }))
    expect(await figure(t('metric.leads'))).toContain('80')
  })
})
