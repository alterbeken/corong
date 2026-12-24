import { fireEvent, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { todayIn } from '../../lib/calendar'
import { t } from '../../lib/i18n'
import { FakeApi, problem } from '../../test/fakeApi'
import { darma, instagram } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { heatmapOf, october } from '../../test/reports'
import { apiUrl, server } from '../../test/server'
import { lastDays } from '../reports/filters'

const timezone = 'Asia/Jakarta'
const url = apiUrl('/api/v1/analytics/heatmap')
const current = heatmapOf([
  [1, 9, 20],
  [2, 9, 8],
  [2, 19, 10],
])
const previous = heatmapOf([[7, 21, 40]], october)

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
const cells = (row: HTMLElement) => [...row.children].map((cell) => cell.textContent)
const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) })

describe('page about arrival times', () => {
  it('names the busiest day and hour, and those of the previous period', async () => {
    renderApp('/waktu')
    expect(await figure(t('timing.busiestDay'))).toBe(
      'Hari paling ramaiSelasarata-rata 4,5 prospek seharisebelumnya Minggu',
    )
    expect(await figure(t('timing.busiestHour'))).toBe(
      'Jam paling ramai09.0073,7% dari semua prospeksebelumnya 21.00',
    )
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk38\u22125,0% memburuk dari 40')
    expect(asked).toEqual([{ ...lastDays(30, todayIn(timezone)), compare: 'previous' }])
  })

  it('writes the number in every cell, with the average of a day below', async () => {
    renderApp('/waktu')
    await figure(t('timing.busiestDay'))
    expect(cells(row('09.00'))).toEqual(['09.00', '20', '8', '0', '0', '0', '0', '0', '28'])
    expect(cells(row(t('timing.perDay')))).toEqual([
      'Rata-rata sehari',
      ...['4', '4,5', '0', '0', '0', '0', '0', ''],
    ])
    expect(screen.getByRole('columnheader', { name: 'Senin' })).toBeInTheDocument()
    expect(screen.getByText(/Tidak semua hari muncul sama banyak/)).toBeInTheDocument()
  })

  it('has the same numbers as a table, next to the previous period', async () => {
    renderApp('/waktu?from=2026-11-01&to=2026-11-30')
    await figure(t('timing.busiestDay'))
    fireEvent.click(screen.getByRole('button', { name: t('chart.asTable') }))
    const table = within(screen.getByRole('table'))
    expect(table.getAllByRole('row')).toHaveLength(27)
    expect(cells(row('09.00'))).toEqual(['09.00', '28', '20', '8', '0', '0', '0', '0', '0', '0'])
    expect(cells(row(t('timing.all')))).toEqual([
      'Semua',
      ...['38', '20', '18', '0', '0', '0', '0', '0', '40'],
    ])
  })

  it('does not count weekdays that are not in the period as quiet', async () => {
    const day = { from: '2026-11-04', to: '2026-11-04' }
    server.use(answer({ timezone, current: heatmapOf([[3, 9, 2]], day) }))
    renderApp('/waktu?from=2026-11-04&to=2026-11-04')
    expect(await figure(t('timing.busiestDay'))).toBe(
      'Hari paling ramai\u2013perlu minimal 30 prospek',
    )
    expect(cells(row('09.00')).slice(0, 5)).toEqual(['09.00', '\u2013', '\u2013', '2', '\u2013'])
  })

  it('says what to do when no leads came in', async () => {
    server.use(answer({ timezone, current: heatmapOf([]), previous }))
    renderApp('/waktu')
    expect(await screen.findByText(t('report.empty'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('chart.asTable') })).toBeDisabled()
    expect(screen.queryByText(t('timing.busiestDay'))).not.toBeInTheDocument()
  })

  it('fails and recovers', async () => {
    server.use(http.get(url, () => problem(422), { once: true }))
    renderApp('/waktu')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    fireEvent.click(screen.getByRole('button', { name: t('action.retry') }))
    expect(await figure(t('metric.leads'))).toContain('38')
  })
})
