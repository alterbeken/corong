import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { sessionHeader } from '../../lib/api/session'
import { t } from '../../lib/i18n'
import { stopClock } from '../../test/clock'
import { FakeApi, owner, password, problem } from '../../test/fakeApi'
import { darma, instagram, rizal, rizalDetail, selaras, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'

let fake: FakeApi
let asked: URLSearchParams[]
// The answer for the years that can be picked, which is asked for apart from the list.
let oldest: typeof rizal | undefined
let sent: { page: string | null; body: unknown }[]

const leadsUrl = apiUrl('/api/v1/leads')
const leadUrl = `${leadsUrl}/${rizal.id}`
const eventsUrl = `${leadUrl}/events`

const answerLeads = (...pages: { items: unknown[]; next_cursor: string | null }[]) =>
  http.get(leadsUrl, ({ request }) => {
    const query = new URL(request.url).searchParams
    if (query.get('sort') === 'created_at') {
      return HttpResponse.json({ items: [oldest].filter(Boolean), next_cursor: null })
    }
    asked.push(query)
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
  stopClock()
  localStorage.clear()
  oldest = rizal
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
// As a browser does while only the date or only the time is there.
const fillHalf = (label: string) => {
  const validity = { badInput: true, valid: false }
  Object.defineProperty(screen.getByLabelText(label), 'validity', {
    configurable: true,
    value: validity,
  })
  return () => {
    validity.badInput = false
  }
}

// The form for any stage and any time. The usual moves have buttons of their own.
const openForm = () => {
  click(t('lead.nextOther'))
}
const pickReason = (key: Parameters<typeof t>[0]) => {
  fireEvent.click(screen.getByRole('radio', { name: t(key) }))
}

const admin = { ...owner, role: 'admin' as const }
const viewer = { ...owner, role: 'viewer' as const }

// The list says how much is there, next to what other parts of the page say.
const said = () => screen.getAllByRole('status').map((one) => one.textContent)

describe('list of leads', () => {
  it('shows a lead in the timezone of the organization', async () => {
    fake.signedInBefore()
    renderApp('/prospek')

    const row = (await screen.findByRole('rowheader', { name: rizal.contact_name })).closest('tr')
    expect(row).not.toBeNull()
    const cells = within(row as HTMLElement).getAllByRole('cell')
    expect(cells.map((cell) => cell.textContent)).toEqual([
      'Dihubungi',
      'sejak 53 hari lalumasuk 3 Nov',
      'Iklan Instagram',
      'Tukang Pak Darma',
      '11.830.000',
    ])
    // No lead has a number, so there is no column that stays empty.
    expect(screen.getAllByRole('columnheader')).toHaveLength(6)
  })

  describe('opens a chat', () => {
    const phone = '6281234567890'
    const written = '0812-3456-7890'
    const name = `WhatsApp ${rizal.contact_name}, buka di tab baru`
    const show = async (me: typeof owner, contact_phone: string | null) => {
      fake.signedInBefore(me)
      const lead = { ...rizal, contact_phone }
      server.use(
        answerLeads({
          items: [lead, { ...rizal, id: 'c2', contact_name: 'Ayu Lubis' }],
          next_cursor: null,
        }),
        http.get(leadUrl, () => HttpResponse.json({ ...rizalDetail, lead })),
      )
      renderApp('/prospek')
      await screen.findByRole('table')
    }
    const openDetail = async () => {
      fireEvent.click(screen.getByRole('link', { name: rizal.contact_name }))
      await heading(rizal.contact_name)
    }

    it.each([
      ['an owner', owner],
      ['an admin', admin],
    ])('for %s, in the list and in the detail', async (_, me) => {
      await show(me, phone)
      const check = () => {
        const link = screen.getByRole('link', { name })
        expect(link).toHaveTextContent(/^WhatsApp /)
        // Nothing is added to the address, such as a message.
        expect(link).toHaveAttribute('href', `https://wa.me/${phone}`)
        expect(link).toHaveAttribute('target', '_blank')
        expect(link).toHaveAttribute('rel', 'noopener noreferrer')
      }
      expect(screen.getByRole('columnheader', { name: 'WhatsApp' })).toBeInTheDocument()
      check()
      // The other one has no number, so nothing at all.
      expect(screen.getAllByRole('row').at(-1)?.lastElementChild).toBeEmptyDOMElement()
      await openDetail()
      check()
      expect(
        screen.getByRole('link', { name: '2 prospek lain memakai nomor yang sama' }),
      ).toHaveAttribute('href', `/prospek?q=${phone}`)
    })

    it.each([
      ['a viewer, who gets a masked number', viewer, '+62 8•• ••• 7890'],
      ['a viewer, also if a full one would arrive', viewer, phone],
      ['an owner when the number is not stored', owner, null],
    ])('not for %s', async (_, me, stored) => {
      await show(me, stored)
      expect(screen.queryByRole('link', { name: /buka di tab baru/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('columnheader', { name: 'WhatsApp' })).not.toBeInTheDocument()
      await openDetail()
      expect(screen.queryByRole('link', { name: /buka di tab baru/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('link', { name: /nomor yang sama/ })).not.toBeInTheDocument()
    })

    describe('or says why there is none', () => {
      const storing = {
        ...owner,
        organization: { ...owner.organization, store_contact_phones: true },
      }
      const why = async (me: typeof owner, contact_phone: string | null, has_phone: boolean) => {
        fake.signedInBefore(me)
        const lead = { ...rizal, contact_phone }
        const detail = { ...rizalDetail, lead, has_phone, same_phone_leads: 0 }
        server.use(http.get(leadUrl, () => HttpResponse.json(detail)))
        renderApp(`/prospek/${rizal.id}`)
        await heading(rizal.contact_name)
        return screen.getByText(t('lead.phone')).nextElementSibling?.textContent
      }
      const setting = () => screen.queryByRole('link', { name: t('lead.openPhoneSetting') })

      it.each([
        ['an owner', owner],
        ['an admin', admin],
      ])('to %s, with a way to the setting', async (_, me) => {
        expect(await why(me, null, true)).toContain(t('lead.noChatNotStored'))
        expect(setting()).toHaveAttribute('href', '/pengaturan')
      })

      it('when there is no number, and none would be kept', async () => {
        const text = await why(owner, null, false)
        expect(text).toContain(t('lead.phoneMissing'))
        expect(text).toContain(t('lead.noChatStoresNone'))
        expect(setting()).toBeInTheDocument()
      })

      it('when the number came in before numbers were kept', async () => {
        expect(await why(storing, null, true)).toContain(t('lead.noChatOlder'))
        expect(setting()).not.toBeInTheDocument()
      })

      it('when nobody has filled in a number', async () => {
        expect(await why(storing, null, false)).toBe(
          `${t('lead.phoneMissing')}${t('lead.noChatNoPhone')}`,
        )
        expect(setting()).not.toBeInTheDocument()
      })

      it('to nobody who has the button', async () => {
        expect(await why(storing, phone, true)).toBe(written)
      })

      it.each([
        ['a masked number', '+62 8•• ••• 7890'],
        ['a number that was not kept', null],
      ])('to viewers, who have none, without the setting: %s', async (_, stored) => {
        expect(await why(viewer, stored, true)).toContain(t('lead.noChatViewer'))
        expect(setting()).not.toBeInTheDocument()
      })
    })

    describe('not in the demo', () => {
      beforeEach(() => {
        vi.stubEnv('VITE_DEMO_EMAIL', owner.user.email)
        vi.stubEnv('VITE_DEMO_PASSWORD', password)
      })
      afterEach(() => {
        vi.unstubAllEnvs()
      })

      // Also for a role that would have it, and with a whole number.
      it.each([
        ['a viewer', viewer, null],
        ['an owner', owner, phone],
      ])('where %s sees a button that is off, and why', async (_, me, stored) => {
        await show(me, stored)
        const check = () => {
          const button = screen.getByRole('button', { name: `WhatsApp ${rizal.contact_name}` })
          expect(button).toBeDisabled()
          expect(screen.getByText(t('demo.buttonsOff'))).toBeInTheDocument()
          expect(document.body.innerHTML).not.toContain('wa.me')
        }
        check()
        expect(screen.getAllByRole('button', { name: /^WhatsApp / })).toHaveLength(2)
        await openDetail()
        check()
        expect(screen.queryByText(t('lead.noChatViewer'))).not.toBeInTheDocument()
      })
    })

    it('not any more once the role has changed, and the number is gone too', async () => {
      const masked = '+62 8•• ••• 7890'
      await show(owner, phone)
      await openDetail()
      expect(await screen.findByText(written, { exact: false })).toBeInTheDocument()

      fake.changeRole('viewer')
      const lead = { ...rizal, contact_phone: masked }
      server.use(
        answerLeads({ items: [lead], next_cursor: null }),
        http.get(leadUrl, () => HttpResponse.json({ ...rizalDetail, lead })),
      )
      // Back to a tab that was left open. What it has loaded is not old enough to be asked for again.
      fireEvent(window, new Event('visibilitychange'))
      expect(await screen.findByText(masked, { exact: false })).toBeInTheDocument()
      expect(document.body).not.toHaveTextContent(/0812|62812/)

      fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Prospek' }))
      await screen.findByRole('table')
      expect(document.body.innerHTML).not.toContain(phone)
    })
  })

  it('asks for what the address says and keeps the address up to date', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/prospek?stage=won&q=rizal')
    await screen.findByRole('table')
    expect(asked[0]?.toString()).toBe('stage=won&q=rizal&sort=-created_at')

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
    await waitFor(() => {
      expect(screen.getByLabelText(t('filter.search'))).toHaveValue('')
    })
    // On wide screens the quarter before the button, on phones the button for the period.
    expect(screen.getByRole('button', { name: 'Periode: Semua waktu' })).toHaveFocus()
  })

  it('says which filters are in use, and takes them off one by one', async () => {
    const written = 'from=2026-10-01&to=2026-12-31'
    fake.signedInBefore()
    const { address } = renderApp(
      `/prospek?stage=contacted&source_id=${whatsapp.id}&q=rizal&${written}`,
    )
    const active = await screen.findByRole('group', { name: t('filter.active') })
    await within(active).findByText(`Sumber: ${whatsapp.name}`)
    expect(within(active).getByText('Tahap sekarang: Dihubungi')).toBeInTheDocument()

    // The control for the period shows it already.
    expect(
      within(active)
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual([
      'Hapus filter Tahap sekarang: Dihubungi',
      `Hapus filter Sumber: ${whatsapp.name}`,
      `Hapus filter ${t('filter.isSearch', { text: 'rizal' })}`,
      t('filter.clear'),
    ])

    click(`Hapus filter ${t('filter.isSearch', { text: 'rizal' })}`)
    await waitFor(() => {
      expect(address()).toBe(`/prospek?stage=contacted&source_id=${whatsapp.id}&${written}`)
    })
    expect(active).toHaveFocus()
    // Faster than the page follows the address.
    click('Hapus filter Tahap sekarang: Dihubungi')
    click(`Hapus filter Sumber: ${whatsapp.name}`)
    await waitFor(() => {
      expect(address()).toBe(`/prospek?${written}`)
    })
    // The dates of the report this came from are left.
    click(t('filter.clear'))
    await waitFor(() => {
      expect(address()).toBe('/prospek')
    })
    await waitFor(() => {
      expect(screen.queryByRole('group', { name: t('filter.active') })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Periode: Semua waktu' })).toHaveFocus()
  })

  it('keeps both of a filter and an order that change at the same moment', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/prospek')
    await screen.findByRole('table')
    const stage = screen.getByLabelText(t('filter.stage'))
    const order = screen.getByLabelText(t('leads.order'))
    act(() => {
      fireEvent.change(stage, { target: { value: 'contacted' } })
      fireEvent.change(order, { target: { value: 'waiting' } })
    })
    await waitFor(() => {
      expect(address()).toBe('/prospek?stage=contacted&sort=waiting')
    })
  })

  describe('of one import', () => {
    const importId = '0197a1c0-0000-7000-8000-0000000000d1'
    const importUrl = apiUrl(`/api/v1/imports/${importId}`)
    let imports = 0
    const show = (me: typeof owner, answer: () => Response) => {
      imports = 0
      fake.signedInBefore(me)
      server.use(
        http.get(importUrl, () => {
          imports += 1
          return answer()
        }),
      )
      return renderApp(`/prospek?import_id=${importId}`)
    }

    it('names the file, and the filter can be taken off', async () => {
      const { address } = show(owner, () => HttpResponse.json({ filename: 'november.csv' }))
      const off = await screen.findByRole('button', { name: 'Hapus filter Impor: november.csv' })
      expect(asked.at(-1)?.get('import_id')).toBe(importId)
      fireEvent.click(off)
      await waitFor(() => {
        expect(address()).toBe('/prospek')
      })
      await waitFor(() => {
        expect(asked.at(-1)?.has('import_id')).toBe(false)
      })
    })

    it.each([
      [owner, 1],
      [viewer, 0],
    ])('says when none of its leads are left, and to $role what can be done', async (me, times) => {
      server.use(answerLeads({ items: [], next_cursor: null }))
      show(me, () => HttpResponse.json({ filename: 'november.csv' }))
      await waitFor(() => {
        expect(said()).toContain(t('leads.importGone'))
      })
      expect(screen.queryAllByText(t('leads.importGoneAdvice'))).toHaveLength(times)
      expect(screen.queryByText(t('leads.noMatchAll'))).not.toBeInTheDocument()

      change(t('filter.stage'), 'won')
      expect(await screen.findByText(t('leads.noMatchAll'))).toBeInTheDocument()
    })

    it('does not ask for the file as a viewer, who may not see it', async () => {
      show(viewer, () => problem(403))
      await screen.findByRole('table')
      const chip = `Hapus filter ${t('filter.isSomeImport')}`
      expect(screen.getByRole('button', { name: chip })).toBeInTheDocument()
      expect(imports).toBe(0)
    })

    it('still is a filter when the file cannot be loaded', async () => {
      show(owner, () => problem(404))
      const chip = `Hapus filter ${t('filter.isSomeImport')}`
      expect(await screen.findByRole('button', { name: chip })).toBeInTheDocument()
    })
  })

  it('has the filters used less often behind a button that counts them', async () => {
    fake.signedInBefore()
    renderApp('/prospek')
    await screen.findByRole('table')
    const more = screen.getByRole('button', { name: t('filter.more') })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(more)
    expect(more).toHaveAttribute('aria-expanded', 'true')
    await screen.findByRole('option', { name: whatsapp.name })
    change(t('leads.source'), whatsapp.id)
    await waitFor(() => {
      expect(more).toHaveAccessibleName('Filter lain, 1 aktif')
    })
    expect(more).toHaveAttribute('aria-expanded', 'true')
  })

  it.each(['', '?period=all', '?from=2026-02-31'])(
    'has nothing to clear with all time: "%s"',
    async (search) => {
      fake.signedInBefore()
      renderApp(`/prospek${search}`)
      await screen.findByRole('table')
      expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
      expect(screen.queryByRole('group', { name: t('filter.active') })).not.toBeInTheDocument()
    },
  )

  it.each(['?from=2026-10-01&to=2026-12-31', '?from=2026-07-01&to=2026-09-30', '?from=2026-11-01'])(
    'can go back from a period: %s',
    async (search) => {
      fake.signedInBefore()
      const { address } = renderApp(`/prospek${search}`)
      fireEvent.click(await screen.findByRole('button', { name: t('filter.clear') }))
      await waitFor(() => {
        expect(address()).toBe('/prospek')
      })
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
      })
    },
  )

  it('does not search for two letters', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/prospek')
    await screen.findByRole('table')
    change(t('filter.search'), 'ri')
    click(t('filter.apply'))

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
    click(t('filter.apply'))

    expect(await screen.findByText(t('filter.searchLong'))).toBeInTheDocument()
    expect(address()).toBe('/prospek')

    change(t('filter.search'), 'a'.repeat(120))
    click(t('filter.apply'))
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
    expect(said()).toContain('2 prospek, semuanya ditampilkan.')
    await waitFor(() => {
      expect(document.activeElement).toHaveTextContent('2 prospek, semuanya ditampilkan.')
    })
  })

  describe('has an order', () => {
    const select = () => screen.getByLabelText(t('leads.order'))
    const caption = async (key: 'leads.captionNewest' | 'leads.captionWaiting') =>
      screen.findByRole('table', { name: t(key) })

    it('that starts with the longest wait once the new leads are picked', async () => {
      fake.signedInBefore()
      const { address } = renderApp('/prospek')
      await caption('leads.captionNewest')
      expect(select()).toHaveValue('-created_at')

      change(t('filter.stage'), 'new')
      await caption('leads.captionWaiting')
      expect(select()).toHaveValue('waiting')
      expect(asked.at(-1)?.toString()).toBe('stage=new&sort=waiting')
      expect(address()).toBe('/prospek?stage=new')

      // Another stage has its own again.
      change(t('filter.stage'), 'contacted')
      await caption('leads.captionNewest')
      expect(asked.at(-1)?.toString()).toBe('stage=contacted&sort=-created_at')
    })

    it('that can be picked, is in the address and goes on with the next page', async () => {
      fake.signedInBefore()
      server.use(
        answerLeads(
          { items: [rizal], next_cursor: null },
          { items: [rizal], next_cursor: 'lanjut' },
          { items: [{ ...rizal, id: 'c2', contact_name: 'Ayu Lubis' }], next_cursor: null },
        ),
      )
      const { address } = renderApp('/prospek')
      await caption('leads.captionNewest')
      select().focus()
      change(t('leads.order'), 'waiting')
      await caption('leads.captionWaiting')
      expect(address()).toBe('/prospek?sort=waiting')
      expect(select()).toHaveFocus()

      fireEvent.click(screen.getByRole('button', { name: t('leads.more') }))
      await screen.findByRole('rowheader', { name: 'Ayu Lubis' })
      expect(asked.at(-1)?.toString()).toBe('sort=waiting&cursor=lanjut')

      // It is no filter, so there is nothing to clear.
      expect(screen.queryByRole('button', { name: t('filter.clear') })).not.toBeInTheDocument()
    })

    it.each(['won', 'lost'])('without a wait for leads that are over: %s', async (stage) => {
      fake.signedInBefore()
      renderApp(`/prospek?stage=${stage}&sort=waiting`)
      await caption('leads.captionNewest')
      expect(asked.at(-1)?.get('sort')).toBe('-created_at')
      expect(screen.queryByLabelText(t('leads.order'))).not.toBeInTheDocument()
    })
  })

  it('says what to do before there is any lead', async () => {
    fake.signedInBefore()
    oldest = undefined
    server.use(answerLeads({ items: [], next_cursor: null }))
    renderApp('/prospek')
    await screen.findByText(t('leads.emptyAdvice'))
    expect(said()).toContain(t('leads.empty'))
    expect(screen.queryByRole('link', { name: t('leads.openAll') })).not.toBeInTheDocument()
  })

  it('leads from an empty quarter and from a search without a match to all time', async () => {
    fake.signedInBefore()
    server.use(answerLeads({ items: [], next_cursor: null }))
    const { address } = renderApp('/prospek?from=2026-10-01&to=2026-12-31')
    const all = await screen.findByRole('link', { name: t('leads.openAll') })
    expect(said()).toContain(t('report.empty'))
    expect(all).toHaveAttribute('href', '/prospek')

    change(t('filter.stage'), 'won')
    await screen.findByText(t('leads.noMatchAdvice'))
    expect(said()).toContain(t('leads.noMatch'))
    fireEvent.click(screen.getByRole('link', { name: t('leads.openAll') }))
    await screen.findByText(t('leads.noMatchAll'))
    expect(address()).toBe('/prospek?stage=won')
    expect(asked.at(-1)?.toString()).toBe('stage=won&sort=-created_at')
    expect(await heading(t('leads.title'))).toHaveFocus()
    expect(screen.queryByRole('link', { name: t('leads.openAll') })).not.toBeInTheDocument()
  })

  it('can be asked for again after a failure', async () => {
    fake.signedInBefore()
    let refused = false
    server.use(
      http.get(leadsUrl, ({ request }) => {
        if (refused || new URL(request.url).searchParams.has('limit')) return undefined
        refused = true
        return problem(429)
      }),
    )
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

  it.each([
    ['', 'lead.added'],
    ['?from=2026-11-01&to=2026-11-30', 'lead.added'],
    ['?from=2026-01-01&to=2026-03-31', 'lead.addedHidden'],
    [`?source_id=${whatsapp.id}`, 'lead.addedHidden'],
    ['?q=hutagalung', 'lead.added'],
    ['?q=Ayu%20Lubis', 'lead.addedHidden'],
    ['?q=0812-3456-7890', 'lead.added'],
  ] as const)('says whether the list shows it with the filters %s', async (search, message) => {
    fake.signedInBefore()
    server.use(
      http.post(leadsUrl, () =>
        HttpResponse.json(
          { ...rizalDetail, events: rizalDetail.events.slice(0, 1) },
          { status: 201 },
        ),
      ),
    )
    const { address } = renderApp(`/prospek${search}`)
    fireEvent.click(await screen.findByRole('link', { name: t('leads.add') }))
    await fill()
    click(t('newLead.submit'))
    await heading(rizal.contact_name)
    expect(screen.getByText(t(message))).toBeInTheDocument()
    if (message === 'lead.added') return
    fireEvent.click(screen.getByRole('link', { name: t('lead.allLeads') }))
    await heading(t('leads.title'))
    expect(address()).toBe('/prospek')
  })

  it('says so when it came in too long ago for whom to contact', async () => {
    fake.signedInBefore()
    let created = '2026-11-25T03:00:00Z'
    const added = () => ({
      ...rizalDetail,
      lead: { ...rizal, stage: 'new' as const, created_at: created },
      events: rizalDetail.events.slice(0, 1),
    })
    server.use(
      http.get(`${leadsUrl}/to-contact`, () => HttpResponse.json({ items: [], next_cursor: null })),
      http.get(`${leadsUrl}/to-contact/counts`, () =>
        HttpResponse.json({
          due: 0,
          new: 0,
          quiet: 0,
          new_over_30: 1,
          quiet_over_30: 0,
          any_leads: true,
        }),
      ),
      http.post(leadsUrl, () => HttpResponse.json(added(), { status: 201 })),
      http.get(leadUrl, () => HttpResponse.json(added())),
    )
    const { address } = renderApp('/prospek?contact=due')
    for (const message of ['lead.addedOld', 'lead.added'] as const) {
      fireEvent.click(await screen.findByRole('link', { name: t('leads.add') }))
      await fill()
      click(t('newLead.submit'))
      expect(await screen.findByText(t(message))).toBeInTheDocument()
      fireEvent.click(screen.getByRole('link', { name: t('lead.back') }))
      await heading(t('leads.title'))
      expect(address()).toBe('/prospek?contact=due')
      // 30 days ago still counts.
      created = '2026-11-26T03:00:00Z'
    }
  })

  it('says so when the list still shows the quarter of a report', async () => {
    stopClock('2027-01-03T03:00:00Z')
    fake.signedInBefore()
    const added = {
      ...rizalDetail,
      lead: { ...rizal, created_at: '2027-01-03T02:59:00Z' },
      events: rizalDetail.events.slice(0, 1),
    }
    server.use(
      http.post(leadsUrl, () => HttpResponse.json(added, { status: 201 })),
      http.get(leadUrl, () => HttpResponse.json(added)),
    )
    renderApp('/prospek?from=2026-10-01&to=2026-12-31')
    fireEvent.click(await screen.findByRole('link', { name: t('leads.add') }))
    await fill()
    click(t('newLead.submit'))
    expect(await screen.findByText(t('lead.addedHidden'))).toBeInTheDocument()
  })

  it('sends the time as it was typed, on the clock of the organization', async () => {
    fake.signedInBefore({
      ...owner,
      organization: { ...owner.organization, timezone: 'Asia/Jayapura' },
    })
    server.use(
      http.post(leadsUrl, async ({ request }) => {
        await record(request)
        return HttpResponse.json(rizalDetail, { status: 201 })
      }),
    )
    renderApp('/prospek/baru')
    await fill()
    const field = screen.getByLabelText(t('newLead.created'))
    expect(field).toHaveAccessibleDescription(
      'Kosongkan kalau masuknya sekarang. Pakai jam WIT (Jayapura).',
    )
    change(t('newLead.created'), '2026-12-25T09:00')
    click(t('newLead.submit'))
    await heading(rizal.contact_name)
    expect(sent[0]?.body).toMatchObject({ created_at: '2026-12-25T09:00' })
  })

  it('does not take half a time for now', async () => {
    fake.signedInBefore()
    server.use(
      http.post(leadsUrl, async ({ request }) => {
        await record(request)
        return HttpResponse.json(rizalDetail, { status: 201 })
      }),
    )
    renderApp('/prospek/baru')
    await fill()
    const finish = fillHalf(t('newLead.created'))
    click(t('newLead.submit'))
    const field = screen.getByLabelText(t('newLead.created'))
    await waitFor(() => {
      expect(field).toHaveAccessibleDescription(t('field.incompleteTime'))
    })
    expect(field).toHaveFocus()
    expect(sent).toEqual([])

    finish()
    click(t('newLead.submit'))
    await heading(rizal.contact_name)
    expect(sent[0]?.body).not.toHaveProperty('created_at')
  })

  it.each([
    ['in_future', t('field.inFuture')],
    ['too_old', t('problem.too_old')],
    ['invalid_time', t('field.invalidTime')],
  ])('says next to the field that a time is refused as %s', async (code, message) => {
    fake.signedInBefore()
    server.use(
      http.post(leadsUrl, () => problem(422, [{ field: 'created_at', code, message: '' }])),
    )
    renderApp('/prospek/baru')
    await fill()
    change(t('newLead.created'), '2026-12-25T09:00')
    click(t('newLead.submit'))
    await waitFor(() => {
      expect(screen.getByLabelText(t('newLead.created'))).toHaveAccessibleDescription(message)
    })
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

  it.each([
    ['the proxy waited in vain', () => problem(504), 'newLead.maybeSaved'],
    ['the connection broke', () => HttpResponse.error(), 'newLead.maybeSaved'],
    [
      'the connection broke for longer',
      () => {
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
        return HttpResponse.error()
      },
      'newLead.maybeSaved',
    ],
    ['the API refused', () => problem(500), 'failure.server'],
  ] as const)('says whether it may be saved already when %s', async (_, response, text) => {
    fake.signedInBefore()
    server.use(http.post(leadsUrl, response))
    renderApp('/prospek/baru')
    await fill()
    click(t('newLead.submit'))
    expect(await screen.findByRole('alert')).toHaveTextContent(t(text))
    expect(screen.getByLabelText(t('newLead.name'))).toHaveValue(' Rizal Hutagalung ')
  })

  it('offers active partners only', async () => {
    fake.signedInBefore()
    renderApp('/prospek/baru')
    await screen.findByLabelText(t('newLead.partner'))
    expect(screen.getByRole('option', { name: darma.name })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: selaras.name })).not.toBeInTheDocument()
  })

  describe('in a business without a source', () => {
    let sources: { id: string; name: string; kind: string }[]
    // How the API answers for each kind. Without an answer the source is added.
    let refuse: Record<string, () => Response>
    beforeEach(() => {
      sources = []
      refuse = {}
      fake.signedInBefore()
      server.use(
        http.get(apiUrl('/api/v1/sources'), () => HttpResponse.json({ items: sources })),
        http.post(apiUrl('/api/v1/sources'), async ({ request }) => {
          const body = (await request.clone().json()) as { name: string; kind: string }
          await record(request)
          const refused = refuse[body.kind]?.()
          if (refused !== undefined) return refused
          const added = { id: sources.length === 0 ? whatsapp.id : instagram.id, ...body }
          sources.push(added)
          return HttpResponse.json(added, { status: 201 })
        }),
      )
      renderApp('/prospek/baru')
    })
    const pick = async (...kinds: ('whatsapp' | 'ads' | 'referral' | 'website')[]) => {
      await screen.findByRole('button', { name: t('firstSources.submit') })
      for (const kind of kinds) {
        fireEvent.click(screen.getByRole('checkbox', { name: t(`kind.${kind}`) }))
      }
      click(t('firstSources.submit'))
    }

    it('adds the usual ones and goes on with the form', async () => {
      await pick('ads', 'whatsapp')
      const source = await screen.findByLabelText(t('leads.source'))
      expect(sent.map(({ body }) => body)).toEqual([
        { name: 'WhatsApp', kind: 'whatsapp' },
        { name: 'Iklan', kind: 'ads' },
      ])
      expect(source).toHaveValue('')
      expect(await heading(t('newLead.title'))).toHaveFocus()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('picks the only one there is', async () => {
      await pick('whatsapp')
      expect(await screen.findByLabelText(t('leads.source'))).toHaveValue(whatsapp.id)
    })

    it('asks for at least one', async () => {
      await pick()
      expect(screen.getByRole('alert')).toHaveTextContent(t('firstSources.none'))
      expect(sent).toEqual([])
      expect(screen.getByRole('checkbox', { name: t('kind.whatsapp') })).toHaveFocus()
    })

    it('says so if some are missing, and goes on with the others', async () => {
      refuse.ads = () => problem(500)
      await pick('whatsapp', 'ads')
      expect(await screen.findByLabelText(t('leads.source'))).toHaveValue(whatsapp.id)
      expect(screen.getByRole('alert')).toHaveTextContent(t('firstSources.incomplete'))
    })

    it('keeps what was picked if none could be added', async () => {
      refuse.ads = () => problem(500)
      await pick('ads')
      expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
      expect(screen.getByRole('checkbox', { name: t('kind.ads') })).toBeChecked()
      expect(screen.getByRole('link', { name: t('firstSources.others') })).toHaveAttribute(
        'href',
        '/pengaturan/sumber',
      )
    })

    it('says so if they are saved but cannot be shown', async () => {
      refuse.whatsapp = () => {
        server.use(http.get(apiUrl('/api/v1/sources'), () => problem(500)))
        return problem(422, [{ field: 'name', code: 'taken', message: '' }])
      }
      await pick('whatsapp')
      expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    })

    it('does not mind if somebody else added it just now', async () => {
      refuse.whatsapp = () => {
        sources.push(whatsapp)
        return problem(422, [{ field: 'name', code: 'taken', message: '' }])
      }
      await pick('whatsapp')
      expect(await screen.findByLabelText(t('leads.source'))).toHaveValue(whatsapp.id)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  describe('while phone numbers are not kept', () => {
    const answerSetting = (answer: () => Response) =>
      http.patch(apiUrl('/api/v1/org'), async ({ request }) => {
        await record(request)
        return answer()
      })

    it('starts to keep them without losing what was typed', async () => {
      const organization = { ...owner.organization, store_contact_phones: true }
      fake.signedInBefore()
      server.use(
        answerSetting(() => {
          fake.changeOrganization(organization)
          return HttpResponse.json(organization)
        }),
      )
      renderApp('/prospek/baru')
      await fill()
      change(t('newLead.phone'), '0812-3456-7890')
      const button = screen.getByRole('button', { name: t('newLead.storePhones') })
      button.focus()
      fireEvent.click(button)

      await screen.findByText(t('newLead.phoneStored'))
      expect(sent.map(({ body }) => body)).toEqual([{ store_contact_phones: true }])
      expect(screen.getByText(t('newLead.phonesOn'))).toHaveFocus()
      expect(screen.getByLabelText(t('newLead.phone'))).toHaveValue('0812-3456-7890')
      expect(screen.getByLabelText(t('newLead.name'))).toHaveValue(' Rizal Hutagalung ')
    })

    it('says at the button if that failed', async () => {
      fake.signedInBefore()
      server.use(answerSetting(() => problem(500)))
      renderApp('/prospek/baru')
      await fill()
      click(t('newLead.storePhones'))
      expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
      expect(screen.getByText(t('newLead.phoneHashed'))).toBeInTheDocument()
      expect(screen.getByRole('button', { name: t('newLead.storePhones') })).toBeInTheDocument()
    })

    it('offers nothing once they are kept', async () => {
      const organization = { ...owner.organization, store_contact_phones: true }
      fake.signedInBefore({ ...owner, organization })
      renderApp('/prospek/baru')
      await fill()
      expect(screen.queryByRole('button', { name: t('newLead.storePhones') })).toBeNull()
    })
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
    expect(items[0]).toHaveTextContent('Pindah ke Dihubungi')
    expect(items[0]).toHaveTextContent('oleh Bagus Hidayat')
    expect(items[1]).toHaveTextContent('dari berkas november.csv')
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
    openForm()
    expect(screen.queryByRole('option', { name: t('stage.new') })).not.toBeInTheDocument()

    change(t('lead.moveTo'), 'won')
    expect(screen.getByLabelText(t('lead.moveTo'))).toHaveAccessibleDescription(
      t('stage.won.about'),
    )
    change(t('lead.finalValue'), '12.400.000')
    click(t('lead.moveSubmit'))
    const confirm = await screen.findByRole('button', { name: 'Pindahkan ke Menang' })
    expect(
      screen.getByRole('group', { name: 'Pindahkan dari Dihubungi ke Menang, terjadi sekarang?' }),
    ).toHaveFocus()
    expect(sent).toEqual([])
    fireEvent.click(confirm)

    expect(await screen.findByText(t('lead.final'))).toBeInTheDocument()
    expect(await screen.findByText('Dipindahkan ke Menang.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: t('lead.move') })).toHaveFocus()
    expect(sent).toEqual([{ page: session.id(), body: { stage: 'won', value_idr: 12_400_000 } }])
  })

  const answerMove = (stage: string) =>
    http.post(eventsUrl, async ({ request }) => {
      await record(request)
      return HttpResponse.json(
        {
          ...rizalDetail,
          lead: { ...rizal, stage },
          events: [
            ...rizalDetail.events,
            { ...rizalDetail.events[1], id: 3, stage_from: 'contacted', stage_to: stage },
          ],
        },
        { status: 201 },
      )
    })
  const fresh = {
    ...rizalDetail,
    lead: { ...rizal, stage: 'new', first_contacted_at: null },
    events: rizalDetail.events.slice(0, 1),
  }

  it('suggests the estimate as the final value and names it before saving', async () => {
    fake.signedInBefore()
    server.use(answerMove('won'))
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    expect(screen.getByLabelText(t('lead.moveValue'))).toHaveValue('')

    change(t('lead.moveTo'), 'won')
    expect(screen.getByLabelText(t('lead.finalValue'))).toHaveValue('11.830.000')
    click(t('lead.moveSubmit'))
    const question = await screen.findByRole('group', { name: /Pindahkan dari Dihubungi/ })
    expect(within(question).getByText('Nilai akhir Rp 11.830.000.')).toBeInTheDocument()
    fireEvent.click(within(question).getByRole('button', { name: 'Pindahkan ke Menang' }))
    await screen.findByText('Dipindahkan ke Menang.')
    expect(sent[0]?.body).toEqual({ stage: 'won', value_idr: 11_830_000 })
  })

  it('says that a lead is won without a value', async () => {
    fake.signedInBefore()
    server.use(answerMove('won'))
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    change(t('lead.moveTo'), 'won')
    change(t('lead.finalValue'), '')
    expect(screen.getByLabelText(t('lead.finalValue'))).toHaveValue('')
    click(t('lead.moveSubmit'))
    expect(await screen.findByText(t('lead.moveNoValue'))).toBeInTheDocument()
    click('Pindahkan ke Menang')
    await screen.findByText('Dipindahkan ke Menang.')
    expect(sent[0]?.body).toEqual({ stage: 'won', value_idr: null })
  })

  it.each([
    ['new', 'won', 1],
    ['new', 'qualified', 1],
    ['new', 'contacted', 0],
    ['contacted', 'won', 0],
  ] as const)('from %s to %s says if that is the first contact too', async (from, to, times) => {
    fake.signedInBefore()
    server.use(
      http.get(leadUrl, () =>
        HttpResponse.json({ ...rizalDetail, lead: { ...rizal, stage: from } }),
      ),
    )
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    change(t('lead.moveTo'), to)
    click(t('lead.moveSubmit'))
    await screen.findByRole('group', { name: /^Pindahkan dari/ })
    expect(screen.queryAllByText(t('lead.moveFirstContact'))).toHaveLength(times)
  })

  it('keeps the suggestion and what was typed apart when the stage changes', async () => {
    fake.signedInBefore()
    server.use(answerMove('proposal'))
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    change(t('lead.moveTo'), 'won')
    change(t('lead.moveTo'), 'proposal')
    expect(screen.getByLabelText(t('lead.moveValue'))).toHaveValue('')

    change(t('lead.moveValue'), '9.250.000')
    change(t('lead.moveTo'), 'won')
    expect(screen.getByLabelText(t('lead.finalValue'))).toHaveValue('9.250.000')
    // Taken back, so there is nothing to keep.
    change(t('lead.moveTo'), 'proposal')
    change(t('lead.moveValue'), '')
    change(t('lead.moveTo'), 'won')
    expect(screen.getByLabelText(t('lead.finalValue'))).toHaveValue('11.830.000')

    change(t('lead.moveTo'), 'proposal')
    click(t('lead.moveSubmit'))
    fireEvent.click(await screen.findByRole('button', { name: 'Pindahkan ke Penawaran' }))
    await screen.findByText('Dipindahkan ke Penawaran.')
    expect(sent[0]?.body).toEqual({ stage: 'proposal' })
  })

  it('has no unanswered call as the reason if nobody called', async () => {
    fake.signedInBefore()
    server.use(http.get(leadUrl, () => HttpResponse.json(fresh)))
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    change(t('lead.moveTo'), 'lost')
    fireEvent.click(screen.getByRole('radio', { name: t('lead.wasContactedYes') }))
    pickReason('lost.no_reply')
    fireEvent.click(screen.getByRole('radio', { name: t('lead.wasContactedNo') }))
    expect(screen.queryByRole('radio', { name: t('lost.no_reply') })).not.toBeInTheDocument()
    click(t('lead.moveSubmit'))
    await waitFor(() => {
      expect(
        screen.getByRole('radiogroup', { name: t('lead.lostReason') }),
      ).toHaveAccessibleDescription(t('field.pickOne'))
    })
    expect(sent).toEqual([])
  })

  it.each([
    ['lead.wasContactedYes', true, 'lead.moveContacted'],
    ['lead.wasContactedNo', false, 'lead.moveNotContacted'],
  ] as const)(
    'asks whether a new lead was contacted before it was lost: %s',
    async (answer, contacted, consequence) => {
      fake.signedInBefore()
      server.use(
        http.get(leadUrl, () => HttpResponse.json(fresh)),
        answerMove('lost'),
      )
      renderApp(`/prospek/${rizal.id}`)
      await heading(rizal.contact_name)
      openForm()
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()

      change(t('lead.moveTo'), 'lost')
      const group = screen.getByRole('radiogroup', { name: t('lead.wasContacted') })
      for (const radio of within(group).getAllByRole('radio')) expect(radio).not.toBeChecked()
      click(t('lead.moveSubmit'))
      await waitFor(() => {
        expect(group).toHaveAccessibleDescription(t('field.pickOne'))
      })
      expect(within(group).getAllByRole('radio')[0]).toHaveFocus()

      fireEvent.click(within(group).getByRole('radio', { name: t(answer) }))
      pickReason('lost.elsewhere')
      click(t('lead.moveSubmit'))
      expect(await screen.findByText(t(consequence))).toBeInTheDocument()
      expect(
        screen.getByText(t(contacted ? 'lead.moveWarningTwice' : 'lead.moveWarning')),
      ).toBeInTheDocument()
      click('Pindahkan ke Tidak jadi')
      await screen.findByText('Dipindahkan ke Tidak jadi.')
      expect(sent.map(({ body }) => body)).toEqual([
        { stage: 'lost', was_contacted: contacted, lost_reason: 'elsewhere' },
      ])
    },
  )

  it('does not send an answer that is not asked for anymore', async () => {
    fake.signedInBefore()
    server.use(
      http.get(leadUrl, () => HttpResponse.json(fresh)),
      answerMove('contacted'),
    )
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    change(t('lead.moveTo'), 'lost')
    fireEvent.click(screen.getByRole('radio', { name: t('lead.wasContactedYes') }))
    change(t('lead.moveTo'), 'contacted')
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    click(t('lead.moveSubmit'))
    fireEvent.click(await screen.findByRole('button', { name: 'Pindahkan ke Dihubungi' }))
    await screen.findByText('Dipindahkan ke Dihubungi.')
    expect(sent[0]?.body).toEqual({ stage: 'contacted' })
  })

  it('does not ask it about a lead that was contacted', async () => {
    fake.signedInBefore()
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    change(t('lead.moveTo'), 'lost')
    expect(screen.queryByRole('radiogroup', { name: t('lead.wasContacted') })).toBeNull()
  })

  it('sends when a move happened, and shows a refusal at that field', async () => {
    fake.signedInBefore()
    server.use(
      http.post(eventsUrl, async ({ request }) => {
        await record(request)
        return problem(422, [{ field: 'occurred_at', code: 'out_of_order', message: '' }])
      }),
    )
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    change(t('lead.moveTo'), 'qualified')
    const finish = fillHalf(t('lead.moveTime'))
    click(t('lead.moveSubmit'))
    const field = screen.getByLabelText(t('lead.moveTime'))
    await waitFor(() => {
      expect(field).toHaveAccessibleDescription(t('field.incompleteTime'))
    })

    finish()
    change(t('lead.moveTime'), '2026-11-02T08:15')
    click(t('lead.moveSubmit'))
    await screen.findByRole('group', {
      name: 'Pindahkan dari Dihubungi ke Memenuhi syarat, terjadi 2 Nov 2026, 08.15 WIB?',
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Pindahkan ke Memenuhi syarat' }))
    await waitFor(() => {
      expect(field).toHaveAccessibleDescription(t('field.beforeLast'))
    })
    expect(field).toHaveFocus()
    expect(field).toHaveValue('2026-11-02T08:15')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(sent[0]?.body).toEqual({ stage: 'qualified', occurred_at: '2026-11-02T08:15' })
  })

  it('loads the lead again when somebody else was faster', async () => {
    fake.signedInBefore()
    server.use(http.post(eventsUrl, () => problem(409)))
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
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

  // The page still shows Dihubungi, but that move was undone, so losing the lead now
  // needs an answer the form did not ask for.
  it('loads the lead again when it went back to new meanwhile', async () => {
    fake.signedInBefore()
    server.use(
      http.post(eventsUrl, () =>
        problem(422, [{ field: 'was_contacted', code: 'required', message: 'is required' }]),
      ),
    )
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    server.use(http.get(leadUrl, () => HttpResponse.json(fresh)))
    change(t('lead.moveTo'), 'lost')
    pickReason('lost.price')
    click(t('lead.moveSubmit'))
    fireEvent.click(await screen.findByRole('button', { name: 'Pindahkan ke Tidak jadi' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(t('lead.moveConflict'))
    click(t('stage.lost'))
    expect(await screen.findByText(t('lead.wasContacted'))).toBeInTheDocument()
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
    expect(within(question).getByText(t('lead.deleteReports'))).toBeInTheDocument()
    fireEvent.click(within(question).getByRole('button', { name: t('lead.delete') }))

    await heading(t('leads.title'))
    expect(address()).toBe('/prospek')
    expect(sent).toEqual([{ page: session.id(), body: undefined }])
    expect(screen.getByText('Prospek Rizal Hutagalung dihapus.')).toHaveRole('status')
    // It is about the list as it was then.
    change(t('filter.stage'), 'won')
    await waitFor(() => {
      expect(screen.queryByText(/dihapus\.$/)).not.toBeInTheDocument()
    })
  })

  it.each([
    ['contacted', 1],
    ['won', 0],
    ['lost', 0],
  ])('can be lost instead of deleted while it is open: %s', async (stage, times) => {
    fake.signedInBefore()
    server.use(
      http.get(leadUrl, () => HttpResponse.json({ ...rizalDetail, lead: { ...rizal, stage } })),
    )
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    click(t('lead.delete'))
    await screen.findByText(t('lead.deleteReports'))
    expect(screen.queryAllByText(t('lead.deleteOrLost'))).toHaveLength(times)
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
    expect(screen.queryByRole('button', { name: t('lead.edit') })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('lead.undo') })).not.toBeInTheDocument()
  })
})

describe('undoing the last move', () => {
  const undoUrl = `${eventsUrl}/2`
  const undone = {
    ...rizalDetail,
    lead: { ...rizal, stage: 'new', first_contacted_at: null, value_idr: null },
    events: rizalDetail.events.slice(0, 1),
  }
  const ask = async () => {
    await heading(rizal.contact_name)
    click(t('lead.undo'))
    return screen.findByRole('group', { name: 'Batalkan perpindahan dari Baru ke Dihubungi?' })
  }

  it('goes back one step after a confirmation', async () => {
    fake.signedInBefore()
    server.use(
      http.delete(undoUrl, async ({ request }) => {
        await record(request)
        return HttpResponse.json(undone)
      }),
    )
    const { session } = renderApp(`/prospek/${rizal.id}`)
    const question = await ask()
    expect(question).toHaveTextContent(
      'Langkah Dihubungi pada 3 Nov 2026, 20.29 dihapus dan prospek kembali ke tahap Baru.',
    )
    expect(question).toHaveTextContent('Aktivitas')
    expect(sent).toEqual([])
    fireEvent.click(within(question).getByRole('button', { name: 'Kembalikan ke Baru' }))

    expect(await screen.findByText('Dikembalikan ke Baru.')).toBeInTheDocument()
    expect(sent).toEqual([{ page: session.id(), body: undefined }])
    expect(screen.getByRole('button', { name: t('lead.next.new') })).toBeInTheDocument()
    // That was the only move, so there is no button to go back to.
    expect(screen.queryByRole('button', { name: t('lead.undo') })).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: t('lead.history') })).toHaveFocus()
    })
  })

  it('takes back a win, and the message about it', async () => {
    fake.signedInBefore()
    server.use(
      http.post(eventsUrl, () =>
        HttpResponse.json(
          {
            ...rizalDetail,
            lead: { ...rizal, stage: 'won' },
            events: [
              ...rizalDetail.events,
              { ...rizalDetail.events[1], id: 3, stage_from: 'contacted', stage_to: 'won' },
            ],
          },
          { status: 201 },
        ),
      ),
      http.delete(`${eventsUrl}/3`, () => HttpResponse.json(rizalDetail)),
    )
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    openForm()
    change(t('lead.moveTo'), 'won')
    click(t('lead.moveSubmit'))
    fireEvent.click(await screen.findByRole('button', { name: 'Pindahkan ke Menang' }))
    expect(await screen.findByText(t('lead.final'))).toBeInTheDocument()

    click(t('lead.undo'))
    fireEvent.click(await screen.findByRole('button', { name: 'Kembalikan ke Dihubungi' }))
    expect(await screen.findByText('Dikembalikan ke Dihubungi.')).toBeInTheDocument()
    expect(screen.queryByText('Dipindahkan ke Menang.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('lead.next.contacted') })).toBeInTheDocument()
  })

  it.each([409, 404])('loads the lead again when it changed meanwhile (%d)', async (status) => {
    fake.signedInBefore()
    server.use(http.delete(undoUrl, () => problem(status)))
    renderApp(`/prospek/${rizal.id}`)
    const question = await ask()
    server.use(http.get(leadUrl, () => HttpResponse.json(undone)))
    fireEvent.click(within(question).getByRole('button', { name: 'Kembalikan ke Baru' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(t('lead.undoConflict'))
    expect(screen.queryByRole('button', { name: t('lead.undo') })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: t('lead.history') })).toHaveFocus()
  })

  it('is not offered for a lead that never moved', async () => {
    fake.signedInBefore()
    server.use(http.get(leadUrl, () => HttpResponse.json(undone)))
    renderApp(`/prospek/${rizal.id}`)
    await heading(rizal.contact_name)
    expect(screen.queryByRole('button', { name: t('lead.undo') })).not.toBeInTheDocument()
  })
})

describe('correcting a lead', () => {
  // With seconds, which the field does not show.
  const lead = { ...rizal, created_at: '2026-11-03T12:42:37Z' }
  const makassar = { ...owner.organization, timezone: 'Asia/Makassar' }
  const answer = (changed: object) =>
    http.patch(leadUrl, async ({ request }) => {
      await record(request)
      return HttpResponse.json({ ...rizalDetail, lead: { ...lead, ...changed } })
    })
  const show = (shown: object = {}) => {
    server.use(
      http.get(leadUrl, () => HttpResponse.json({ ...rizalDetail, lead: { ...lead, ...shown } })),
    )
  }
  const open = async () => {
    await heading(rizal.contact_name)
    click(t('lead.edit'))
    return screen.findByLabelText(t('newLead.name'))
  }

  beforeEach(() => {
    show()
  })

  it('sends only what was changed and gives the focus back', async () => {
    fake.signedInBefore({ ...owner, organization: makassar })
    server.use(answer({ contact_name: 'Rizal Hutabarat' }))
    const { session } = renderApp(`/prospek/${rizal.id}`)
    const name = await open()
    expect(name).toHaveFocus()
    expect(screen.getByLabelText(t('lead.editCreated'))).toHaveValue('2026-11-03T20:42')
    expect(screen.getByLabelText(t('lead.editValue'))).toHaveValue('11.830.000')
    change(t('newLead.name'), 'Rizal Hutabarat')
    click(t('action.save'))

    await heading('Rizal Hutabarat')
    expect(await screen.findByText(t('lead.edited'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('lead.edit') })).toHaveFocus()
    expect(sent).toEqual([{ page: session.id(), body: { contact_name: 'Rizal Hutabarat' } }])
  })

  it('does not send what somebody else changed meanwhile', async () => {
    fake.signedInBefore()
    server.use(answer({}))
    const { queryClient } = renderApp(`/prospek/${rizal.id}`)
    await open()
    show({ value_idr: 5_000_000 })
    await queryClient.invalidateQueries({ queryKey: ['leads', 'detail'] })
    change(t('leads.source'), whatsapp.id)
    click(t('action.save'))
    await screen.findByText(t('lead.edited'))
    expect(sent[0]?.body).toEqual({ source_id: whatsapp.id })
  })

  it('empties the phone number, the partner and the value with null', async () => {
    fake.signedInBefore()
    show({ contact_phone: '+6281234567890' })
    server.use(answer({ partner: undefined, value_idr: null }))
    renderApp(`/prospek/${rizal.id}`)
    await open()
    change(t('newLead.phone'), '')
    change(t('newLead.partner'), '')
    change(t('lead.editValue'), '')
    click(t('action.save'))
    await screen.findByText(t('lead.edited'))
    expect(sent[0]?.body).toEqual({ contact_phone: null, partner_id: null, value_idr: null })
  })

  it('gives a won lead its value', async () => {
    fake.signedInBefore()
    show({ stage: 'won', value_idr: null })
    server.use(answer({ stage: 'won', value_idr: 7_500_000 }))
    renderApp(`/prospek/${rizal.id}`)
    await open()
    change(t('lead.editValue'), '7.500.000')
    click(t('action.save'))
    expect(await screen.findByText('Rp 7.500.000')).toBeInTheDocument()
    expect(sent[0]?.body).toEqual({ value_idr: 7_500_000 })
  })

  it('says what an empty phone number means when the old one is not kept', async () => {
    fake.signedInBefore()
    renderApp(`/prospek/${rizal.id}`)
    await open()
    const phone = screen.getByLabelText(t('newLead.phone'))
    expect(phone).toHaveValue('')
    expect(phone).toHaveAccessibleDescription(
      `${t('lead.editPhoneHidden')} ${t('lead.editPhoneHashed')}`,
    )
  })

  it('keeps a partner that is not active anymore', async () => {
    fake.signedInBefore()
    show({ partner: { id: selaras.id, name: selaras.name } })
    renderApp(`/prospek/${rizal.id}`)
    await open()
    expect(screen.getByLabelText(t('newLead.partner'))).toHaveValue(selaras.id)
  })

  it('sends nothing when nothing changed', async () => {
    fake.signedInBefore()
    server.use(answer({}))
    renderApp(`/prospek/${rizal.id}`)
    await open()
    change(t('newLead.name'), ` ${rizal.contact_name} `)
    click(t('action.save'))
    expect(await screen.findByText(t('lead.notEdited'))).toBeInTheDocument()
    expect(sent).toEqual([])
  })

  it('shows a refused time at its field and can be left', async () => {
    fake.signedInBefore()
    server.use(
      http.patch(leadUrl, async ({ request }) => {
        await record(request)
        return problem(422, [{ field: 'created_at', code: 'after_next', message: '' }])
      }),
    )
    renderApp(`/prospek/${rizal.id}`)
    await open()
    const created = screen.getByLabelText(t('lead.editCreated'))
    change(t('lead.editCreated'), '')
    click(t('action.save'))
    await waitFor(() => {
      expect(created).toHaveAccessibleDescription(t('field.required'))
    })
    change(t('lead.editCreated'), '2026-11-03T22:00')
    click(t('action.save'))
    await waitFor(() => {
      expect(created).toHaveAccessibleDescription(t('field.afterNext'))
    })
    expect(sent[0]?.body).toEqual({ created_at: '2026-11-03T22:00' })

    click(t('action.cancel'))
    expect(screen.queryByLabelText(t('newLead.name'))).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('lead.edit') })).toHaveFocus()
  })

  it('says so when the lead is gone', async () => {
    fake.signedInBefore()
    server.use(http.patch(leadUrl, () => problem(404)))
    renderApp(`/prospek/${rizal.id}`)
    await open()
    server.use(http.get(leadUrl, () => problem(404)))
    change(t('newLead.name'), 'Rizal Hutabarat')
    click(t('action.save'))
    await heading(t('lead.notFound'))
  })
})
