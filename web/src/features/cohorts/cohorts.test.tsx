import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { t } from '../../lib/i18n'
import { stopClock } from '../../test/clock'
import { FakeApi, owner, problem } from '../../test/fakeApi'
import { darma, instagram } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { cohort, november, october, reportOf } from '../../test/reports'
import { apiUrl, server } from '../../test/server'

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
  stopClock()
  localStorage.clear()
  asked = []
  const fake = new FakeApi()
  fake.signedInBefore()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [instagram] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [darma] })),
    answer({ ...reportOf, current, previous }),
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
    expect(asked).toEqual([{ from: '2026-10-01', to: '2026-12-26', compare: 'previous' }])
  })

  it('works all three out from the weeks that are old enough for 30 days', async () => {
    renderApp('/kohort')
    // Only the first week. The 4 of 40 of the second one had 7 days, but not 30.
    expect(await figure('Menang dalam 7 hari')).toBe(
      'Menang dalam 7 hari0,0%0 dari 10\u221220,0 poin memburuk dari 20,0%',
    )
    expect(await figure('Menang dalam 14 hari')).toContain('14 hari10,0%1 dari 10')
    expect(await figure('Menang dalam 30 hari')).toBe(
      'Menang dalam 30 hari20,0%2 dari 10sama seperti sebelumnya',
    )
    fireEvent.click(screen.getByRole('button', { name: t('notes.open') }))
    expect(
      screen.getByText(
        /dari 10 prospek yang sama, dari minggu yang sudah lewat 30 hari \(1 minggu\)/,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(/^6 Jul – 30 Sep 2026/)).toBeInTheDocument()
  })

  it('has three figures and one sentence, and no word about comparing', async () => {
    renderApp('/kohort')
    await figure('Menang dalam 7 hari')
    expect(screen.queryByText(t('metric.leads'), { selector: 'dt' })).not.toBeInTheDocument()
    expect(screen.getAllByText(t('cohorts.young'))).toHaveLength(1)
    expect(document.body).not.toHaveTextContent(/belum bisa dibandingkan/i)
  })

  it('does not speak of empty weeks when there are none', async () => {
    const old = [cohort('2026-07-01', '2026-07-05', 10, [0, 1, 2])]
    server.use(answer({ ...reportOf, current: { ...november, cohorts: old } }))
    renderApp('/kohort?from=2026-07-01&to=2026-09-30')
    await figure('Menang dalam 7 hari')
    expect(screen.queryByText(t('cohorts.young'))).not.toBeInTheDocument()
  })

  it('does not compare with a previous period without all three figures', async () => {
    const before = [cohort('2026-10-26', '2026-10-31', 50, [10, 10, 10], 2)]
    server.use(answer({ ...reportOf, current, previous: { ...october, cohorts: before } }))
    renderApp('/kohort')
    expect(await figure('Menang dalam 7 hari')).toBe('Menang dalam 7 hari0,0%0 dari 10')
    expect(await figure('Menang dalam 30 hari')).toBe('Menang dalam 30 hari20,0%2 dari 10')
    fireEvent.click(screen.getByRole('button', { name: t('notes.open') }))
    expect(screen.queryByText(t('notes.before'))).not.toBeInTheDocument()
  })

  it('does not compare with a previous period that was only partly recorded', async () => {
    // Its weeks are old enough, but the first lead came in four days after it began.
    server.use(answer({ ...reportOf, first_lead_at: '2026-10-06T03:00:00Z', current, previous }))
    renderApp('/kohort')
    expect(await figure('Menang dalam 7 hari')).toBe('Menang dalam 7 hari0,0%0 dari 10')
    expect(await figure('Menang dalam 30 hari')).toBe('Menang dalam 30 hari20,0%2 dari 10')
    fireEvent.click(screen.getByRole('button', { name: t('notes.open') }))
    expect(screen.queryByText(t('notes.before'))).not.toBeInTheDocument()
  })

  it('has no figure while every week is too young for it', async () => {
    const young = [cohort('2026-11-23', '2026-11-29', 30, [3, 3, 3], 1)]
    server.use(answer({ ...reportOf, current: { ...november, cohorts: young }, previous }))
    renderApp('/kohort?from=2026-11-23&to=2026-12-26')
    expect(await figure('Menang dalam 30 hari')).toBe('Menang dalam 30 hari\u2013')
  })

  it('does not call a week young because it had no leads', async () => {
    // The first week is over 30 days old on 30 November, but only the last has leads.
    const weeks = [
      cohort('2026-10-05', '2026-10-11', 0, [0, 0, 0]),
      cohort('2026-11-23', '2026-11-29', 30, [3, 3, 3], 0),
    ]
    server.use(
      answer({ ...reportOf, current: { from: '2026-10-05', to: '2026-11-30', cohorts: weeks } }),
    )
    renderApp('/kohort?from=2026-10-05&to=2026-11-30')
    expect(await figure('Menang dalam 30 hari')).toBe('Menang dalam 30 hari\u2013')
    expect(rows()[0]?.slice(1)).toEqual(['\u2013', '\u2013', '\u2013'])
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
      answer({ ...reportOf, current: { from: '2025-12-29', to: '2026-01-04', cohorts: weeks } }),
    )
    renderApp('/kohort')
    await figure('Menang dalam 7 hari')
    expect(rows()[0]?.[0]).toMatch(/^29 Des 2025.+4 Jan 2026 10 prospek$/)
  })

  it('says what to do when no leads came in', async () => {
    const nothing = [cohort('2026-11-02', '2026-11-08', 0, [0, 0, 0])]
    server.use(answer({ ...reportOf, current: { ...november, cohorts: nothing }, previous }))
    renderApp('/kohort')
    expect(await screen.findByText(t('report.empty'))).toBeInTheDocument()
    expect(screen.queryByText('Menang dalam 7 hari')).not.toBeInTheDocument()
  })

  it('goes by the day it is for the organization', async () => {
    // 1 December in Jayapura, still 30 November in Jakarta.
    stopClock('2026-11-30T16:00:00Z')
    const fake = new FakeApi()
    fake.signedInBefore({
      ...owner,
      organization: { ...owner.organization, timezone: 'Asia/Jayapura' },
    })
    server.use(...fake.handlers)
    renderApp('/kohort')
    await waitFor(() => {
      expect(asked).toEqual([{ from: '2026-10-01', to: '2026-12-01', compare: 'previous' }])
    })
  })

  it('leads back to the overview, with the same filters', async () => {
    const search = `?from=2026-07-01&to=2026-09-30&source_id=${instagram.id}`
    renderApp(`/kohort${search}`)
    expect(await screen.findByRole('link', { name: t('cohorts.back') })).toHaveAttribute(
      'href',
      `/${search}`,
    )
  })

  it('fails and recovers', async () => {
    server.use(http.get(url, () => problem(422), { once: true }))
    renderApp('/kohort')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    fireEvent.click(screen.getByRole('button', { name: t('action.retry') }))
    expect(await figure('Menang dalam 7 hari')).toContain('0 dari')
  })
})
