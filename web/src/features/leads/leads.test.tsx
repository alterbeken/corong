import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { sessionHeader } from '../../lib/api/session'
import { t } from '../../lib/i18n'
import { FakeApi, owner, password, problem } from '../../test/fakeApi'
import { darma, instagram, rizal, rizalDetail, selaras, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'

let fake: FakeApi
let asked: URLSearchParams[]
let sent: { page: string | null; body: unknown }[]

const leadsUrl = apiUrl('/api/v1/leads')
const leadUrl = `${leadsUrl}/${rizal.id}`
const eventsUrl = `${leadUrl}/events`

const answerLeads = (...pages: { items: unknown[]; next_cursor: string | null }[]) =>
  http.get(leadsUrl, ({ request }) => {
    asked.push(new URL(request.url).searchParams)
    return HttpResponse.json(pages[Math.min(asked.length, pages.length) - 1])
  })

const record = async (request: Request) => {
  const text = await request.text()
  sent.push({
    page: request.headers.get(sessionHeader),
    body: text === '' ? undefined : (JSON.parse(text) as unknown),
  })
}

beforeEach(() => {
  localStorage.clear()
  asked = []
  sent = []
  fake = new FakeApi()
  server.use(
    ...fake.handlers,
    http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [instagram, whatsapp] })),
    http.get(apiUrl('/api/v1/partners'), () => HttpResponse.json({ items: [selaras, darma] })),
    http.get(leadUrl, () => HttpResponse.json(rizalDetail)),
    answerLeads({ items: [rizal], next_cursor: null }),
  )
})

const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const change = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
}

describe('list of leads', () => {
  it('shows a lead in the timezone of the organization', async () => {
    fake.signedInBefore()
    renderApp('/prospek')

    const row = (await screen.findByRole('rowheader', { name: rizal.contact_name })).closest('tr')
    expect(row).not.toBeNull()
    const cells = within(row as HTMLElement).getAllByRole('cell')
    expect(cells.map((cell) => cell.textContent)).toEqual([
      '3 Nov 2026, 19.42',
      'Iklan Instagram',
      'Tukang Pak Darma',
      'Dihubungi',
      'setelah 47 menit',
      '11.830.000',
    ])
  })

  it('asks for what the address says and keeps the address up to date', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/prospek?stage=won&q=rizal')
    await screen.findByRole('table')
    expect(asked[0]?.toString()).toBe('stage=won&q=rizal')

    await screen.findByRole('option', { name: whatsapp.name })
    change(t('leads.source'), whatsapp.id)
    await waitFor(() => {
      expect(asked.at(-1)?.get('source_id')).toBe(whatsapp.id)
    })
    expect(address()).toBe(`/prospek?stage=won&q=rizal&source_id=${whatsapp.id}`)

    click(t('filter.clear'))
    await waitFor(() => {
      expect(address()).toBe('/prospek')
    })
    expect(screen.getByLabelText(t('filter.search'))).toHaveValue('')
    expect(screen.getByLabelText(t('filter.search'))).toHaveFocus()
  })

  // On wide screens the button is not there and the filters always are, which is up to the
  // style sheet: e2e/leads.spec.ts.
  it('says on the button for phones how many filters are in use', async () => {
    fake.signedInBefore()
    renderApp('/prospek')
    await screen.findByRole('table')
    const toggle = screen.getByRole('button', { name: t('filter.open') })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveTextContent(t('filter.close'))
    change(t('leads.stage'), 'won')
    await waitFor(() => {
      expect(asked.at(-1)?.toString()).toBe('stage=won')
    })
    change(t('filter.from'), '2026-11-01')
    await waitFor(() => {
      expect(asked.at(-1)?.toString()).toBe('stage=won&from=2026-11-01')
    })

    fireEvent.click(toggle)
    expect(toggle).toHaveTextContent('Filter, 2 aktif')
  })

  it('does not fold away what is wrong with a filter', async () => {
    fake.signedInBefore()
    renderApp('/prospek?from=2026-11-30&to=2026-11-01')
    await screen.findByRole('table')
    expect(screen.getByRole('button', { name: t('filter.close') })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(screen.getByText(t('filter.toBeforeFrom'))).toBeInTheDocument()
  })

  it('does not search for two letters', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/prospek')
    await screen.findByRole('table')
    change(t('filter.search'), 'ri')
    fireEvent.submit(screen.getByRole('search'))

    expect(await screen.findByText(t('filter.searchShort'))).toBeInTheDocument()
    expect(screen.getByLabelText(t('filter.search'))).toHaveFocus()
    expect(address()).toBe('/prospek')
  })

  // Otherwise the list looks as if everything in it matched.
  it('says that a text is too long to search for', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/prospek')
    await screen.findByRole('table')
    change(t('filter.search'), 'a'.repeat(121))
    fireEvent.submit(screen.getByRole('search'))

    expect(await screen.findByText(t('filter.searchLong'))).toBeInTheDocument()
    expect(address()).toBe('/prospek')

    change(t('filter.search'), 'a'.repeat(120))
    fireEvent.submit(screen.getByRole('search'))
    await waitFor(() => {
      expect(address()).toBe(`/prospek?q=${'a'.repeat(120)}`)
    })
    expect(screen.queryByText(t('filter.searchLong'))).not.toBeInTheDocument()
  })

  it('adds the next page below the first', async () => {
    fake.signedInBefore()
    server.use(
      answerLeads(
        { items: [rizal], next_cursor: 'lanjut' },
        { items: [{ ...rizal, id: 'c2', contact_name: 'Ayu Lubis' }], next_cursor: null },
      ),
    )
    renderApp('/prospek')
    fireEvent.click(await screen.findByRole('button', { name: t('leads.more') }))

    expect(await screen.findByRole('rowheader', { name: 'Ayu Lubis' })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: rizal.contact_name })).toBeInTheDocument()
    expect(asked[1]?.get('cursor')).toBe('lanjut')
    expect(screen.queryByRole('button', { name: t('leads.more') })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('2 prospek, semuanya ditampilkan.')
    await waitFor(() => {
      expect(document.activeElement).toHaveTextContent('2 prospek, semuanya ditampilkan.')
    })
  })

  it('tells an empty organization from filters that match nothing', async () => {
    fake.signedInBefore()
    server.use(answerLeads({ items: [], next_cursor: null }))
    renderApp('/prospek')
    await screen.findByText(t('leads.emptyAdvice'))
    expect(screen.getByRole('status')).toHaveTextContent(t('leads.empty'))

    change(t('leads.stage'), 'won')
    await screen.findByText(t('leads.noMatchAdvice'))
    expect(screen.getByRole('status')).toHaveTextContent(t('leads.noMatch'))
  })

  it('can be asked for again after a failure', async () => {
    fake.signedInBefore()
    server.use(http.get(leadsUrl, () => problem(429), { once: true }))
    renderApp('/prospek')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.tooManySoon'))
    click(t('action.retry'))
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })
})

describe('adding a lead', () => {
  const fill = async () => {
    await heading(t('newLead.title'))
    fireEvent.change(await screen.findByLabelText(t('newLead.name')), {
      target: { value: ' Rizal Hutagalung ' },
    })
    change(t('leads.source'), instagram.id)
    change(t('newLead.value'), '11.830.000')
  }

  it('sends the form with the session of the page and opens the lead', async () => {
    fake.signedInBefore()
    server.use(
      http.post(leadsUrl, async ({ request }) => {
        await record(request)
        return HttpResponse.json(rizalDetail, { status: 201 })
      }),
    )
    const { address, session } = renderApp('/prospek/baru')
    await fill()
    click(t('newLead.submit'))

    await heading(rizal.contact_name)
    expect(address()).toBe(`/prospek/${rizal.id}`)
    expect(sent).toEqual([
      {
        page: session.id(),
        body: {
          contact_name: 'Rizal Hutagalung',
          source_id: instagram.id,
          value_idr: 11_830_000,
        },
      },
    ])
  })

  it('sends nothing once somebody else signed in', async () => {
    fake.signedInBefore()
    server.use(
      http.post(leadsUrl, async ({ request }) => {
        await record(request)
        return HttpResponse.json(rizalDetail, { status: 201 })
      }),
    )
    const { session } = renderApp('/prospek/baru')
    await fill()
    const submit = screen.getByRole('button', { name: t('newLead.submit') })
    fake.me = { ...owner, user: { ...owner.user, email: 'made@bilyarsudirman.id' } }
    // The click comes before the page had a chance to go away.
    const signingIn = session.signIn({ email: 'made@bilyarsudirman.id', password })
    await signingIn
    fireEvent.click(submit)

    await waitFor(() => {
      expect(screen.getByLabelText(t('newLead.name'))).toHaveValue('')
    })
    expect(sent).toEqual([])
  })

  it('checks the fields before sending', async () => {
    fake.signedInBefore()
    renderApp('/prospek/baru')
    fireEvent.change(await screen.findByLabelText(t('newLead.value')), {
      target: { value: '1,5 juta' },
    })
    click(t('newLead.submit'))

    expect(await screen.findByText(t('field.required'))).toBeInTheDocument()
    expect(screen.getByText(t('field.pickOne'))).toBeInTheDocument()
    expect(screen.getByText(t('field.invalidAmount'))).toBeInTheDocument()
  })

  it('shows what the API objects to next to the field', async () => {
    fake.signedInBefore()
    server.use(
      http.post(leadsUrl, () =>
        problem(422, [{ field: 'contact_phone', code: 'invalid_phone', message: '' }]),
      ),
    )
    renderApp('/prospek/baru')
    await fill()
    change(t('newLead.phone'), '12')
    click(t('newLead.submit'))

    await waitFor(() => {
      expect(screen.getByLabelText(t('newLead.phone'))).toHaveAccessibleDescription(
        t('field.invalidPhone'),
      )
    })
    expect(screen.getByLabelText(t('newLead.name'))).toHaveValue(' Rizal Hutagalung ')
  })

  it('offers active partners only', async () => {
    fake.signedInBefore()
    renderApp('/prospek/baru')
    await screen.findByLabelText(t('newLead.partner'))
    expect(screen.getByRole('option', { name: darma.name })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: selaras.name })).not.toBeInTheDocument()
  })

  it('asks for a source first', async () => {
    fake.signedInBefore()
    server.use(http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: [] })))
    renderApp('/prospek/baru')
    expect(await screen.findByRole('link', { name: t('newLead.openSources') })).toBeInTheDocument()
  })

  it('is not for viewers', async () => {
    fake.signedInBefore({ ...owner, role: 'viewer' })
    renderApp('/prospek/baru')
    expect(await screen.findByText(t('newLead.forbidden'))).toBeInTheDocument()
    expect(screen.queryByLabelText(t('newLead.name'))).not.toBeInTheDocument()
  })
})

describe('one lead', () => {
  it('shows who did what', async () => {
    fake.signedInBefore()
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)

    const items = within(screen.getByRole('list', { name: t('lead.history') })).getAllByRole(
      'listitem',
    )
    expect(items[0]).toHaveTextContent('dari berkas november.csv')
    expect(items[1]).toHaveTextContent('Pindah ke Dihubungi')
    expect(items[1]).toHaveTextContent('oleh Bagus Hidayat')
    expect(screen.getByText(/2 prospek lain memakai nomor yang sama/)).toBeInTheDocument()
  })

  it('moves to another stage after a confirmation', async () => {
    fake.signedInBefore()
    server.use(
      http.post(eventsUrl, async ({ request }) => {
        await record(request)
        return HttpResponse.json(
          { ...rizalDetail, lead: { ...rizal, stage: 'won' } },
          { status: 201 },
        )
      }),
    )
    const { session } = renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    expect(screen.queryByRole('option', { name: t('stage.new') })).not.toBeInTheDocument()

    change(t('lead.moveTo'), 'won')
    change(t('lead.moveValue'), '12.400.000')
    click(t('lead.moveSubmit'))
    const confirm = await screen.findByRole('button', { name: 'Pindahkan ke Menang' })
    expect(sent).toEqual([])
    fireEvent.click(confirm)

    expect(await screen.findByText(t('lead.final'))).toBeInTheDocument()
    expect(await screen.findByText('Dipindahkan ke Menang.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: t('lead.move') })).toHaveFocus()
    expect(sent).toEqual([{ page: session.id(), body: { stage: 'won', value_idr: 12_400_000 } }])
  })

  it('loads the lead again when somebody else was faster', async () => {
    fake.signedInBefore()
    server.use(http.post(eventsUrl, () => problem(409)))
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    server.use(
      http.get(leadUrl, () =>
        HttpResponse.json({ ...rizalDetail, lead: { ...rizal, stage: 'proposal' } }),
      ),
    )
    change(t('lead.moveTo'), 'qualified')
    click(t('lead.moveSubmit'))
    fireEvent.click(await screen.findByRole('button', { name: 'Pindahkan ke Memenuhi syarat' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(t('lead.moveConflict'))
    await waitFor(() => {
      expect(screen.queryByRole('option', { name: t('stage.qualified') })).not.toBeInTheDocument()
    })
  })

  it('is deleted after a confirmation', async () => {
    fake.signedInBefore()
    server.use(
      http.delete(leadUrl, async ({ request }) => {
        await record(request)
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { address, session } = renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    click(t('lead.delete'))
    const question = await screen.findByRole('group', { name: /Hapus prospek Rizal/ })
    fireEvent.click(within(question).getByRole('button', { name: t('lead.delete') }))

    await heading(t('leads.title'))
    expect(address()).toBe('/prospek')
    expect(sent).toEqual([{ page: session.id(), body: undefined }])
  })

  it('is still there when it could not be deleted yet', async () => {
    fake.signedInBefore()
    server.use(
      http.delete(leadUrl, () => problem(429, undefined, { 'Retry-After': '20' }), { once: true }),
    )
    const { address } = renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    click(t('lead.delete'))
    const question = await screen.findByRole('group', { name: /Hapus prospek Rizal/ })
    fireEvent.click(within(question).getByRole('button', { name: t('lead.delete') }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      t('failure.tooMany', { seconds: 20 }),
    )
    expect(address()).toBe(`/prospek/${rizal.id}`)
  })

  it.each([404, 400])('says so when there is none (%d)', async (status) => {
    fake.signedInBefore()
    server.use(http.get(leadUrl, () => problem(status)))
    renderApp(`/prospek/${rizal.id}`)
    await heading(t('lead.notFound'))
  })

  it('cannot be changed by viewers', async () => {
    fake.signedInBefore({ ...owner, role: 'viewer' })
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    expect(screen.queryByLabelText(t('lead.moveTo'))).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('lead.delete') })).not.toBeInTheDocument()
  })
})
