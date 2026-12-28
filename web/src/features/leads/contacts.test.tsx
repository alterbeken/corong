import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { components } from '../../lib/api/schema.gen'
import { t } from '../../lib/i18n'
import { stopClock } from '../../test/clock'
import { FakeApi, owner, password, problem } from '../../test/fakeApi'
import { darma, instagram, rizal, rizalDetail, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'

type Schemas = components['schemas']

let fake: FakeApi
let asked: string[]
let sent: { method: string; path: string; body: unknown }[]

const leadsUrl = apiUrl('/api/v1/leads')
const contactUrl = `${leadsUrl}/to-contact`
const viewer = { ...owner, role: 'viewer' as const }

// It is 26 December 2026, see test/clock.ts.
const lead = (n: number, name: string, fields: Partial<Schemas['Lead']>): Schemas['Lead'] => ({
  ...rizal,
  id: `0197a1c0-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`,
  contact_name: name,
  ...fields,
})
const late = lead(1, 'Dewi Lubis', { stage: 'qualified', follow_up_on: '2026-12-22' })
const fresh = lead(2, 'Agus Halim', {
  stage: 'new',
  first_contacted_at: null,
  stage_since: '2026-12-25T01:00:00Z',
  created_at: '2026-12-25T01:00:00Z',
})
const offered = lead(3, 'Maya Siregar', { stage: 'proposal' })
const page: Schemas['ContactPage'] = {
  items: [
    { group: 'due', last_activity_at: null, lead: late },
    { group: 'new', last_activity_at: null, lead: fresh },
    { group: 'quiet', last_activity_at: '2026-12-13T16:59:00Z', lead: offered },
  ],
  next_cursor: null,
}
const some = { due: 1, new: 1, quiet: 1, new_over_30: 26, quiet_over_30: 41, any_leads: true }

// A second press right after the first counts as half of a double click.
const afterDoubleClick = () => new Promise((resolve) => setTimeout(resolve, 650))

const answerContacts = (items: Schemas['ContactPage'], counts: Schemas['ContactCounts']) => [
  http.get(contactUrl, ({ request }) => {
    asked.push(new URL(request.url).search)
    return HttpResponse.json(items)
  }),
  http.get(`${contactUrl}/counts`, () => HttpResponse.json(counts)),
]

const detailOf = (
  one: Schemas['Lead'],
  ...more: Schemas['LeadEvent'][]
): Schemas['LeadDetail'] => ({
  ...rizalDetail,
  lead: one,
  events: [...rizalDetail.events, ...more],
})
const eventTo = (id: number, stage: Schemas['Stage']): Schemas['LeadEvent'] => ({
  id,
  stage_from: 'new',
  stage_to: stage,
  occurred_at: '2026-12-26T03:00:00Z',
  actor_kind: 'user',
  actor_name: 'Sari Wulandari',
  value_idr: null,
})

const record = async (request: Request) => {
  const text = await request.text()
  sent.push({
    method: request.method,
    path: new URL(request.url).pathname.replace(/^.*\/leads\//, ''),
    body: text === '' ? undefined : (JSON.parse(text) as unknown),
  })
}

// Every change of one lead answers with this.
const answerChanges = (one: Schemas['Lead'], ...answers: Schemas['LeadDetail'][]) =>
  http.all(`${leadsUrl}/${one.id}/*`, async ({ request }) => {
    await record(request)
    return HttpResponse.json(answers[Math.min(sent.length, answers.length) - 1])
  })

beforeEach(() => {
  stopClock()
  localStorage.clear()
  asked = []
  sent = []
  fake = new FakeApi()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [instagram, whatsapp] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [darma] })),
    http.get(leadsUrl, () => HttpResponse.json({ items: [rizal], next_cursor: null })),
    http.get(`${leadsUrl}/${rizal.id}`, () => HttpResponse.json(rizalDetail)),
    ...answerContacts(page, some),
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const row = (name: string) => {
  const found = screen.getByRole('rowheader', { name }).closest('tr')
  if (found === null) throw new Error(`no row for ${name}`)
  return within(found)
}

describe('whom to contact', () => {
  const open = async (path = '/prospek?contact=due') => {
    const app = renderApp(path)
    await screen.findByRole('heading', { name: `${t('contact.due')} (1)` })
    return app
  }

  it('has the groups with their numbers, and says how long each lead has waited', async () => {
    fake.signedInBefore()
    await open()
    expect(screen.getAllByRole('heading', { level: 2 }).map((one) => one.textContent)).toEqual([
      'Janji follow-up (1)',
      'Belum dihubungi (1)',
      'Didiamkan (1)',
    ])
    expect(row('Dewi Lubis').getByText('terlambat 4 hari')).toBeInTheDocument()
    expect(row('Agus Halim').getByText(/^menunggu /)).toBeInTheDocument()
    // 13 December in Jakarta, one minute before midnight.
    expect(row('Maya Siregar').getByText('didiamkan 13 hari')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '26 belum dihubungi' })).toHaveAttribute(
      'href',
      '/prospek?contact=new_over_30',
    )
    expect(screen.getByRole('link', { name: '41 didiamkan' })).toHaveAttribute(
      'href',
      '/prospek?contact=quiet_over_30',
    )
  })

  it('takes the source and the partner along, and nothing else', async () => {
    fake.signedInBefore()
    await open(`/prospek?contact=due&source_id=${instagram.id}&stage=won&from=2026-01-01&q=dewi`)
    expect(asked).toEqual([`?source_id=${instagram.id}`])
    expect(screen.getByRole('link', { name: '41 didiamkan' })).toHaveAttribute(
      'href',
      `/prospek?contact=quiet_over_30&source_id=${instagram.id}`,
    )
    const views = within(screen.getByRole('navigation', { name: t('leads.views') }))
    expect(views.getByRole('link', { name: t('leads.viewAll') })).toHaveAttribute(
      'href',
      `/prospek?source_id=${instagram.id}`,
    )
    expect(views.getByRole('link', { name: t('contact.title') })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('keeps the row of a lead that was moved, with the way back', async () => {
    fake.signedInBefore()
    const moved = { ...fresh, stage: 'contacted' as const }
    server.use(answerChanges(fresh, detailOf(moved, eventTo(9, 'contacted')), detailOf(fresh)))
    await open()
    const next = row('Agus Halim').getByRole('button', { name: /^Tandai dihubungi/ })
    next.focus()
    fireEvent.click(next)

    const done = await row('Agus Halim').findByText(
      'Dipindahkan ke Dihubungi, dicatat pukul 10.00.',
    )
    expect(done).toHaveFocus()
    expect(asked).toHaveLength(1)
    const cells = () => row('Agus Halim').getAllByRole('cell')
    expect(cells()[0]).toHaveTextContent(/^Dihubungi$/)
    expect(cells()[1]).toHaveTextContent(/^baru saja$/)
    await afterDoubleClick()
    fireEvent.click(row('Agus Halim').getByRole('button', { name: /^Batalkan/ }))
    const back = await row('Agus Halim').findByRole('button', { name: /^Tandai dihubungi/ })
    await waitFor(() => {
      expect(back).toHaveFocus()
    })
    expect(row('Agus Halim').getByText('Dikembalikan ke Baru.')).toBeInTheDocument()
    expect(cells()[0]).toHaveTextContent(/^Baru$/)
    expect(cells()[1]).toHaveTextContent(/^menunggu/)
    expect(sent.map(({ method, path, body }) => [method, path, body])).toEqual([
      ['POST', `${fresh.id}/events`, { stage: 'contacted' }],
      ['DELETE', `${fresh.id}/events/9`, undefined],
    ])
  })

  it('does not take a move back with the second half of a double click', async () => {
    fake.signedInBefore()
    const moved = { ...fresh, stage: 'contacted' as const }
    server.use(answerChanges(fresh, detailOf(moved, eventTo(9, 'contacted')), detailOf(fresh)))
    await open()
    fireEvent.click(row('Agus Halim').getByRole('button', { name: /^Tandai dihubungi/ }))
    const undo = await row('Agus Halim').findByRole('button', { name: /^Batalkan/ })
    fireEvent.click(undo)
    await afterDoubleClick()
    expect(undo).toBeInTheDocument()
    expect(sent.map(({ method }) => method)).toEqual(['POST'])
  })

  it('stays as it is when somebody comes back from the chat, until the next day', async () => {
    fake.signedInBefore()
    const moved = { ...fresh, stage: 'contacted' as const }
    server.use(answerChanges(fresh, detailOf(moved, eventTo(9, 'contacted'))))
    await open()
    fireEvent.click(row('Agus Halim').getByRole('button', { name: /^Tandai dihubungi/ }))
    await row('Agus Halim').findByRole('button', { name: /^Batalkan/ })
    const comeBack = () => window.dispatchEvent(new Event('visibilitychange'))
    comeBack()
    await afterDoubleClick()
    expect(asked).toHaveLength(1)

    // The same leads, but now the words are about another day.
    expect(row('Dewi Lubis').getByText('terlambat 4 hari')).toBeInTheDocument()
    vi.setSystemTime(new Date('2026-12-26T17:05:00Z'))
    comeBack()
    expect(await row('Dewi Lubis').findByText('terlambat 5 hari')).toBeInTheDocument()
    expect(asked).toHaveLength(2)
  })

  it('does not lose a moved row to an answer that was on its way', async () => {
    fake.signedInBefore()
    const moved = { ...fresh, stage: 'contacted' as const }
    server.use(answerChanges(fresh, detailOf(moved, eventTo(9, 'contacted'))))
    await open()
    let answer: () => void = vi.fn()
    const late = new Promise<void>((resolve) => {
      answer = resolve
    })
    let reloads = 0
    server.use(
      http.get(contactUrl, async () => {
        reloads++
        await late
        return HttpResponse.json({ ...page, items: page.items.filter((one) => one.lead !== fresh) })
      }),
    )
    vi.setSystemTime(new Date('2026-12-26T03:01:00Z'))
    window.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => {
      expect(reloads).toBe(1)
    })
    fireEvent.click(row('Agus Halim').getByRole('button', { name: /^Tandai dihubungi/ }))
    await row('Agus Halim').findByRole('button', { name: /^Batalkan/ })
    answer()
    await afterDoubleClick()
    expect(row('Agus Halim').getByRole('button', { name: /^Batalkan/ })).toBeInTheDocument()
  })

  it('keeps the way back of one row when another lead was moved by somebody else', async () => {
    fake.signedInBefore()
    const moved = { ...fresh, stage: 'contacted' as const }
    server.use(
      http.post(`${leadsUrl}/${late.id}/events`, () => problem(409)),
      answerChanges(fresh, detailOf(moved, eventTo(9, 'contacted'))),
    )
    await open()
    fireEvent.click(row('Agus Halim').getByRole('button', { name: /^Tandai dihubungi/ }))
    await row('Agus Halim').findByRole('button', { name: /^Batalkan/ })
    // Somewhere else, so not the second half of a double click.
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Tandai penawaran/ }), {
      clientY: 200,
    })
    expect(await row('Dewi Lubis').findByText(t('lead.moveConflict'))).toBeInTheDocument()
    expect(row('Agus Halim').getByRole('button', { name: /^Batalkan/ })).toBeInTheDocument()
    expect(asked).toHaveLength(1)
  })

  it('says how many there are in each group if they do not fit on one page', async () => {
    fake.signedInBefore()
    server.use(
      ...answerContacts(
        { ...page, next_cursor: 'more' },
        { ...some, due: 1086, new: 39, quiet: 0 },
      ),
    )
    renderApp('/prospek?contact=due')
    expect(
      await screen.findByText(
        'Semuanya 1.125 prospek: 1.086 janji follow-up dan 39 belum dihubungi.',
      ),
    ).toBeInTheDocument()
  })

  it('says that a promise was kept', async () => {
    fake.signedInBefore()
    const moved = { ...late, stage: 'proposal' as const, follow_up_on: null }
    server.use(answerChanges(late, detailOf(moved, eventTo(9, 'proposal'))))
    await open()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Tandai penawaran/ }))
    expect(
      await screen.findByText(
        'Dipindahkan ke Penawaran, dicatat pukul 10.00. Janji follow-up 22 Des dianggap selesai.',
      ),
    ).toBeInTheDocument()
  })

  it('opens the form for a win, because it has a value', async () => {
    fake.signedInBefore()
    server.use(http.get(`${leadsUrl}/${offered.id}`, () => HttpResponse.json(detailOf(offered))))
    await open()
    fireEvent.click(row('Maya Siregar').getByRole('link', { name: /^Tandai menang/ }))
    await heading('Maya Siregar')
    expect(await screen.findByLabelText(t('lead.moveTo'))).toHaveValue('won')
    expect(screen.getByLabelText(t('lead.finalValue'))).toHaveValue('11.830.000')
    expect(sent).toEqual([])
  })

  it('counts the days on the clock of the organization', async () => {
    fake.signedInBefore({
      ...owner,
      organization: { ...owner.organization, timezone: 'America/New_York' },
    })
    // There it is still 25 December, 22:00.
    const quiet = { ...page.items[2], last_activity_at: '2026-12-13T04:59:00Z' }
    const today = { ...late, id: rizal.id, contact_name: 'Hari Ini', follow_up_on: '2026-12-25' }
    server.use(
      ...answerContacts(
        {
          items: [
            { group: 'due', last_activity_at: null, lead: late },
            { group: 'due', last_activity_at: null, lead: today },
            { ...quiet, group: 'quiet', lead: offered },
          ],
          next_cursor: null,
        },
        some,
      ),
    )
    await open()
    expect(row('Dewi Lubis').getByText('terlambat 3 hari')).toBeInTheDocument()
    expect(row('Hari Ini').getByText('hari ini')).toBeInTheDocument()
    expect(row('Maya Siregar').getByText('didiamkan 13 hari')).toBeInTheDocument()
  })

  it('takes back the second move of a row, not the first', async () => {
    fake.signedInBefore()
    const moved = { ...fresh, stage: 'contacted' as const }
    const answers = [
      detailOf(moved, eventTo(9, 'contacted')),
      detailOf(fresh),
      detailOf(moved, eventTo(10, 'contacted')),
      detailOf(fresh),
    ]
    server.use(answerChanges(fresh, ...answers))
    await open()
    for (const round of [1, 2]) {
      fireEvent.click(await row('Agus Halim').findByRole('button', { name: /^Tandai dihubungi/ }))
      const undo = await row('Agus Halim').findByRole('button', { name: /^Batalkan/ })
      await afterDoubleClick()
      fireEvent.click(undo)
      await row('Agus Halim').findByRole('button', { name: /^Tandai dihubungi/ })
      await afterDoubleClick()
      expect(sent).toHaveLength(2 * round)
    }
    expect(sent.filter(({ method }) => method === 'DELETE').map(({ path }) => path)).toEqual([
      `${fresh.id}/events/9`,
      `${fresh.id}/events/10`,
    ])
  })

  const postpone = async () => {
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Hubungi lagi nanti/ }))
    await afterDoubleClick()
  }

  it('does nothing with the second half of a double click', async () => {
    fake.signedInBefore()
    server.use(answerChanges(late, detailOf({ ...late, follow_up_on: '2026-12-27' })))
    await open()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Hubungi lagi nanti/ }))
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Besok' }))
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Batal' }))
    expect(row('Dewi Lubis').getByRole('button', { name: 'Besok' })).toBeInTheDocument()
    expect(sent).toEqual([])
  })

  it('opens no other lead with the second tap, once the row got shorter', async () => {
    fake.signedInBefore()
    await open()
    await postpone()
    const spot = { clientX: 100, clientY: 400 }
    const other = screen.getByRole('link', { name: 'Agus Halim' })
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Batal' }), spot)
    fireEvent.click(other, { clientX: 104, clientY: 398 })
    expect(other).toBeInTheDocument()
    // Somebody who is quick and presses somewhere else does mean it.
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Hubungi lagi nanti/ }), {
      clientX: 300,
      clientY: 400,
    })
    expect(row('Dewi Lubis').getByRole('button', { name: 'Besok' })).toBeInTheDocument()
  })

  it('moves nobody with the second tap on the button for more', async () => {
    fake.signedInBefore()
    const next = { ...fresh, id: '0197a1c0-0000-7000-8000-000000000199', contact_name: 'Berikut' }
    server.use(
      http.get(contactUrl, ({ request }) =>
        HttpResponse.json(
          new URL(request.url).searchParams.has('cursor')
            ? { items: [{ group: 'new', last_activity_at: null, lead: next }], next_cursor: null }
            : { ...page, next_cursor: 'more' },
        ),
      ),
      http.post(`${leadsUrl}/:id/events`, async ({ request }) => {
        await record(request)
        return problem(500)
      }),
    )
    await open()
    fireEvent.click(await screen.findByRole('button', { name: t('leads.more') }), { clientY: 500 })
    await screen.findByRole('rowheader', { name: 'Berikut' })
    const move = row('Berikut').getByRole('button', { name: /^Tandai/ })
    fireEvent.click(move, { clientY: 503 })
    await afterDoubleClick()
    expect(sent).toEqual([])
    fireEvent.click(move, { clientY: 503 })
    await row('Berikut').findByRole('alert')
    expect(sent).toHaveLength(1)
  })

  it('answers a key on another button at once', async () => {
    fake.signedInBefore()
    await open()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Hubungi lagi nanti/ }))
    fireEvent.keyDown(row('Dewi Lubis').getByRole('button', { name: 'Besok' }), { key: 'Tab' })
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Batal' }))
    expect(row('Dewi Lubis').queryByRole('button', { name: 'Batal' })).toBeNull()
  })

  it('does not put a lead off while its move is on the way', async () => {
    fake.signedInBefore()
    server.use(
      http.post(`${leadsUrl}/${late.id}/events`, () => new Promise<never>(() => undefined)),
    )
    await open()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Tandai/ }))
    await row('Dewi Lubis').findByRole('button', { name: new RegExp(t('lead.moving')) })
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Hubungi lagi nanti/ }), {
      clientY: 200,
    })
    expect(row('Dewi Lubis').queryByRole('button', { name: 'Besok' })).toBeNull()
  })

  it('sends a move once, also for two clicks at the same moment', async () => {
    fake.signedInBefore()
    const moved = { ...fresh, stage: 'contacted' as const }
    server.use(answerChanges(fresh, detailOf(moved, eventTo(9, 'contacted'))))
    await open()
    const button = row('Agus Halim').getByRole('button', { name: /^Tandai dihubungi/ })
    act(() => {
      button.click()
      button.click()
    })
    await row('Agus Halim').findByRole('button', { name: /^Batalkan/ })
    expect(sent).toHaveLength(1)
  })

  it('keeps the day that was picked when another one could not be saved', async () => {
    fake.signedInBefore()
    server.use(answerChanges(late, detailOf({ ...late, follow_up_on: '2026-12-27' })))
    await open()
    await postpone()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Besok' }))
    const again = await row('Dewi Lubis').findByRole('button', { name: /^Ubah/ })
    server.use(http.put(`${leadsUrl}/${late.id}/follow-up`, () => problem(500)))
    await afterDoubleClick()
    fireEvent.click(again)
    await afterDoubleClick()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: '3 hari lagi' }))
    expect(await row('Dewi Lubis').findByRole('alert')).toHaveTextContent(t('failure.server'))
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Batal' }))
    expect(row('Dewi Lubis').getByText('Hubungi lagi Min, 27 Des 2026.')).toBeInTheDocument()
  })

  it('does not lose a row that was put off to a list on its way', async () => {
    fake.signedInBefore()
    server.use(answerChanges(late, detailOf({ ...late, follow_up_on: '2026-12-27' })))
    const { queryClient } = await open()
    let answer: (() => void) | undefined
    const slow = new Promise<void>((resolve) => {
      answer = resolve
    })
    let asks = 0
    server.use(
      http.get(contactUrl, async () => {
        asks += 1
        await slow
        return HttpResponse.json({ ...page, items: page.items.slice(1) })
      }),
    )
    void queryClient.invalidateQueries({ queryKey: ['leads', 'contact'] })
    await waitFor(() => {
      expect(asks).toBe(1)
    })
    await postpone()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Besok' }))
    await row('Dewi Lubis').findByRole('button', { name: /^Ubah/ })
    answer?.()
    await afterDoubleClick()
    expect(row('Dewi Lubis').getByText('Hubungi lagi Min, 27 Des 2026.')).toBeInTheDocument()
  })

  it('says that a move may be there already when its answer got lost', async () => {
    fake.signedInBefore()
    server.use(http.post(`${leadsUrl}/${late.id}/events`, () => problem(504)))
    await open()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Tandai/ }))
    expect(await row('Dewi Lubis').findByRole('alert')).toHaveTextContent(t('failure.lostAnswer'))
  })

  it('forgets a move once the list has the lead further on', async () => {
    fake.signedInBefore()
    const moved = { ...fresh, stage: 'contacted' as const }
    server.use(answerChanges(fresh, detailOf(moved, eventTo(9, 'contacted'))))
    const { queryClient } = await open()
    fireEvent.click(row('Agus Halim').getByRole('button', { name: /^Tandai dihubungi/ }))
    await row('Agus Halim').findByRole('button', { name: /^Batalkan/ })
    const items = page.items.map((item) =>
      item.lead.id === fresh.id
        ? { ...item, group: 'quiet' as const, lead: { ...fresh, stage: 'qualified' as const } }
        : item,
    )
    server.use(...answerContacts({ ...page, items }, some))
    await act(() => queryClient.invalidateQueries({ queryKey: ['leads'] }))
    expect(
      await row('Agus Halim').findByRole('button', { name: /^Tandai penawaran/ }),
    ).toBeInTheDocument()
    expect(row('Agus Halim').queryByRole('button', { name: /^Batalkan/ })).toBeNull()
  })

  it('puts a lead off to another day without opening it', async () => {
    fake.signedInBefore()
    const later = (day: string) => detailOf({ ...late, follow_up_on: day })
    server.use(answerChanges(late, later('2026-12-29'), later('2026-12-27')))
    await open()
    const cells = () => row('Dewi Lubis').getAllByRole('cell')
    expect(cells()[1]).toHaveTextContent('terlambat 4 hari')
    await postpone()
    // Nothing else can be pressed by mistake meanwhile.
    expect(
      row('Dewi Lubis')
        .getAllByRole('button')
        .map(({ textContent }) => textContent),
    ).toEqual(['Besok', '3 hari lagi', 'Seminggu lagi', 'Batal'])
    expect(row('Dewi Lubis').getByRole('button', { name: 'Besok' })).toHaveFocus()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: '3 hari lagi' }))

    const done = await row('Dewi Lubis').findByText('Hubungi lagi Sel, 29 Des 2026.')
    await waitFor(() => {
      expect(done).toHaveFocus()
    })
    expect(cells()[1]).toHaveTextContent(/^29 Des$/)
    await afterDoubleClick()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Ubah/ }))
    await afterDoubleClick()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Besok' }))
    await row('Dewi Lubis').findByText('Hubungi lagi Min, 27 Des 2026.')
    expect(sent.map(({ method, body }) => [method, body])).toEqual([
      ['PUT', { follow_up_on: '2026-12-29' }],
      ['PUT', { follow_up_on: '2026-12-27' }],
    ])
    // The row stays, also when somebody comes back from the chat.
    fireEvent(window, new Event('visibilitychange'))
    expect(asked).toHaveLength(1)
  })

  it('puts a lead off whose move was just taken back', async () => {
    fake.signedInBefore()
    const moved = { ...late, stage: 'proposal' as const }
    server.use(answerChanges(late, detailOf(moved, eventTo(9, 'proposal')), detailOf(late)))
    await open()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: /^Tandai/ }))
    const undo = await row('Dewi Lubis').findByRole('button', { name: /^Batalkan/ })
    await afterDoubleClick()
    fireEvent.click(undo)
    await row('Dewi Lubis').findByRole('button', { name: /^Hubungi lagi nanti/ })
    await afterDoubleClick()
    await postpone()
    expect(row('Dewi Lubis').getByRole('button', { name: 'Besok' })).toBeInTheDocument()
    expect(row('Dewi Lubis').queryByText(/^Dipindahkan ke/)).not.toBeInTheDocument()
  })

  it('has the buttons back on the day that was picked, in a tab that stayed open', async () => {
    fake.signedInBefore()
    const later = detailOf({ ...late, follow_up_on: '2026-12-27' })
    server.use(answerChanges(late, later))
    const { queryClient } = await open()
    await postpone()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Besok' }))
    const again = await row('Dewi Lubis').findByRole('button', { name: /^Ubah/ })
    // Looking at the choices again changes nothing.
    await afterDoubleClick()
    fireEvent.click(again)
    await afterDoubleClick()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Batal' }))
    expect(row('Dewi Lubis').getByText('Hubungi lagi Min, 27 Des 2026.')).toBeInTheDocument()

    const items = page.items.map((item) =>
      item.lead.id === late.id ? { ...item, lead: later.lead } : item,
    )
    server.use(...answerContacts({ ...page, items }, some))
    await act(() => queryClient.invalidateQueries({ queryKey: ['leads'] }))
    expect(
      await row('Dewi Lubis').findByRole('button', { name: /^Hubungi lagi nanti/ }),
    ).toBeInTheDocument()
  })

  it('offers no later day for a lead nobody has talked to', async () => {
    fake.signedInBefore()
    await open()
    expect(screen.getAllByRole('button', { name: /^Hubungi lagi nanti/ })).toHaveLength(2)
    expect(row('Agus Halim').queryByRole('button', { name: /^Hubungi lagi/ })).toBeNull()
  })

  it('says why a day could not be saved, and keeps the choice', async () => {
    fake.signedInBefore()
    server.use(http.put(`${leadsUrl}/${late.id}/follow-up`, () => problem(409)))
    await open()
    await postpone()
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Besok' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('followUp.closed'))
    fireEvent.click(row('Dewi Lubis').getByRole('button', { name: 'Batal' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(row('Dewi Lubis').getByRole('button', { name: /^Hubungi lagi/ })).toHaveFocus()
  })

  it('shows the last note as plain text, also to viewers', async () => {
    fake.signedInBefore(viewer)
    const [first, ...others] = page.items
    if (first === undefined) throw new Error('no items')
    const note = { text: '<b>Minta</b> contoh warna', created_at: '2026-12-23T17:30:00Z' }
    // The second one is from an API that does not know notes in this list yet.
    server.use(
      ...answerContacts({ ...page, items: [{ ...first, last_note: note }, ...others] }, some),
    )
    await open()
    // Already the 24th in Jakarta.
    expect(screen.getByText(/contoh warna/)).toHaveTextContent('24 Des: <b>Minta</b> contoh warna')
    // It is not read out again with every cell of the row.
    expect(screen.getByRole('rowheader', { name: 'Dewi Lubis' })).toBeInTheDocument()
  })

  it('has nothing to press for viewers', async () => {
    fake.signedInBefore(viewer)
    await open()
    expect(screen.queryByRole('button', { name: /^Hubungi lagi/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Tandai/ })).not.toBeInTheDocument()
    expect(screen.queryByText(t('demo.buttonsOff'))).not.toBeInTheDocument()
  })

  it('has buttons that are switched off in the demo, and says why', async () => {
    vi.stubEnv('VITE_DEMO_EMAIL', owner.user.email)
    vi.stubEnv('VITE_DEMO_PASSWORD', password)
    fake.signedInBefore(viewer)
    await open()
    const buttons = screen.getAllByRole('button', { name: /^(Tandai|WhatsApp|Hubungi)/ })
    expect(buttons).toHaveLength(8)
    for (const one of buttons) expect(one).toBeDisabled()
    expect(screen.getAllByText(t('demo.buttonsOff'))).toHaveLength(1)
  })

  it.each([
    ['nobody', { ...some, due: 0, new: 0, quiet: 0 }, '', 'contact.nobody', 1],
    ['nobody from one source', some, `&source_id=${instagram.id}`, 'contact.nobodyFiltered', 1],
    [
      'no leads',
      { ...some, new_over_30: 0, quiet_over_30: 0, any_leads: false },
      '',
      'leads.empty',
      0,
    ],
  ] as const)('says that there is %s', async (_, counts, query, text, older) => {
    fake.signedInBefore()
    server.use(...answerContacts({ items: [], next_cursor: null }, counts))
    renderApp(`/prospek?contact=due${query}`)
    expect(await screen.findByText(t(text), { selector: '.font-semibold' })).toBeInTheDocument()
    expect(screen.queryAllByText(/lebih dari 30 hari/)).toHaveLength(older)
  })
})

describe('one lead, afterwards', () => {
  const show = async (detail: Schemas['LeadDetail'] = rizalDetail, me = owner) => {
    fake.signedInBefore(me)
    server.use(http.get(`${leadsUrl}/${rizal.id}`, () => HttpResponse.json(detail)))
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
  }

  it('needs a reason to be lost, and takes a text only for another one', async () => {
    const lost = { ...rizal, stage: 'lost' as const, closed_at: '2026-12-25T05:00:00Z' }
    const event = {
      ...eventTo(3, 'lost'),
      lost_reason: 'other' as const,
      lost_reason_text: 'pindah kota',
    }
    server.use(answerChanges(rizal, detailOf(lost, event)))
    await show()
    fireEvent.click(button(t('stage.lost')))
    const reasons = screen.getByRole('radiogroup', { name: t('lead.lostReason') })
    expect(within(reasons).getAllByRole('radio')).toHaveLength(6)
    expect(screen.queryByLabelText(t('lead.lostReasonText'))).not.toBeInTheDocument()
    fireEvent.click(button(t('lead.moveSubmit')))
    await waitFor(() => {
      expect(reasons).toHaveAccessibleDescription(t('field.pickOne'))
    })

    fireEvent.click(within(reasons).getByRole('radio', { name: t('lost.other') }))
    fireEvent.change(screen.getByLabelText(t('lead.lostReasonText')), {
      target: { value: 'pindah kota' },
    })
    fireEvent.click(button(t('lead.moveSubmit')))
    fireEvent.click(await screen.findByRole('button', { name: 'Pindahkan ke Tidak jadi' }))
    await screen.findByText('Dipindahkan ke Tidak jadi.')
    expect(sent[0]?.body).toEqual({
      stage: 'lost',
      lost_reason: 'other',
      lost_reason_text: 'pindah kota',
    })
    expect(screen.getByText(t('lead.lostFact')).nextElementSibling).toHaveTextContent(
      'Lainnya: pindah kota',
    )
    expect(screen.queryByRole('heading', { name: t('followUp.title') })).not.toBeInTheDocument()
  })

  it('can get its reason later, which is optional there', async () => {
    const lost = { ...rizal, stage: 'lost' as const, closed_at: '2026-12-25T05:00:00Z' }
    const patched: unknown[] = []
    server.use(
      http.patch(`${leadsUrl}/${rizal.id}`, async ({ request }) => {
        patched.push(await request.json())
        return HttpResponse.json(detailOf(lost, { ...eventTo(3, 'lost'), lost_reason: 'price' }))
      }),
    )
    await show(detailOf(lost, eventTo(3, 'lost')))
    expect(screen.getByText(t('lead.lostFact')).nextElementSibling).toHaveTextContent('belum diisi')
    fireEvent.click(button(t('lead.edit')))
    fireEvent.change(await screen.findByLabelText(t('lead.editLostReason')), {
      target: { value: 'price' },
    })
    fireEvent.click(button(t('action.save')))
    await screen.findByText(t('lead.edited'))
    expect(patched).toEqual([{ lost_reason: 'price' }])
  })

  it('does not mind a text that is too long once another reason is picked', async () => {
    const lost = { ...rizal, stage: 'lost' as const, closed_at: '2026-12-25T05:00:00Z' }
    server.use(
      http.patch(`${leadsUrl}/${rizal.id}`, () =>
        HttpResponse.json(detailOf(lost, { ...eventTo(3, 'lost'), lost_reason: 'price' })),
      ),
    )
    await show(detailOf(lost, eventTo(3, 'lost')))
    fireEvent.click(button(t('lead.edit')))
    const reason = await screen.findByLabelText(t('lead.editLostReason'))
    fireEvent.change(reason, { target: { value: 'other' } })
    const text = screen.getByLabelText(t('lead.lostReasonText'))
    fireEvent.change(text, { target: { value: 'a'.repeat(101) } })
    fireEvent.click(button(t('action.save')))
    await waitFor(() => {
      expect(text).toHaveAccessibleDescription(t('lead.lostReasonTooLong'))
    })
    fireEvent.change(reason, { target: { value: 'price' } })
    fireEvent.click(button(t('action.save')))
    expect(await screen.findByText(t('lead.edited'))).toBeInTheDocument()
  })

  it('takes a move back without a question', async () => {
    const moved = { ...rizal, stage: 'qualified' as const }
    server.use(answerChanges(rizal, detailOf(moved, eventTo(3, 'qualified')), rizalDetail))
    await show()
    fireEvent.click(button(t('lead.next.contacted')))
    await screen.findByText('Dipindahkan ke Memenuhi syarat, dicatat pukul 10.00.')
    await afterDoubleClick()
    fireEvent.click(button(t('lead.quickUndo')))
    await screen.findByText('Dikembalikan ke Dihubungi.')
    expect(sent.map(({ method }) => method)).toEqual(['POST', 'DELETE'])
    expect(screen.queryByRole('group', { name: /Batalkan perpindahan/ })).not.toBeInTheDocument()
  })

  it('does not say that the lead is gone when only the move is', async () => {
    const moved = { ...rizal, stage: 'qualified' as const }
    server.use(answerChanges(rizal, detailOf(moved, eventTo(3, 'qualified'))))
    await show()
    fireEvent.click(button(t('lead.next.contacted')))
    const undo = await screen.findByRole('button', { name: t('lead.quickUndo') })
    server.use(http.delete(`${leadsUrl}/${rizal.id}/events/3`, () => problem(404)))
    await afterDoubleClick()
    fireEvent.click(undo)
    expect(await screen.findByRole('alert')).toHaveTextContent(t('lead.undoConflict'))
  })

  it('takes the warning away when the next try works', async () => {
    const moved = { ...rizal, stage: 'qualified' as const }
    server.use(answerChanges(rizal, detailOf(moved, eventTo(3, 'qualified')), rizalDetail))
    await show()
    fireEvent.click(button(t('lead.next.contacted')))
    const undo = await screen.findByRole('button', { name: t('lead.quickUndo') })
    server.use(http.delete(`${leadsUrl}/${rizal.id}/events/3`, () => problem(504), { once: true }))
    await afterDoubleClick()
    fireEvent.click(undo)
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.lostAnswer'))
    fireEvent.click(undo)
    await screen.findByText('Dikembalikan ke Dihubungi.')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('has one day to follow up, picked with one click', async () => {
    const planned = { ...rizal, follow_up_on: '2026-12-27' }
    server.use(answerChanges(rizal, detailOf(planned), detailOf(planned), detailOf(rizal)))
    await show()
    expect(screen.getByText(t('followUp.none'))).toBeInTheDocument()
    fireEvent.click(button(t('followUp.tomorrow')))
    expect(await screen.findByText('Min, 27 Des 2026')).toBeInTheDocument()

    fireEvent.click(button(t('followUp.pick')))
    const field = screen.getByLabelText(t('followUp.date'))
    expect(field).toHaveFocus()
    for (const day of ['', '2026-12-25', '2027-12-27']) {
      fireEvent.change(field, { target: { value: day } })
      fireEvent.click(button(t('action.save')))
      expect(field).toHaveAccessibleDescription(t('followUp.outOfRange'))
    }
    fireEvent.change(field, { target: { value: '2027-12-26' } })
    fireEvent.click(button(t('action.save')))
    await waitFor(() => {
      expect(field).not.toBeInTheDocument()
    })
    fireEvent.click(button(t('followUp.clear')))
    await screen.findByText(t('followUp.none'))
    expect(sent.map(({ method, body }) => [method, body])).toEqual([
      ['PUT', { follow_up_on: '2026-12-27' }],
      ['PUT', { follow_up_on: '2027-12-26' }],
      ['PUT', { follow_up_on: null }],
    ])
  })

  const noted: Schemas['LeadDetail'] = {
    ...rizalDetail,
    notes: [
      {
        id: '0197a1c0-0000-7000-8000-0000000000d1',
        text: 'Minta contoh <b>warna</b>\nhttps://contoh.example',
        author_name: 'Bagus Hidayat',
        created_at: '2026-11-03T13:00:00Z',
      },
    ],
  }

  it('has its notes among the moves, as plain text', async () => {
    await show(noted)
    const items = within(screen.getByRole('list', { name: t('lead.history') })).getAllByRole(
      'listitem',
    )
    expect(items).toHaveLength(3)
    expect(items[1]).toHaveTextContent('Minta contoh <b>warna</b> https://contoh.example')
    expect(items[1]).toHaveTextContent('catatan Bagus Hidayat')
    expect(
      within(screen.getByRole('list', { name: t('lead.history') })).queryByRole('link'),
    ).not.toBeInTheDocument()
  })

  it('takes a note, and deletes one after a question', async () => {
    server.use(answerChanges(rizal, noted, rizalDetail))
    await show()
    const field = screen.getByLabelText(t('note.label'))
    fireEvent.click(button(t('note.save')))
    expect(field).toHaveAccessibleDescription(t('field.required'))
    fireEvent.change(field, { target: { value: 'a'.repeat(1001) } })
    fireEvent.click(button(t('note.save')))
    expect(field).toHaveAccessibleDescription(t('note.tooLong'))
    fireEvent.change(field, { target: { value: ' Minta contoh ' } })
    fireEvent.click(button(t('note.save')))
    expect(await screen.findByText(/Minta contoh/, { selector: 'li p' })).toBeInTheDocument()
    expect(field).toHaveValue('')

    fireEvent.click(button(t('note.delete')))
    const question = await screen.findByRole('group', { name: t('note.deleteQuestion') })
    fireEvent.click(within(question).getByRole('button', { name: t('note.delete') }))
    expect(await screen.findByText(t('note.deleted'))).toBeInTheDocument()
    expect(sent.map(({ method, body }) => [method, body])).toEqual([
      ['POST', { text: 'Minta contoh' }],
      ['DELETE', undefined],
    ])
  })

  it('says why a lead with 200 notes takes no more', async () => {
    const full = { field: 'text', code: 'too_many_notes', message: 'cannot be added' }
    server.use(http.post(`${leadsUrl}/${rizal.id}/notes`, () => problem(422, [full])))
    await show()
    const field = screen.getByLabelText(t('note.label'))
    fireEvent.change(field, { target: { value: 'Satu lagi' } })
    fireEvent.click(button(t('note.save')))
    await waitFor(() => {
      expect(field).toHaveAccessibleDescription(t('note.tooMany'))
    })
    expect(field).toHaveValue('Satu lagi')
  })

  it('keeps a note that could not be saved', async () => {
    server.use(http.post(`${leadsUrl}/${rizal.id}/notes`, () => problem(503)))
    await show()
    const field = screen.getByLabelText(t('note.label'))
    fireEvent.change(field, { target: { value: 'Minta contoh' } })
    fireEvent.click(button(t('note.save')))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(field).toHaveValue('Minta contoh')
  })

  it('can only be read by viewers', async () => {
    await show({ ...noted, lead: { ...rizal, follow_up_on: '2026-12-29' } }, viewer)
    expect(screen.getByText('Sel, 29 Des 2026')).toBeInTheDocument()
    expect(screen.getByText(/Minta contoh/)).toBeInTheDocument()
    for (const name of ['note.save', 'note.delete', 'followUp.tomorrow', 'stage.lost'] as const) {
      expect(screen.queryByRole('button', { name: t(name) })).not.toBeInTheDocument()
    }
  })

  it('has the same buttons switched off in the demo', async () => {
    vi.stubEnv('VITE_DEMO_EMAIL', owner.user.email)
    vi.stubEnv('VITE_DEMO_PASSWORD', password)
    await show(noted, viewer)
    for (const name of [
      'lead.next.contacted',
      'stage.lost',
      'followUp.tomorrow',
      'followUp.pick',
      'note.save',
    ] as const) {
      expect(button(t(name))).toBeDisabled()
    }
    expect(screen.getByLabelText(t('note.label'))).toBeDisabled()
    expect(screen.queryByRole('button', { name: t('note.delete') })).not.toBeInTheDocument()
    expect(screen.getAllByText(t('demo.buttonsOff'))).toHaveLength(1)
  })

  it('counts from the day it is now, also on a page that is open since yesterday', async () => {
    stopClock('2026-12-26T16:59:59Z')
    const planned = { ...rizal, follow_up_on: '2026-12-26' }
    server.use(answerChanges(rizal, detailOf({ ...rizal, follow_up_on: '2026-12-28' })))
    await show(detailOf(planned))
    expect(screen.getByText('Sab, 26 Des 2026, hari ini')).toBeInTheDocument()
    vi.setSystemTime('2026-12-26T17:00:00Z')
    fireEvent.click(button(t('followUp.tomorrow')))
    expect(await screen.findByText('Sen, 28 Des 2026')).toBeInTheDocument()
    expect(sent.map(({ body }) => body)).toEqual([{ follow_up_on: '2026-12-28' }])
  })

  it('takes a note of 1000 characters, however they are written', async () => {
    server.use(answerChanges(rizal, noted))
    await show()
    const field = screen.getByLabelText(t('note.label'))
    // An emoji is two units of JavaScript and one character.
    const longest = '🙂\n'.repeat(499) + '🙂🙂'
    fireEvent.change(field, { target: { value: `${longest}🙂` } })
    fireEvent.click(button(t('note.save')))
    expect(field).toHaveAccessibleDescription(t('note.tooLong'))
    fireEvent.change(field, { target: { value: `\n${longest} ` } })
    fireEvent.click(button(t('note.save')))
    await waitFor(() => {
      expect(sent.map(({ body }) => body)).toEqual([{ text: longest }])
    })
  })

  // Right after an update the server can still be the one from before there were notes.
  it('is shown when the server knows neither notes nor follow-up days', async () => {
    const earlier = {
      ...rizalDetail,
      notes: undefined,
      lead: { ...rizal, follow_up_on: undefined },
    }
    await show(earlier as unknown as Schemas['LeadDetail'])
    expect(screen.getByText(t('followUp.none'))).toBeInTheDocument()
    expect(screen.getByRole('list', { name: t('lead.history') })).toBeInTheDocument()
  })
})

describe('the list with an address from a number', () => {
  const chips = async (path: string) => {
    fake.signedInBefore()
    const queries: string[] = []
    server.use(
      http.get(leadsUrl, ({ request }) => {
        queries.push(new URL(request.url).search)
        return HttpResponse.json({ items: [rizal], next_cursor: null })
      }),
    )
    const app = renderApp(path)
    const group = await screen.findByRole('group', { name: t('filter.active') })
    return { ...app, group: within(group), queries }
  }

  it.each([
    ['new_over_30', 'over_30=new', 'filter.isNewOver30'],
    ['quiet_over_30', 'over_30=quiet', 'filter.isQuietOver30'],
  ] as const)('of older leads: %s', async (contact, query, chip) => {
    const { group, queries, address } = await chips(`/prospek?contact=${contact}`)
    await waitFor(() => {
      expect(queries.some((one) => one.includes(query))).toBe(true)
    })
    fireEvent.click(group.getByRole('button', { name: `${t('filter.remove')} ${t(chip)}` }))
    await waitFor(() => {
      expect(address()).toBe('/prospek')
    })
  })

  it('of a reason, which goes together with the stage', async () => {
    const { group, queries, address } = await chips('/prospek?stage=lost&lost_reason=none')
    await waitFor(() => {
      expect(queries.some((one) => one.includes('lost_reason=none'))).toBe(true)
    })
    expect(group.getByText('Alasan: belum diisi')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(t('filter.stage')), { target: { value: 'won' } })
    await waitFor(() => {
      expect(address()).toBe('/prospek?stage=won')
    })
  })
})
