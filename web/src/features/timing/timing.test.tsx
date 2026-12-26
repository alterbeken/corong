import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { delay, http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { t } from '../../lib/i18n'
import { stopClock } from '../../test/clock'
import { FakeApi, owner, problem } from '../../test/fakeApi'
import { darma, instagram } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { heatmapOf, october, responseTimeBefore, responseTimeNow } from '../../test/reports'
import { apiUrl, server } from '../../test/server'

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
  stopClock()
  localStorage.clear()
  asked = []
  const fake = new FakeApi()
  fake.signedInBefore()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [instagram] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [darma] })),
    // The other half of the page.
    http.get(apiUrl('/api/v1/analytics/response-time'), () =>
      HttpResponse.json({ timezone, current: responseTimeNow, previous: responseTimeBefore }),
    ),
    answer({ timezone, current, previous }),
  )
})

// Of the page this is only the block about when leads come in.
const block = async () => within(await screen.findByRole('region', { name: t('timing.title') }))
const chart = async () => within(await screen.findByRole('region', { name: t('timing.caption') }))
const figure = async (label: string) => {
  const term = await (await block()).findByText(label, { selector: 'dt' })
  return term.parentElement?.textContent
}
const cells = (row: HTMLElement) => [...row.children].map((cell) => cell.textContent)
const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) })

describe('when leads come in', () => {
  it('names the busiest day and hour, and those of the previous period', async () => {
    renderApp('/respons')
    expect(await figure(t('timing.busiestDay'))).toBe(
      'Hari paling ramaiSelasarata-rata 4,5 prospek seharisebelumnya Minggu',
    )
    expect(await figure(t('timing.fullestPart'))).toBe(
      'Paling banyak masukPagi00.00\u201310.59, 73,7% dari semua prospeksebelumnya Malam',
    )
    expect(await figure(t('timing.busiestHour'))).toBe(
      'Jam paling ramai09.0073,7% dari semua prospeksebelumnya 21.00',
    )
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk38\u22125,0% dari 40')
    expect(asked).toEqual([{ from: '2026-10-01', to: '2026-12-26', compare: 'previous' }])
  })

  it('writes the number in every cell, with the average of a day below', async () => {
    renderApp('/respons')
    await figure(t('timing.busiestDay'))
    expect(cells(row('Pagi'))).toEqual([
      'Pagi 00.00\u201310.59',
      ...['20', '8', '0', '0', '0', '0', '0', '28'],
    ])
    expect(cells(row('Malam'))).toEqual([
      'Malam 18.00\u201323.59',
      ...['0', '10', '0', '0', '0', '0', '0', '10'],
    ])
    expect(screen.getAllByRole('row')).toHaveLength(7)
    expect(cells(row(t('timing.perDay')))).toEqual([
      'Rata-rata sehari',
      ...['4,0', '4,5', '0,0', '0,0', '0,0', '0,0', '0,0', ''],
    ])
    expect(screen.getByRole('columnheader', { name: 'Senin' })).toBeInTheDocument()
    expect(screen.getByText(/Tidak semua hari muncul sama banyak/)).toBeInTheDocument()
  })

  it('has the same numbers as a table, next to the previous period', async () => {
    renderApp('/respons?from=2026-11-01&to=2026-11-30')
    await figure(t('timing.busiestDay'))
    fireEvent.click((await chart()).getByRole('button', { name: t('chart.asTable') }))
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
    renderApp('/respons?from=2026-11-04&to=2026-11-04')
    expect(await figure(t('timing.busiestDay'))).toBe(
      'Hari paling ramai\u2013perlu minimal 30 prospek',
    )
    expect(cells(row('Pagi')).slice(1, 5)).toEqual(['\u2013', '\u2013', '2', '\u2013'])
  })

  it('leaves the hours of today that are still to come open', async () => {
    // Wednesday 4 November, 10.30 in Jakarta.
    stopClock('2026-11-04T03:30:00Z')
    const period = { from: '2026-10-29', to: '2026-11-04' }
    server.use(
      answer({
        timezone,
        current: heatmapOf(
          [
            [3, 9, 5],
            [4, 9, 30],
          ],
          period,
        ),
      }),
    )
    renderApp('/respons?from=2026-10-29&to=2026-11-04')
    expect(await figure(t('timing.busiestDay'))).toContain('Kamisrata-rata 30,0 prospek')
    expect(cells(row('Pagi')).slice(3, 5)).toEqual(['5', '30'])
    expect(cells(row('Siang')).slice(3, 5)).toEqual(['\u2013', '0'])
    expect(cells(row(t('timing.perDay'))).slice(3, 5)).toEqual(['\u2013', '30,0'])
    expect(screen.getByText(/Hari ini belum selesai/)).toBeInTheDocument()
    fireEvent.click((await chart()).getByRole('button', { name: t('chart.asTable') }))
    expect(cells(row('10.00')).slice(4, 6)).toEqual(['0', '0'])
    expect(cells(row('11.00')).slice(4, 6)).toEqual(['\u2013', '0'])
  })

  it.each([
    ['only today', '2026-11-04'],
    ['a quiet day and today', '2026-11-03'],
  ])('names no busiest day before a full day had leads: %s', async (_, from) => {
    stopClock('2026-11-04T03:30:00Z')
    const period = { from, to: '2026-11-04' }
    server.use(answer({ timezone, current: heatmapOf([[3, 9, 40]], period) }))
    renderApp(`/respons?from=${from}&to=2026-11-04`)
    expect(await figure(t('timing.busiestDay'))).toBe(
      'Hari paling ramai\u2013belum cukup hari yang lengkap di periode ini',
    )
    expect(await figure(t('timing.busiestHour'))).toContain('09.00')
  })

  it('names both days when their averages are equal', async () => {
    // 20 on five Mondays, 16 on four Tuesdays.
    const tie = heatmapOf([
      [1, 9, 20],
      [2, 14, 16],
    ])
    server.use(answer({ timezone, current: tie, previous }))
    renderApp('/respons')
    expect(await figure(t('timing.busiestDay'))).toBe(
      'Hari paling ramaiSenin dan Selasarata-rata 4,0 prospek seharisebelumnya Minggu',
    )
  })

  it('counts the hours and days instead of naming more than three', async () => {
    // Two leads in each of 20 hours, five hours on each of four days that are there four times.
    const even = Array.from({ length: 20 }, (_, hour): [number, number, number] => [
      2 + (hour % 4),
      hour,
      2,
    ])
    server.use(answer({ timezone, current: heatmapOf(even), previous: heatmapOf(even, october) }))
    renderApp('/respons')
    expect(await figure(t('timing.busiestHour'))).toBe(
      'Jam paling ramaiBeberapa jam20 jam sama ramainya, masing-masing 5,0% dari semua prospeksebelumnya beberapa jam',
    )
    expect(await figure(t('timing.busiestDay'))).toContain(
      'Beberapa hari4 hari sama ramainya, rata-rata 2,5 prospek sehari',
    )
  })

  it('still names three hours', async () => {
    const three = heatmapOf([
      [1, 9, 20],
      [2, 10, 20],
      [3, 11, 20],
    ])
    server.use(answer({ timezone, current: three, previous }))
    renderApp('/respons')
    expect(await figure(t('timing.busiestHour'))).toContain('09.00, 10.00, dan 11.00')
  })

  it('has a key without empty steps for a single lead', async () => {
    server.use(
      answer({ timezone, current: heatmapOf([[7, 23, 1]]), previous: heatmapOf([], october) }),
    )
    renderApp('/respons')
    expect(await figure(t('metric.leads'))).toBe('Prospek masuk1sebelumnya 0')
    const key = within(screen.getByRole('list', { name: t('timing.key') }))
    expect(key.getAllByRole('listitem').map((step) => step.textContent)).toEqual(['0', '1'])
    // One lead on four or five Sundays.
    expect(cells(row('Malam')).slice(1)).toEqual(['0', '0', '0', '0', '0', '0', '1', '1'])
  })

  it('says what to do when no leads came in', async () => {
    server.use(answer({ timezone, current: heatmapOf([]), previous }))
    renderApp('/respons')
    expect(await screen.findByText(t('report.empty'))).toBeInTheDocument()
    expect((await chart()).getByRole('button', { name: t('chart.asTable') })).toBeDisabled()
    expect(screen.queryByText(t('timing.busiestDay'))).not.toBeInTheDocument()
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
    renderApp('/respons')
    await waitFor(() => {
      expect(asked).toEqual([{ from: '2026-10-01', to: '2026-12-01', compare: 'previous' }])
    })
  })

  it('fails and recovers', async () => {
    server.use(http.get(url, () => problem(422), { once: true }))
    renderApp('/respons')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    expect(screen.queryByText(t('report.loaded'))).not.toBeInTheDocument()
    // A real answer takes a moment. One that is there before the page has shown
    // that it is loading leaves nothing to announce.
    server.use(http.get(url, () => delay(50)))
    fireEvent.click(screen.getByRole('button', { name: t('action.retry') }))
    expect(await figure(t('metric.leads'))).toContain('38')
    expect(await screen.findByText(t('report.loaded'))).toHaveRole('status')
  })
})
